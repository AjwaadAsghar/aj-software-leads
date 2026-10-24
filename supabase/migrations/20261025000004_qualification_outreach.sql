-- AJ software LeadFinder: qualification scoring, email checks, do-not-contact,
-- approval queue and follow-up sequences.

-- Qualification ------------------------------------------------------------------
create type public.qualify_status as enum ('pending', 'processing', 'qualified', 'maybe', 'rejected');

alter table public.leads
  add column qualify_status public.qualify_status not null default 'pending',
  add column qualify_score integer check (qualify_score is null or (qualify_score between 0 and 100)),
  add column qualify_reason text,
  add column qualify_category text,
  add column qualify_size text,
  add column qualify_signals text[] not null default '{}',
  add column qualify_attempts integer not null default 0,
  add column qualify_started_at timestamptz,
  add column qualified_at timestamptz,
  -- Short homepage and about page text saved during enrichment, read by qualification
  add column site_text text,
  -- Best email to contact and how trustworthy it is
  add column primary_email text,
  add column email_quality text not null default 'unknown'
    check (email_quality in ('unknown', 'personal', 'role', 'no_mx', 'none')),
  add column do_not_contact boolean not null default false,
  add column dnc_reason text;

create index leads_qualify_status_idx on public.leads (qualify_status);
create index leads_qualify_score_idx on public.leads (qualify_score desc nulls last);
create index leads_dnc_idx on public.leads (do_not_contact) where do_not_contact;

-- Suppression list: emails, domains and phones never to contact again.
-- Survives lead deletion and catches the same business found again later.
create table public.suppressions (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('email', 'domain', 'phone')),
  value text not null,
  reason text,
  created_at timestamptz not null default now(),
  unique (kind, value)
);

-- Outreach queue -----------------------------------------------------------------
create type public.outreach_channel as enum ('email', 'whatsapp', 'dm');
-- scheduled: a follow up waiting for its due date (no text yet)
-- draft: text written, waiting for your review
-- approved: reviewed, ready to send
-- sent / skipped / cancelled: done
create type public.outreach_status as enum ('scheduled', 'draft', 'approved', 'sent', 'skipped', 'cancelled');

create table public.outreach_items (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.leads (id) on delete cascade,
  channel public.outreach_channel not null,
  step integer not null default 1 check (step between 1 and 5),
  status public.outreach_status not null default 'draft',
  subject text,
  body text,
  due_date date not null default current_date,
  skipped_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  approved_at timestamptz,
  sent_at timestamptz,
  unique (lead_id, channel, step)
);
create index outreach_items_status_idx on public.outreach_items (status, due_date);
create index outreach_items_lead_idx on public.outreach_items (lead_id);
create index outreach_items_sent_idx on public.outreach_items (sent_at) where sent_at is not null;

create trigger outreach_items_touch_updated_at before update on public.outreach_items
  for each row execute function public.touch_updated_at();

-- Settings -------------------------------------------------------------------------
alter table public.settings
  add column icp_text text not null default
    'Private tuition centers, coaching academies, test prep (IELTS, SAT, GMAT) and language institutes, and established private tutors, in the UAE. Best fit: 1 to 3 branches, 5 to 200 students, still running classes, homework, fees or parent updates over WhatsApp, Excel or paper. Not a fit: schools, universities, large chains with their own app, job posts, directories, articles.',
  add column qualify_threshold integer not null default 70 check (qualify_threshold between 0 and 100),
  add column maybe_threshold integer not null default 40 check (maybe_threshold between 0 and 100),
  add column email_daily_cap integer not null default 30 check (email_daily_cap >= 0),
  add column whatsapp_daily_cap integer not null default 40 check (whatsapp_daily_cap >= 0),
  add column dm_daily_cap integer not null default 30 check (dm_daily_cap >= 0),
  add column followup_days integer[] not null default '{3,7}',
  add column unsubscribe_line text not null default 'If this is not relevant for you, just reply "no" and I will not message again.',
  add column target_locations text[] not null default '{}';

-- Functions -------------------------------------------------------------------------

create or replace function public.is_suppressed(l public.leads)
returns boolean
language sql
stable
set search_path = public
as $$
  select exists (
    select 1 from public.suppressions s
    where (s.kind = 'email' and s.value = any (l.emails))
       or (s.kind = 'domain' and s.value = l.domain)
       or (s.kind = 'phone' and (s.value = l.phone_normalized or s.value = l.whatsapp))
  )
