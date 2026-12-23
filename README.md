# AJ software LeadFinder

A lead generation CRM for selling an LMS to tuition academies, coaching centers and online tutors, starting with Dubai. Apollo style: dense tables, filter driven, dark by default.

**Stack:** Next.js 15 (App Router, TypeScript), Tailwind CSS 4, shadcn/ui style components on Radix, TanStack Table, Supabase (Postgres + Auth via `@supabase/ssr`), Serper.dev, Claude Haiku 4.5, Vercel.

---

## 1. Prerequisites

- Node.js 20 or newer
- A Supabase project (free tier is fine)
- A Serper.dev API key
- An Anthropic API key
- A Vercel account (for deployment)
- Optional: the Supabase CLI (`npm i -g supabase`) for pushing migrations and generating types

## 2. Supabase project and migrations

1. Create a project at https://supabase.com/dashboard.
2. Apply the SQL in `supabase/migrations` **in filename order**. Pick one way:
   - **SQL editor (no CLI):** open *SQL Editor*, paste each file's contents in order and run it:
     1. `20261003000001_schema.sql` (tables, enums, indexes, unique constraints)
     2. `20261003000002_functions.sql` (merge/dedupe, enrichment queue, filters, facet counts, dashboard)
     3. `20261003000003_rls_and_seed.sql` (Row Level Security, default settings, the four UAE directories)
     4. `20261025000004_qualification_outreach.sql` (lead scoring, do not contact list, outreach queue and follow ups)
   - **CLI:**
     ```bash
     supabase login
     supabase link --project-ref YOUR_PROJECT_REF
     supabase db push
     ```
3. Row Level Security is enabled on every table. Only signed-in users can read or write. The anon role has no access.

### TypeScript types

`src/types/database.ts` already matches the migrations. If you change the schema, regenerate it:

```bash
SUPABASE_PROJECT_ID=your-project-ref npm run gen:types
```

## 3. Create the admin user

There is no public signup.

1. Supabase dashboard > **Authentication > Users > Add user > Create new user**.
2. Enter your email and a strong password, and tick **Auto Confirm User**.
3. Recommended: **Authentication > Sign In / Providers > Email**, turn off **Allow new users to sign up**, so nobody else can create an account through the Auth API.

## 4. API keys

Copy the example file and fill it in:

```bash
cp .env.example .env.local
```

| Variable | Where to get it |
|---|---|
| `SUPABASE_URL` | Supabase > Project Settings > API > Project URL |
| `SUPABASE_ANON_KEY` | Same page, `anon` `public` key |
| `SUPABASE_SERVICE_ROLE_KEY` | Same page, `service_role` key. Server only, used by the cron job |
| `SERPER_API_KEY` | https://serper.dev/api-key |
| `ANTHROPIC_API_KEY` | https://console.anthropic.com/settings/keys |
| `ANTHROPIC_MODEL` | Optional. Defaults to `claude-haiku-4-5` |
| `CRON_SECRET` | Any long random string, e.g. `openssl rand -hex 32` |

None of these use the `NEXT_PUBLIC_` prefix, so none are bundled into browser JavaScript. All Supabase, Serper and Anthropic calls happen in server routes. The service role client imports `server-only`, so the build fails if anything tries to pull it into client code.

## 5. Run locally

```bash
npm install
npm run dev
```

Open http://localhost:3000, sign in with the admin user, then:

1. **Settings:** edit your offer text and message templates, check the directory list, confirm the server configuration shows green.
2. **Search:** enter `Dubai`, keep the suggested types, tick sources, check the credit estimate, press Enter.
3. **Leads:** filter, open a lead, click **Draft messages**.

Useful scripts: `npm run typecheck`, `npm run lint`, `npm run build`.

## 6. Deploy to Vercel

