import { COUNTRIES } from "@/lib/countries";

/**
 * One-click campaign settings for Settings > "Load Gulf LMS preset". The button only fills
 * the form; nothing is saved until you press Save settings.
 */

const GULF = ["ae", "qa", "om", "kw"];

export const GULF_LMS_PRESET = {
  offer_text: `I set up a complete LMS for tuition academies, under the academy's own name and on its own domain (for example lms.youracademy.com).

What it does: live Zoom classes created automatically with attendance pulled from Zoom, one device per join link so links can't be shared, recordings and notes in chapter folders, topical and yearly past papers, timed MCQ tests marked instantly, assignments with checked copies, monthly fees with online payment or bank receipt upload, and a parent portal showing attendance and fees. Separate logins for the owner, teachers, TAs, front desk, students and parents.

Proof: it runs every day at Chembridge, Sir Faizan Saleem's O Level, IGCSE and A Level chemistry academy (lms.chembridge.org).

Terms: $1,000 paid once, half to start and half at go live. Includes 30 days of support after launch. No monthly fee and no per student fees. It runs on the academy's own hosting and domain, so they own it. Live in 2 to 4 weeks. Website: ajtoolbox.com`,

  icp_text: `Good fit (score high):
- Private tuition academies, coaching centres and tutoring institutes in the UAE, Qatar, Oman or Kuwait.
- Teaching school curricula, especially Cambridge (O Level, IGCSE, AS and A Level), Edexcel, IB, CBSE or American curriculum, or test prep (SAT, IELTS, entrance exams).
- 1 to 3 branches, or an online academy, with roughly 50 to 2,000 students.
- Signs they need an LMS: live or online classes, recorded lectures, batches, monthly fees, many courses or teachers, students and parents handled over WhatsApp, Google Forms or spreadsheets.
- Also good: well known individual teachers who run their own paid batches and have a YouTube or Instagram following.

Weaker fit (score in the middle):
- Single home tutors with no visible student base.
- Language, Quran, art, music or sports classes, unless they clearly run batches or online classes.

Never a fit (score low):
- Schools, nurseries, universities and colleges.
- Large chains or franchises, and anyone who clearly already uses an LMS or their own student app or portal.
- Directories, listings, articles, job posts and non education businesses.`,

  templates: {
    email: `Subject: Student portal for {name}

Hi {name} team,

(One specific line about something real on their website: a course, curriculum, branch or how they teach.)

I built the LMS that Chembridge, an O Level and A Level chemistry academy, runs on every day. Zoom classes with automatic attendance, recordings, tests, online fees and a parent portal, all under the academy's own name and domain.

Would a quick 20 minute demo be useful for {name}?

Ajwaad
AJ Toolbox`,
    whatsapp: `Hi {name}, I'm Ajwaad from AJ Toolbox. I set up LMS platforms for tuition academies in {location}: Zoom classes with automatic attendance, recordings, tests, online fees and a parent portal, under your own name and domain. Would you be open to a quick look?`,
    dm: `Hi {name}, I'm Ajwaad. I set up LMS platforms for academies: Zoom classes with automatic attendance, recordings, tests, fees and a parent portal, branded as your own. Would a short demo be useful?`,
    style_notes:
      "Simple, respectful English: many owners are South Asian or Arab expats. Never mention the price in a first message. The only goal is a 20 minute demo. Sign emails as Ajwaad, AJ Toolbox.",
    link: "https://www.ajtoolbox.com/",
  },

  unsubscribe_line: 'If this is not relevant for you, just reply "no" and I will not message again.',

  target_locations: COUNTRIES.filter((c) => GULF.includes(c.gl)).flatMap((c) => c.cities),
};