$$;

-- Qualification queue: only leads whose enrichment has finished
create or replace function public.claim_qualify_batch(p_limit integer default 5)
returns setof public.leads
language plpgsql
set search_path = public
as $$
begin
  update public.leads
  set qualify_status = 'maybe', qualify_reason = coalesce(qualify_reason, 'Qualification failed 3 times, check by hand')
  where qualify_status = 'processing'
    and qualify_started_at < now() - interval '10 minutes'
    and qualify_attempts >= 3;

  return query
  update public.leads l
  set qualify_status = 'processing',
      qualify_started_at = now(),
      qualify_attempts = l.qualify_attempts + 1
  where l.id in (
    select c.id from public.leads c
    where c.enrichment_status in ('enriched', 'failed', 'skipped')
      and (
        c.qualify_status = 'pending'
        or (c.qualify_status = 'processing' and c.qualify_started_at < now() - interval '10 minutes')
      )
    order by c.created_at
    limit greatest(1, least(coalesce(p_limit, 5), 25))
    for update skip locked
  )
  returning l.*;
end
$$;

create or replace function public.qualify_counts()
returns jsonb
language sql
stable
set search_path = public
as $$
  select jsonb_build_object(
    'pending', count(*) filter (where qualify_status = 'pending'),
    'waiting_enrichment', count(*) filter (where qualify_status = 'pending' and enrichment_status in ('pending', 'processing')),
    'processing', count(*) filter (where qualify_status = 'processing'),
    'qualified', count(*) filter (where qualify_status = 'qualified'),
    'maybe', count(*) filter (where qualify_status = 'maybe'),
    'rejected', count(*) filter (where qualify_status = 'rejected')
  )
  from public.leads
$$;

-- Ready for outreach: qualified, never contacted, not suppressed, in target
-- locations (if set), with at least one channel, and not already queued.
create or replace function public.outreach_ready(p_min_score integer default null)
returns setof public.leads
language sql
stable
set search_path = public
as $$
  select l.*
  from public.leads l, public.settings s
  where s.id = 1
    and l.qualify_status = 'qualified'
    and (p_min_score is null or l.qualify_score >= p_min_score)
    and l.status = 'new'
    and not l.do_not_contact
    and not public.is_suppressed(l)
    and (cardinality(s.target_locations) = 0 or l.location = any (s.target_locations))
    and (l.primary_email is not null or l.whatsapp is not null or l.phone_normalized is not null or l.socials <> '{}'::jsonb)
    and not exists (select 1 from public.outreach_items o where o.lead_id = l.id)
$$;

-- Mark an item sent: log activity, move New to Contacted, schedule the next follow up.
create or replace function public.mark_outreach_sent(p_item uuid)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  it public.outreach_items;
  v_days integer[];
  v_first date;
  v_next_due date;
  v_old_status public.lead_status;
begin
  select * into it from public.outreach_items where id = p_item for update;
  if not found then
    raise exception 'Outreach item not found';
  end if;
  if it.status in ('sent', 'cancelled') then
    return jsonb_build_object('ok', false, 'reason', 'Already ' || it.status);
  end if;

  update public.outreach_items set status = 'sent', sent_at = now(),
    approved_at = coalesce(approved_at, now()) where id = p_item;

  insert into public.activities (lead_id, kind, text)
  values (
    it.lead_id,
    it.channel::text::public.activity_kind,
    case when it.step = 1 then 'Sent first message' else 'Sent follow up ' || (it.step - 1) end
      || coalesce(': ' || left(coalesce(it.subject, it.body), 140), '')
  );

  select status into v_old_status from public.leads where id = it.lead_id;
  if v_old_status = 'new' then
    update public.leads set status = 'contacted' where id = it.lead_id;
    insert into public.activities (lead_id, kind, text) values (it.lead_id, 'status_change', 'New to Contacted');
  end if;

  -- Schedule the next step relative to the first message
  select followup_days into v_days from public.settings where id = 1;
  if v_days is not null and it.step <= cardinality(v_days) then
    select coalesce(min(sent_at)::date, current_date) into v_first
    from public.outreach_items where lead_id = it.lead_id and channel = it.channel and step = 1;
    v_next_due := v_first + v_days[it.step];
    if v_next_due <= current_date then v_next_due := current_date + 1; end if;
    insert into public.outreach_items (lead_id, channel, step, status, due_date)
    values (it.lead_id, it.channel, it.step + 1, 'scheduled', v_next_due)
    on conflict (lead_id, channel, step) do nothing;
    update public.leads set next_follow_up = v_next_due where id = it.lead_id;
  end if;

  return jsonb_build_object('ok', true, 'next_due', v_next_due);