1. Push this folder to a GitHub repository.
2. Vercel > **Add New > Project**, import the repository. The framework preset is detected as Next.js.
3. **Settings > Environment Variables:** add every variable from section 4 for Production (and Preview if you use it).
4. Deploy. Then in Supabase > **Authentication > URL Configuration**, set **Site URL** to your Vercel URL.

### Cron job (`vercel.json`)

```json
{
  "crons": [
    { "path": "/api/cron/enrich", "schedule": "0 3 * * *" }
  ]
}
```

- Vercel calls `/api/cron/enrich` and sends `Authorization: Bearer <CRON_SECRET>` automatically when `CRON_SECRET` is set. Any request without it gets a 401.
- The route uses the service role key (there is no user session) and processes leftover enrichment batches for about 45 seconds.
- **Hobby plan:** cron jobs can run at most once a day, so the default is 03:00 UTC daily.
- **Pro plan:** you can run it more often, for example `"*/15 * * * *"`.
- Test it by hand:
  ```bash
  curl -H "Authorization: Bearer $CRON_SECRET" https://your-app.vercel.app/api/cron/enrich
  ```

## How it works

### Discovery sources

Each source lives in `src/lib/sources/` and implements one interface (`DiscoverySource` in `types.ts`): input is a location plus target types, output is normalized leads. To add a source, write a module and register it in `src/lib/sources/index.ts`.

| Source | What it does |
|---|---|
| Maps (`maps.ts`) | Serper Maps for `"{type} in {location}"`, paginated, falls back to Places. Saves name, address, phone, website, rating, reviews, Maps URL and cid. |
| Web (`web.ts`) | Serper search for the same queries. Skips social sites, directories and "top 10" articles. Local pack results keep their cid. |
| Social (`social.ts`) | Serper `site:` searches on instagram.com, facebook.com, linkedin.com/company, linkedin.com/in and x.com. Reads only the search snippet: profile URL, handle, name, bio, and any email, phone or wa.me link in it. Never visits or logs into the platforms. |
| Directories (`directories.ts`) | For each enabled directory in Settings, a `site:` search finds listing pages. Public pages are fetched server side (robots.txt respected, pages that block bots are skipped) and Claude Haiku extracts leads from the text. Blocked pages fall back to the search snippets. |
| Paste and extract | Paste any text. It is split into parts, Haiku extracts leads, and you edit or untick rows in a preview before saving. |
| CSV import | Upload a CSV, map columns (auto guessed from headers), import in batches. |

A search is split into small tasks (one source and one type each). The browser runs them three at a time through `/api/search/[id]/run`, so one failing source shows an error on its row and the rest continue.

### Dedupe

- Unique constraints on `cid`, normalized `domain`, and each normalized social profile URL (Instagram, Facebook, LinkedIn, X).
- Phones are normalized to E.164 (`050 123 4567` becomes `+971501234567`) and checked against both phone and WhatsApp.
- Every save goes through the `merge_leads` database function. It finds an existing match by any identity. If one exists, it merges new emails, phones, socials and the extra source into it, and leaves status, notes, follow up and created date untouched, so known leads never come back as new. Otherwise it inserts. A race on a unique constraint is retried and merged.

### Enrichment queue

- `leads.enrichment_status` is the queue: `pending`, `processing`, `enriched`, `failed`, plus `skipped` for leads with no website.
- `/api/enrich` claims about 5 leads with `FOR UPDATE SKIP LOCKED`, fetches each homepage plus its contact and about pages with 6 second timeouts, and extracts emails (junk filtered), wa.me links, phones, and social links.
- The browser keeps calling it while pending leads remain and shows a progress bar. The cron job finishes anything left over. Leads stuck in `processing` for 10 minutes are retried, up to 3 attempts.

### Credit saving

- Every Serper response is cached in `serper_cache`, keyed by a hash of endpoint plus query, so the same query never costs credits twice.
- 10 results per call by default (1 credit). The depth selector goes deeper per search.
- The Search page shows the estimated credits before running (cached queries counted as free), each search records credits used, the dashboard shows the remaining Serper balance, and any search estimated above 50 credits needs confirmation. The server enforces this too.

