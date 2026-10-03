-- AJ software LeadFinder: core schema

-- Enums ---------------------------------------------------------------------
create type public.lead_status as enum ('new', 'contacted', 'replied', 'demo_booked', 'trial', 'won', 'lost');
create type public.lead_kind as enum ('business', 'individual');
-- 'skipped' means the lead has no website, so there is nothing to enrich.
create type public.enrichment_status as enum ('pending', 'processing', 'enriched', 'failed', 'skipped');
create type public.activity_kind as enum ('call', 'email', 'whatsapp', 'dm', 'note', 'status_change');

-- Searches (history) --------------------------------------------------------
create table public.searches (
  id uuid primary key default gen_random_uuid(),
  location text not null,
  types text[] not null default '{}',
  sources text[] not null default '{}',
  depth integer not null default 1 check (depth between 1 and 10),
  status text not null default 'running' check (status in ('running', 'completed', 'failed')),
  found_count integer not null default 0,
  new_lead_count integer not null default 0,
  estimated_credits integer not null default 0,
  credits_used integer not null default 0,
  errors jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create index searches_created_at_idx on public.searches (created_at desc);

-- Leads ---------------------------------------------------------------------
create table public.leads (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind public.lead_kind not null default 'business',
  type text,
  location text,
  address text,
  phone text,
  phone_normalized text,
  whatsapp text,
  emails text[] not null default '{}',
  website text,
  domain text,
  socials jsonb not null default '{}'::jsonb,
  bio text,
  rating numeric(3, 1) check (rating is null or (rating >= 0 and rating <= 5)),
  review_count integer,
  sources text[] not null default '{}',
  source_urls text[] not null default '{}',
  cid text,
  maps_url text,
  status public.lead_status not null default 'new',
  notes text,
  next_follow_up date,
  enrichment_status public.enrichment_status not null default 'pending',
  enrichment_error text,
  enrichment_attempts integer not null default 0,
  enrichment_started_at timestamptz,
  enriched_at timestamptz,
  first_search_id uuid references public.searches (id) on delete set null,
  last_activity_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  fts tsvector generated always as (
    to_tsvector('simple'::regconfig, coalesce(name, '') || ' ' || coalesce(bio, ''))
  ) stored,
  constraint leads_socials_is_object check (jsonb_typeof(socials) = 'object'),
  -- Dedupe: one lead per Google Maps cid and per normalized domain
  constraint leads_cid_key unique (cid),
  constraint leads_domain_key unique (domain)
);

-- Dedupe: one lead per normalized social profile URL (per platform)
create unique index leads_social_instagram_key on public.leads ((socials ->> 'instagram')) where socials ? 'instagram';
create unique index leads_social_facebook_key on public.leads ((socials ->> 'facebook')) where socials ? 'facebook';
create unique index leads_social_linkedin_key on public.leads ((socials ->> 'linkedin')) where socials ? 'linkedin';
create unique index leads_social_x_key on public.leads ((socials ->> 'x')) where socials ? 'x';

-- Phone dedupe is a lookup check (branches can share numbers), so plain indexes
create index leads_phone_normalized_idx on public.leads (phone_normalized) where phone_normalized is not null;
create index leads_whatsapp_idx on public.leads (whatsapp) where whatsapp is not null;

create index leads_status_idx on public.leads (status);
create index leads_location_idx on public.leads (location);
create index leads_type_idx on public.leads (type);
create index leads_enrichment_status_idx on public.leads (enrichment_status);
create index leads_next_follow_up_idx on public.leads (next_follow_up) where next_follow_up is not null;
create index leads_created_at_idx on public.leads (created_at desc);
create index leads_sources_idx on public.leads using gin (sources);
create index leads_fts_idx on public.leads using gin (fts);
create index leads_first_search_idx on public.leads (first_search_id);

-- Activities ----------------------------------------------------------------
create table public.activities (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.leads (id) on delete cascade,
  kind public.activity_kind not null,
  text text,
  created_at timestamptz not null default now()
);
create index activities_lead_id_idx on public.activities (lead_id, created_at desc);
create index activities_created_at_idx on public.activities (created_at desc);

-- Lists ---------------------------------------------------------------------
create table public.lists (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  created_at timestamptz not null default now()
);

create table public.list_leads (
  list_id uuid not null references public.lists (id) on delete cascade,
  lead_id uuid not null references public.leads (id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (list_id, lead_id)
);
create index list_leads_lead_id_idx on public.list_leads (lead_id);

-- Saved searches (filter combinations) --------------------------------------
create table public.saved_searches (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  filters jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- Serper response cache -----------------------------------------------------
create table public.serper_cache (
  id uuid primary key default gen_random_uuid(),
  endpoint text not null,
  query_hash text not null unique,
  query jsonb,
  response jsonb not null,
  created_at timestamptz not null default now()
);

-- Directory and marketplace sources -----------------------------------------
create table public.directory_sources (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  domain text not null unique,
  -- Optional direct search URL, e.g. https://www.example.com/search?q={query}
  -- Placeholders: {query}, {type}, {location}
  search_url_pattern text,
  enabled boolean not null default true,
  created_at timestamptz not null default now()
);

-- Settings (single row) -----------------------------------------------------
create table public.settings (
  id integer primary key default 1 check (id = 1),
  offer_text text not null default '',
  templates jsonb not null default '{}'::jsonb,
  serper_gl text not null default 'ae',
  default_country_code text not null default '971',
  updated_at timestamptz not null default now()
);

-- Triggers ------------------------------------------------------------------
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end
$$;

create trigger leads_touch_updated_at before update on public.leads
  for each row execute function public.touch_updated_at();
create trigger settings_touch_updated_at before update on public.settings
  for each row execute function public.touch_updated_at();

create or replace function public.activities_bump_lead()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  update public.leads set last_activity_at = new.created_at where id = new.lead_id;
  return new;
end
$$;

create trigger activities_bump_lead after insert on public.activities
  for each row execute function public.activities_bump_lead();