end
$$;

-- Stop every open item when a lead replies, books, is lost, or is marked do-not-contact.
create or replace function public.leads_cancel_outreach()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if (new.status in ('replied', 'demo_booked', 'trial', 'won', 'lost') and new.status is distinct from old.status)
     or (new.do_not_contact and not old.do_not_contact) then
    update public.outreach_items
    set status = 'cancelled',
        skipped_reason = case when new.do_not_contact then 'Do not contact' else 'Lead moved to ' || new.status end
    where lead_id = new.id and status in ('scheduled', 'draft', 'approved');
    if new.status in ('replied', 'demo_booked', 'trial', 'won', 'lost') or new.do_not_contact then
      -- Automatic follow up dates came from the sequence; clear them for lost / DNC
      if new.status = 'lost' or new.do_not_contact then
        new.next_follow_up := null;
      end if;
    end if;
  end if;
  return new;
end
$$;

create trigger leads_cancel_outreach before update on public.leads
  for each row execute function public.leads_cancel_outreach();

-- Outreach results per channel for the dashboard
create or replace function public.outreach_stats()
returns jsonb
language sql
stable
set search_path = public
as $$
  select jsonb_build_object(
    'channels', (
      select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) from (
        select
          c.channel::text as channel,
          (select count(*) from public.outreach_items o where o.channel = c.channel and o.status = 'sent' and o.step = 1) as first_sent,
          (select count(*) from public.outreach_items o where o.channel = c.channel and o.status = 'sent' and o.step > 1) as followups_sent,
          (select count(distinct o.lead_id) from public.outreach_items o join public.leads l on l.id = o.lead_id
             where o.channel = c.channel and o.status = 'sent' and l.status in ('replied', 'demo_booked', 'trial', 'won')) as replied,
          (select count(distinct o.lead_id) from public.outreach_items o join public.leads l on l.id = o.lead_id
             where o.channel = c.channel and o.status = 'sent' and l.status in ('demo_booked', 'trial', 'won')) as demos,
          (select count(*) from public.outreach_items o where o.channel = c.channel and o.status = 'sent' and o.sent_at >= current_date) as sent_today
        from (select unnest(enum_range(null::public.outreach_channel)) as channel) c
      ) t
    ),
    'queue', (
      select jsonb_build_object(
        'drafts', count(*) filter (where status = 'draft'),
        'approved', count(*) filter (where status = 'approved'),
        'due', count(*) filter (where status = 'scheduled' and due_date <= current_date),
        'scheduled', count(*) filter (where status = 'scheduled')
      ) from public.outreach_items
    )
  )
$$;

