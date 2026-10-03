-- AJ software LeadFinder: dedupe/merge, enrichment queue, filtering and stats functions.
-- All functions are SECURITY INVOKER, so Row Level Security still applies to the caller.

-- Helpers -------------------------------------------------------------------
create or replace function public.jsonb_text_array(j jsonb)
returns text[]
language sql
immutable
set search_path = public
as $$
  select coalesce(
    array(
      select x from jsonb_array_elements_text(
        case when jsonb_typeof(j) = 'array' then j else '[]'::jsonb end
      ) as x
      where x is not null and x <> ''
    ),
    '{}'::text[]
  )
$$;

-- Find an existing lead matching any identity of the incoming lead.
-- Priority: cid > domain > social profile > phone / WhatsApp.
create or replace function public.find_lead_match(p jsonb)
returns uuid
language plpgsql
stable
set search_path = public
as $$
declare
  v_cid text := nullif(p ->> 'cid', '');
  v_domain text := nullif(p ->> 'domain', '');
  v_phone text := nullif(p ->> 'phone_normalized', '');
  v_wa text := nullif(p ->> 'whatsapp', '');
  v_ig text := nullif(p -> 'socials' ->> 'instagram', '');
  v_fb text := nullif(p -> 'socials' ->> 'facebook', '');
  v_li text := nullif(p -> 'socials' ->> 'linkedin', '');
  v_x text := nullif(p -> 'socials' ->> 'x', '');
  v_id uuid;
begin
  select l.id into v_id
  from public.leads l
  where (v_cid is not null and l.cid = v_cid)
     or (v_domain is not null and l.domain = v_domain)
     or (v_ig is not null and l.socials ? 'instagram' and l.socials ->> 'instagram' = v_ig)
     or (v_fb is not null and l.socials ? 'facebook' and l.socials ->> 'facebook' = v_fb)
     or (v_li is not null and l.socials ? 'linkedin' and l.socials ->> 'linkedin' = v_li)
     or (v_x is not null and l.socials ? 'x' and l.socials ->> 'x' = v_x)
     or (v_phone is not null and (l.phone_normalized = v_phone or l.whatsapp = v_phone))
     or (v_wa is not null and (l.whatsapp = v_wa or l.phone_normalized = v_wa))
  order by
    case
      when v_cid is not null and l.cid = v_cid then 0
      when v_domain is not null and l.domain = v_domain then 1
      when l.phone_normalized = v_phone or l.whatsapp = v_wa then 3
      else 2
    end,
    l.created_at
  limit 1;
  return v_id;
end
$$;

-- Merge new contact info into an existing lead. Never overwrites status,
-- notes, follow up or created_at, so a re-found lead does not resurface as new.
-- Unique identities (cid, domain, socials) are only copied when no other lead owns them.
create or replace function public.apply_lead_merge(p_id uuid, p jsonb)
returns void
language plpgsql
set search_path = public
as $$
declare
  cur public.leads;
  v_socials jsonb;
  k text;
  v text;
  v_domain text := nullif(p ->> 'domain', '');
  v_cid text := nullif(p ->> 'cid', '');
  v_set_domain boolean := false;
  v_set_cid boolean := false;
