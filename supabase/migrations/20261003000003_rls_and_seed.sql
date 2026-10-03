-- AJ software LeadFinder: Row Level Security and seed data.
-- Single admin app: any authenticated user gets full access, anon gets nothing.
-- The service role (used only by the cron job on the server) bypasses RLS.

do $$
declare
  t text;
begin
  foreach t in array array[
    'leads', 'activities', 'lists', 'list_leads', 'saved_searches',
    'searches', 'serper_cache', 'directory_sources', 'settings'
  ]
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format(
      'create policy %I on public.%I for all to authenticated using (true) with check (true)',
      t || '_authenticated_all', t
    );
    execute format('revoke all on public.%I from anon', t);
  end loop;
end
$$;

-- Functions: callable by signed-in users and the service role only.
do $$
declare
  fn text;
begin
  foreach fn in array array[
    'public.jsonb_text_array(jsonb)',
    'public.find_lead_match(jsonb)',
    'public.apply_lead_merge(uuid, jsonb)',
    'public.merge_one_lead(jsonb, uuid)',
    'public.merge_leads(jsonb, uuid)',
    'public.claim_enrichment_batch(integer)',
    'public.complete_enrichment(uuid, jsonb, boolean, text)',
    'public.enrichment_counts()',
    'public.lead_matches(public.leads, jsonb, text)',
    'public.search_leads(jsonb)',
    'public.lead_facets(jsonb)',
    'public.dashboard_stats(integer)',
    'public.record_search_progress(uuid, integer, integer, integer, jsonb)'
  ]
  loop
    execute format('revoke all on function %s from public, anon', fn);
    execute format('grant execute on function %s to authenticated, service_role', fn);
  end loop;
end
$$;

-- Seed: settings row -----------------------------------------------------------
insert into public.settings (id, offer_text, templates)
values (
  1,
  'AJ software builds a simple LMS for tuition academies, coaching centers and online tutors. Students get one app for classes, homework, tests and fee reminders. Parents see progress. Teachers save hours every week on admin. Setup takes a day and we offer a free 14 day trial.',
  jsonb_build_object(
    'email', 'Subject: Quick idea for {name}

Hi {name} team,

I came across {name} while looking at {type} options in {location}. We built an LMS for academies like yours that handles classes, homework, tests and fee reminders in one place.

Would you be open to a 15 minute demo this week?

Thanks,
Ajwaad
AJ software',
    'whatsapp', 'Hi {name}, this is Ajwaad from AJ software. We help {type}s in {location} run classes, homework, tests and fee reminders from one simple app. Could I share a quick 2 minute video?',
    'dm', 'Hi {name}! Love what you are doing for students in {location}. We built an LMS that saves academies hours on admin every week. Happy to show you a quick demo if useful.',
    'style_notes', 'Friendly, short, plain English. No hype. Mention one specific detail about the lead when available.'
  )
)
on conflict (id) do nothing;

-- Seed: directory sources ------------------------------------------------------
insert into public.directory_sources (name, domain, enabled) values
  ('Edarabia', 'edarabia.com', true),
  ('Yellow Pages UAE', 'yellowpages.ae', true),
  ('Superprof UAE', 'superprof.ae', true),
  ('MyPrivateTutor UAE', 'myprivatetutor.ae', true)
on conflict (domain) do nothing;