-- Filters: add qualification, score and do-not-contact to the Leads page -------------
create or replace function public.lead_matches(l public.leads, f jsonb, skip text default '')
returns boolean
language sql
stable
set search_path = public
as $$
  select
    (coalesce(skip, '') = 'q' or coalesce(trim(f ->> 'q'), '') = ''
      or l.fts @@ websearch_to_tsquery('simple', f ->> 'q')
      or l.name ilike '%' || (f ->> 'q') || '%'
      or coalesce(l.domain, '') ilike '%' || (f ->> 'q') || '%'
      or array_to_string(l.emails, ' ') ilike '%' || (f ->> 'q') || '%'
      or (
        length(regexp_replace(f ->> 'q', '\D', '', 'g')) >= 5
        and (
          coalesce(l.phone_normalized, '') like '%' || ltrim(regexp_replace(f ->> 'q', '\D', '', 'g'), '0') || '%'
          or coalesce(l.whatsapp, '') like '%' || ltrim(regexp_replace(f ->> 'q', '\D', '', 'g'), '0') || '%'
        )
      ))
    and (coalesce(skip, '') = 'locations' or cardinality(public.jsonb_text_array(f -> 'locations')) = 0
      or l.location = any (public.jsonb_text_array(f -> 'locations')))
    and (coalesce(skip, '') = 'types' or cardinality(public.jsonb_text_array(f -> 'types')) = 0
      or l.type = any (public.jsonb_text_array(f -> 'types')))
    and (coalesce(skip, '') = 'statuses' or cardinality(public.jsonb_text_array(f -> 'statuses')) = 0
      or l.status::text = any (public.jsonb_text_array(f -> 'statuses')))
    and (coalesce(skip, '') = 'kinds' or cardinality(public.jsonb_text_array(f -> 'kinds')) = 0
      or l.kind::text = any (public.jsonb_text_array(f -> 'kinds')))
    and (coalesce(skip, '') = 'enrichment' or cardinality(public.jsonb_text_array(f -> 'enrichment')) = 0
      or l.enrichment_status::text = any (public.jsonb_text_array(f -> 'enrichment')))
    and (coalesce(skip, '') = 'qualify' or cardinality(public.jsonb_text_array(f -> 'qualify')) = 0
      or l.qualify_status::text = any (public.jsonb_text_array(f -> 'qualify')))
    and (coalesce(skip, '') = 'sources' or cardinality(public.jsonb_text_array(f -> 'sources')) = 0
      or l.sources && public.jsonb_text_array(f -> 'sources'))
    and (coalesce(skip, '') = 'lists' or cardinality(public.jsonb_text_array(f -> 'lists')) = 0
      or exists (
        select 1 from public.list_leads ll
        where ll.lead_id = l.id and ll.list_id::text = any (public.jsonb_text_array(f -> 'lists'))
      ))
    and (coalesce(skip, '') = 'has_email' or jsonb_typeof(f -> 'has_email') is distinct from 'boolean'
      or (f ->> 'has_email')::boolean = (cardinality(l.emails) > 0))
    and (coalesce(skip, '') = 'has_phone' or jsonb_typeof(f -> 'has_phone') is distinct from 'boolean'
      or (f ->> 'has_phone')::boolean = (l.phone_normalized is not null or l.phone is not null))
    and (coalesce(skip, '') = 'has_whatsapp' or jsonb_typeof(f -> 'has_whatsapp') is distinct from 'boolean'
      or (f ->> 'has_whatsapp')::boolean = (l.whatsapp is not null))
    and (coalesce(skip, '') = 'has_social' or jsonb_typeof(f -> 'has_social') is distinct from 'boolean'
      or (f ->> 'has_social')::boolean = (l.socials <> '{}'::jsonb))
    and (coalesce(skip, '') = 'dnc' or jsonb_typeof(f -> 'dnc') is distinct from 'boolean'
      or (f ->> 'dnc')::boolean = l.do_not_contact)
    and (coalesce(skip, '') = 'score' or f ->> 'score_min' is null or coalesce(l.qualify_score, -1) >= (f ->> 'score_min')::integer)
    and (coalesce(skip, '') = 'rating' or f ->> 'rating_min' is null or l.rating >= (f ->> 'rating_min')::numeric)
    and (coalesce(skip, '') = 'rating' or f ->> 'rating_max' is null or l.rating <= (f ->> 'rating_max')::numeric)
    and (coalesce(skip, '') = 'added' or f ->> 'added_from' is null or l.created_at >= (f ->> 'added_from')::date)
    and (coalesce(skip, '') = 'added' or f ->> 'added_to' is null or l.created_at < (f ->> 'added_to')::date + 1)
    and (f ->> 'search_id' is null or l.first_search_id = (f ->> 'search_id')::uuid)
    and (
      f ->> 'follow_up' is null
      or (f ->> 'follow_up' = 'due' and l.next_follow_up <= current_date)
      or (f ->> 'follow_up' = 'scheduled' and l.next_follow_up is not null)
      or (f ->> 'follow_up' = 'none' and l.next_follow_up is null)
    )
$$;