begin
  select * into cur from public.leads where id = p_id for update;
  if not found then
    return;
  end if;

  v_socials := cur.socials;
  for k, v in
    select e.key, e.value from jsonb_each_text(
      case when jsonb_typeof(p -> 'socials') = 'object' then p -> 'socials' else '{}'::jsonb end
    ) e
  loop
    if v is not null and v <> ''
       and k in ('instagram', 'facebook', 'linkedin', 'x')
       and not (v_socials ? k)
       and not exists (
         select 1 from public.leads o where o.id <> p_id and o.socials ? k and o.socials ->> k = v
       ) then
      v_socials := v_socials || jsonb_build_object(k, v);
    end if;
  end loop;

  if cur.domain is null and v_domain is not null
     and not exists (select 1 from public.leads o where o.domain = v_domain and o.id <> p_id) then
    v_set_domain := true;
  end if;

  if cur.cid is null and v_cid is not null
     and not exists (select 1 from public.leads o where o.cid = v_cid and o.id <> p_id) then
    v_set_cid := true;
  end if;

  update public.leads l set
    name = case when coalesce(l.name, '') in ('', 'Unknown') then coalesce(nullif(p ->> 'name', ''), l.name) else l.name end,
    type = coalesce(l.type, nullif(p ->> 'type', '')),
    location = coalesce(l.location, nullif(p ->> 'location', '')),
    address = coalesce(l.address, nullif(p ->> 'address', '')),
    phone = coalesce(l.phone, nullif(p ->> 'phone', '')),
    phone_normalized = coalesce(l.phone_normalized, nullif(p ->> 'phone_normalized', '')),
    whatsapp = coalesce(l.whatsapp, nullif(p ->> 'whatsapp', '')),
    emails = (
      select coalesce(array_agg(distinct e order by e), '{}'::text[])
      from unnest(l.emails || public.jsonb_text_array(p -> 'emails')) as e
      where e is not null and e <> ''
    ),
    website = case when v_set_domain then coalesce(nullif(p ->> 'website', ''), l.website) else l.website end,
    domain = case when v_set_domain then v_domain else l.domain end,
    cid = case when v_set_cid then v_cid else l.cid end,
    maps_url = coalesce(l.maps_url, nullif(p ->> 'maps_url', '')),
    rating = coalesce(nullif(p ->> 'rating', '')::numeric, l.rating),
    review_count = coalesce(nullif(p ->> 'review_count', '')::integer, l.review_count),
    bio = coalesce(l.bio, nullif(p ->> 'bio', '')),
    socials = v_socials,
    sources = (
      select coalesce(array_agg(distinct s order by s), '{}'::text[])
      from unnest(l.sources || public.jsonb_text_array(p -> 'sources')) as s
    ),
    source_urls = (
      select coalesce(array_agg(u), '{}'::text[])
      from (
        select distinct u from unnest(l.source_urls || public.jsonb_text_array(p -> 'source_urls')) as u
        limit 30
      ) t
    ),
    enrichment_status = case
      when l.enrichment_status = 'skipped' and v_set_domain then 'pending'::public.enrichment_status
      else l.enrichment_status
    end
  where l.id = p_id;
end
$$;

-- Upsert one lead: merge into an existing match or insert a new row.
-- Retries on unique_violation (a concurrent insert won the race), then merges.
create or replace function public.merge_one_lead(p jsonb, p_search_id uuid default null)
returns table (lead_id uuid, is_new boolean)
language plpgsql
set search_path = public
as $$
declare
  v_id uuid;
  v_attempt integer := 0;
  v_website text := nullif(p ->> 'website', '');
begin
  loop
    v_attempt := v_attempt + 1;
    v_id := public.find_lead_match(p);

    if v_id is not null then
      perform public.apply_lead_merge(v_id, p);
      lead_id := v_id;
      is_new := false;
      return next;
      return;
    end if;

    begin
      insert into public.leads (
        name, kind, type, location, address, phone, phone_normalized, whatsapp, emails,
        website, domain, socials, bio, rating, review_count, sources, source_urls, cid,
        maps_url, enrichment_status, first_search_id
      ) values (
        coalesce(nullif(trim(p ->> 'name'), ''), 'Unknown'),
        coalesce(nullif(p ->> 'kind', '')::public.lead_kind, 'business'),
        nullif(p ->> 'type', ''),
        nullif(p ->> 'location', ''),
        nullif(p ->> 'address', ''),
        nullif(p ->> 'phone', ''),
        nullif(p ->> 'phone_normalized', ''),
        nullif(p ->> 'whatsapp', ''),
        public.jsonb_text_array(p -> 'emails'),
        v_website,
        nullif(p ->> 'domain', ''),
        jsonb_strip_nulls(case when jsonb_typeof(p -> 'socials') = 'object' then p -> 'socials' else '{}'::jsonb end),
        nullif(p ->> 'bio', ''),
        nullif(p ->> 'rating', '')::numeric,
        nullif(p ->> 'review_count', '')::integer,
        public.jsonb_text_array(p -> 'sources'),
        public.jsonb_text_array(p -> 'source_urls'),
        nullif(p ->> 'cid', ''),
        nullif(p ->> 'maps_url', ''),
        case when v_website is null then 'skipped'::public.enrichment_status else 'pending'::public.enrichment_status end,
        p_search_id
      )
      returning id into v_id;

      lead_id := v_id;
      is_new := true;
      return next;
      return;
    exception when unique_violation then
      if v_attempt >= 3 then
        raise;
      end if;
      -- loop again: the conflicting row now exists and will be found and merged
    end;
  end loop;