### Qualification and outreach

Only qualified leads are ever messaged.

1. **Qualify.** After enrichment, Claude Haiku scores each lead 0 to 100 against the ideal customer profile in Settings. Hard rules then cap the score: schools, universities, directories, articles and unrelated businesses are rejected, large chains and leads that already use an LMS are capped, and leads with no way to contact them are rejected. Each lead also gets its best email picked (named person over info@, and domains that cannot receive mail are dropped).
2. **Ready.** The Outreach page lists qualified leads that are still New, not marked do not contact, not on the suppression list, inside your target locations, and not already queued.
3. **Drafts.** Claude writes one message per lead on the best channel (WhatsApp first, then email, then social DM). You edit, approve, skip, or mark do not contact. Nothing is sent without approval.
4. **Send.** Approved messages open in your own WhatsApp, mail app or the social profile. Clicking logs the activity, moves the lead to Contacted, and schedules follow ups (default 3 and 7 days after the first message). Daily caps per channel are enforced.
5. **Follow ups.** Due follow ups get drafted and reviewed the same way. Every open item is cancelled automatically when a lead moves to Replied, Demo Booked, Trial, Won or Lost, or is marked do not contact.

Marking a lead do not contact also adds its emails, domain and phones to the suppression list, so the business stays blocked if a later search finds it again. Gmail sending is not connected yet; you send from your own apps.

### Gulf countries

`src/lib/countries.ts` knows the UAE, Qatar, Oman, Kuwait, Saudi Arabia and Bahrain: their cities, Google region and dialing code, and which numbers are mobiles. A search for "Doha" searches Google Qatar and reads local numbers as +974; enrichment, CSV import and lead edits use each lead's own location the same way. Places it doesn't recognise fall back to the region and phone code in Settings. WhatsApp is only picked for numbers that look like mobiles, because Gulf landlines can't receive it.

**Settings > Load Gulf LMS preset** fills the offer, ideal customer profile, templates and target cities for the Gulf campaign. Review it, then press Save settings.

### Tracked links

Set **Link in messages** in Settings (for example `https://www.ajtoolbox.com/`). Emails, and WhatsApp or DM follow ups, then link to it with the lead's own `?ref=` code (the first 8 characters of its id, shown as "Ref" in the lead panel). First WhatsApps and DMs never carry a link. The ajtoolbox.com site passes that code to Calendly as `utm_term`, so a booking shows which lead it came from. Open `/leads?ref=CODE` to jump to that lead.

### AI message drafts

The lead drawer's **Draft messages** button asks Claude Haiku for a cold email, a WhatsApp message and a social DM, using the lead's name, type, website or bio, your offer and your templates. Drafts are under 90 words and dashes are stripped. Nothing is sent automatically: copy, open in your mail app or WhatsApp, then **Log as sent**.

## Project layout

```
supabase/migrations/      SQL schema, functions, RLS, seed
src/middleware.ts         auth guard for every page and API route
src/lib/sources/          discovery source modules
src/lib/normalize.ts      phone, domain, social and email normalization
src/lib/serper.ts         Serper client with permanent cache
src/lib/fetch-page.ts     robots.txt aware page fetching and contact parsing
src/lib/enrich.ts         website enrichment queue worker
src/lib/ai.ts             Claude Haiku extraction and drafts
src/app/api/              server routes
src/app/(app)/            pages
src/components/           UI
```

## Notes and limits

- Google and directory results change over time, so the same search can find new leads later. Cached queries return the cached result; delete rows from `serper_cache` to force a refresh.
- Directory extraction reads up to 4 listing pages per directory and type, and up to 40,000 characters per page, to keep each request inside Vercel's time limit and to cap Haiku cost.
- All API routes set `maxDuration = 60` where they do slow work, which fits every Vercel plan.