create or replace function public.lead_facets(f jsonb default '{}'::jsonb)
returns jsonb
language sql
stable
set search_path = public
as $$
  select jsonb_build_object(
    'total', (select count(*) from public.leads l where public.lead_matches(l, f, '')),
    'statuses', (
      select coalesce(jsonb_agg(jsonb_build_object('value', k, 'count', c) order by c desc), '[]'::jsonb)
      from (select l.status::text k, count(*) c from public.leads l where public.lead_matches(l, f, 'statuses') group by 1) t
    ),
    'qualify', (
      select coalesce(jsonb_agg(jsonb_build_object('value', k, 'count', c) order by c desc), '[]'::jsonb)
      from (select l.qualify_status::text k, count(*) c from public.leads l where public.lead_matches(l, f, 'qualify') group by 1) t
    ),
    'kinds', (
      select coalesce(jsonb_agg(jsonb_build_object('value', k, 'count', c) order by c desc), '[]'::jsonb)
      from (select l.kind::text k, count(*) c from public.leads l where public.lead_matches(l, f, 'kinds') group by 1) t
    ),
    'enrichment', (
      select coalesce(jsonb_agg(jsonb_build_object('value', k, 'count', c) order by c desc), '[]'::jsonb)
      from (select l.enrichment_status::text k, count(*) c from public.leads l where public.lead_matches(l, f, 'enrichment') group by 1) t
    ),
    'locations', (
      select coalesce(jsonb_agg(jsonb_build_object('value', k, 'count', c) order by c desc), '[]'::jsonb)
      from (
        select l.location k, count(*) c from public.leads l
        where l.location is not null and public.lead_matches(l, f, 'locations')
        group by 1 order by 2 desc limit 100
      ) t
    ),
    'types', (
      select coalesce(jsonb_agg(jsonb_build_object('value', k, 'count', c) order by c desc), '[]'::jsonb)
      from (
        select l.type k, count(*) c from public.leads l
        where l.type is not null and public.lead_matches(l, f, 'types')
        group by 1 order by 2 desc limit 100
      ) t
    ),
    'sources', (
      select coalesce(jsonb_agg(jsonb_build_object('value', k, 'count', c) order by c desc), '[]'::jsonb)
      from (
        select s k, count(*) c from public.leads l, unnest(l.sources) s
        where public.lead_matches(l, f, 'sources')
        group by 1
      ) t
    ),
    'lists', (
      select coalesce(jsonb_agg(jsonb_build_object('value', k, 'count', c) order by c desc), '[]'::jsonb)
      from (
        select ll.list_id::text k, count(*) c
        from public.list_leads ll join public.leads l on l.id = ll.lead_id
        where public.lead_matches(l, f, 'lists')
        group by 1
      ) t
    ),
    'has_email', (select count(*) from public.leads l where cardinality(l.emails) > 0 and public.lead_matches(l, f, 'has_email')),
    'has_phone', (select count(*) from public.leads l where (l.phone_normalized is not null or l.phone is not null) and public.lead_matches(l, f, 'has_phone')),
    'has_whatsapp', (select count(*) from public.leads l where l.whatsapp is not null and public.lead_matches(l, f, 'has_whatsapp')),
    'has_social', (select count(*) from public.leads l where l.socials <> '{}'::jsonb and public.lead_matches(l, f, 'has_social')),
    'dnc', (select count(*) from public.leads l where l.do_not_contact and public.lead_matches(l, f, 'dnc'))
  )
$$;

-- RLS and grants ------------------------------------------------------------------------
alter table public.suppressions enable row level security;
create policy suppressions_authenticated_all on public.suppressions for all to authenticated using (true) with check (true);
revoke all on public.suppressions from anon;

alter table public.outreach_items enable row level security;
create policy outreach_items_authenticated_all on public.outreach_items for all to authenticated using (true) with check (true);
revoke all on public.outreach_items from anon;

do $$
declare
  fn text;
begin
  foreach fn in array array[
    'public.is_suppressed(public.leads)',
    'public.claim_qualify_batch(integer)',
    'public.qualify_counts()',
    'public.outreach_ready(integer)',
    'public.mark_outreach_sent(uuid)',
    'public.outreach_stats()',
    'public.lead_matches(public.leads, jsonb, text)',
    'public.lead_facets(jsonb)'
  ]
  loop
    execute format('revoke all on function %s from public, anon', fn);
    execute format('grant execute on function %s to authenticated, service_role', fn);
  end loop;
end
$$;