end
$$;

-- Batch upsert. items is a JSON array of normalized leads.
-- Returns { results: [{ id, is_new } | { error }], new_count, merged_count, failed_count }
create or replace function public.merge_leads(items jsonb, p_search_id uuid default null)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  item jsonb;
  r record;
  v_results jsonb := '[]'::jsonb;
  v_new integer := 0;
  v_merged integer := 0;
  v_failed integer := 0;
begin
  if jsonb_typeof(items) <> 'array' then
    raise exception 'items must be a JSON array';
  end if;

  for item in select value from jsonb_array_elements(items) loop
    begin
      select * into r from public.merge_one_lead(item, p_search_id);
      v_results := v_results || jsonb_build_array(jsonb_build_object('id', r.lead_id, 'is_new', r.is_new));
      if r.is_new then v_new := v_new + 1; else v_merged := v_merged + 1; end if;
    exception when others then
      v_failed := v_failed + 1;
      v_results := v_results || jsonb_build_array(jsonb_build_object('error', sqlerrm, 'name', item ->> 'name'));
    end;
  end loop;

  return jsonb_build_object(
    'results', v_results,
    'new_count', v_new,
    'merged_count', v_merged,
    'failed_count', v_failed
  );
end
$$;

-- Enrichment queue ----------------------------------------------------------
-- Atomically claims a small batch of pending leads (skip locked, so parallel
-- callers never grab the same lead). Leads stuck in processing for 10 minutes
-- are retried, up to 3 attempts.
create or replace function public.claim_enrichment_batch(p_limit integer default 5)
returns setof public.leads
language plpgsql
set search_path = public
as $$
begin
  update public.leads
  set enrichment_status = 'failed',
      enrichment_error = coalesce(enrichment_error, 'Timed out after 3 attempts')
  where enrichment_status = 'processing'
    and enrichment_started_at < now() - interval '10 minutes'
    and enrichment_attempts >= 3;

  return query
  update public.leads l
  set enrichment_status = 'processing',
      enrichment_started_at = now(),
      enrichment_attempts = l.enrichment_attempts + 1
  where l.id in (
    select c.id
    from public.leads c
    where c.website is not null
      and (
        c.enrichment_status = 'pending'
        or (c.enrichment_status = 'processing' and c.enrichment_started_at < now() - interval '10 minutes')
      )
    order by c.created_at
    limit greatest(1, least(coalesce(p_limit, 5), 25))
    for update skip locked
  )
  returning l.*;
end
$$;

create or replace function public.complete_enrichment(p_id uuid, p jsonb, p_ok boolean, p_error text default null)
returns void
language plpgsql
set search_path = public
as $$
begin
  if p_ok and p is not null then
    perform public.apply_lead_merge(p_id, p);
  end if;

  update public.leads set
    enrichment_status = case when p_ok then 'enriched'::public.enrichment_status else 'failed'::public.enrichment_status end,
    enrichment_error = case when p_ok then null else left(p_error, 500) end,
    enriched_at = case when p_ok then now() else enriched_at end
  where id = p_id;
end
$$;

create or replace function public.enrichment_counts()
returns jsonb
language sql
stable
set search_path = public
as $$
  select jsonb_build_object(
    'pending', count(*) filter (where enrichment_status = 'pending'),
    'processing', count(*) filter (where enrichment_status = 'processing'),
    'enriched', count(*) filter (where enrichment_status = 'enriched'),
    'failed', count(*) filter (where enrichment_status = 'failed'),
    'skipped', count(*) filter (where enrichment_status = 'skipped')
  )
  from public.leads
$$;

-- Filtering -----------------------------------------------------------------
-- f is the filter object used by the Leads page and saved searches.
-- skip names one filter group to ignore (used for facet counts).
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

-- Set-returning search used with PostgREST .order() .range() and count=exact
create or replace function public.search_leads(f jsonb default '{}'::jsonb)
returns setof public.leads
language sql
stable
set search_path = public
as $$
  select l.* from public.leads l where public.lead_matches(l, coalesce(f, '{}'::jsonb), '')
$$;

-- Live facet counts. Each group is counted with every other filter applied
-- but its own, so selecting one status still shows counts for the others.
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
    'has_social', (select count(*) from public.leads l where l.socials <> '{}'::jsonb and public.lead_matches(l, f, 'has_social'))
  )
$$;

-- Dashboard -----------------------------------------------------------------
create or replace function public.dashboard_stats(p_days integer default 30)
returns jsonb
language sql
stable
set search_path = public
as $$
  with base as (
    select
      count(*) as total,
      count(*) filter (where created_at >= now() - interval '7 days') as new_this_week,
      count(*) filter (where status <> 'new') as contacted,
      count(*) filter (where status in ('replied', 'demo_booked', 'trial', 'won')) as replied,
      count(*) filter (where status in ('demo_booked', 'trial', 'won')) as demos,
      count(*) filter (where status = 'won') as won,
      count(*) filter (where next_follow_up <= current_date) as follow_ups_due
    from public.leads
  )
  select jsonb_build_object(
    'total', b.total,
    'new_this_week', b.new_this_week,
    'contacted', b.contacted,
    'replied', b.replied,
    'reply_rate', case when b.contacted > 0 then round(b.replied::numeric * 100 / b.contacted, 1) else 0 end,
    'demos', b.demos,
    'won', b.won,
    'follow_ups_due', b.follow_ups_due,
    'by_status', (
      select coalesce(jsonb_agg(jsonb_build_object('value', k, 'count', c)), '[]'::jsonb)
      from (select status::text k, count(*) c from public.leads group by 1) t
    ),
    'by_source', (
      select coalesce(jsonb_agg(jsonb_build_object('value', k, 'count', c) order by c desc), '[]'::jsonb)
      from (select s k, count(*) c from public.leads, unnest(sources) s group by 1) t
    ),
    'by_location', (
      select coalesce(jsonb_agg(jsonb_build_object('value', k, 'count', c) order by c desc), '[]'::jsonb)
      from (
        select coalesce(location, 'Unknown') k, count(*) c from public.leads
        group by 1 order by 2 desc limit 10
      ) t
    ),
    'activity', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'day', to_char(d.day, 'YYYY-MM-DD'),
        'call', coalesce(a.calls, 0),
        'email', coalesce(a.emails, 0),
        'whatsapp', coalesce(a.whatsapps, 0),
        'dm', coalesce(a.dms, 0)
      ) order by d.day), '[]'::jsonb)
      from generate_series(current_date - (greatest(p_days, 1) - 1), current_date, interval '1 day') as d(day)
      left join (
        select
          created_at::date as day,
          count(*) filter (where kind = 'call') as calls,
          count(*) filter (where kind = 'email') as emails,
          count(*) filter (where kind = 'whatsapp') as whatsapps,
          count(*) filter (where kind = 'dm') as dms
        from public.activities
        where created_at >= current_date - (greatest(p_days, 1) - 1)
        group by 1
      ) a on a.day = d.day::date
    ),
    'enrichment', public.enrichment_counts()
  )
  from base b
$$;

-- Atomic counters for a running search ---------------------------------------
create or replace function public.record_search_progress(
  p_search_id uuid,
  p_credits integer,
  p_found integer,
  p_new integer,
  p_error jsonb default null
)
returns void
language sql
set search_path = public
as $$
  update public.searches set
    credits_used = credits_used + greatest(coalesce(p_credits, 0), 0),
    found_count = found_count + greatest(coalesce(p_found, 0), 0),
    new_lead_count = new_lead_count + greatest(coalesce(p_new, 0), 0),
    errors = case when p_error is null then errors else errors || jsonb_build_array(p_error) end
  where id = p_search_id
$$;
