# MentorTrack college platform (`/app`)

## Audit of what existed
Plain HTML/JS, Vercel Functions, JSON files in private Vercel Blob, one shared mentor passcode, no accounts, no AI chat.
Gemini/Groq/OpenRouter are called from the server only (`api/_llm.js`); the platform reuses that.
Security gap in the demo: anyone with the link can read updates and post as any student. The demo at `/` is unchanged.

## What is built
Three logins (student, mentor, placement head), student registration with compulsory register number, department and year,
mentor accounts, assignments, college assignments, mentor workspaces with a 12-type form builder and preview, drafts,
file uploads (4 MB), corrections with earlier versions kept, approval, sharing, report versions, mentor-wise monitoring,
attention indicator, notifications, CSV export, printing, activity log, and a read-only AI assistant for each role.

Code: `app/` (screens), `api/app.js` and `api/_p/` (server), `lib/schema.js` (database).

## Set up in Vercel
1. Project → **Storage** → **Create Database** → **Neon (Postgres)** → connect it to this project. This adds `DATABASE_URL`.
2. Settings → Environment Variables → add `ADMIN_SETUP_CODE` (a long code you make up). `GEMINI_API_KEY` is already used.
3. Deploy this branch. Open `/app` → "First-time setup for the Placement Head".
4. Add departments, then mentors. Students register. Assign students to mentors.

Tables are created on the first request. The script only creates what is missing; it never drops or empties anything.

## Test
`npm install && npm test` runs the whole three-role workflow against an in-process Postgres.

## Not done or limited
- A Preview-only check at `/api/app?health` tests the database, private file storage and AI without showing any value.
- Excel export is CSV; PDF is the browser's "Save as PDF". No real `.xlsx` or generated PDF files.
- Questions are reordered with buttons, not drag-and-drop.
- Notifications are in the app only, not by email. Deadline reminders appear when the student opens the dashboard.
- No "forgot password" email. The Placement Head resets others; there is **no reset for the Placement Head's own password**.
- College assignments can be created and archived, not edited. Mentor details cannot be edited after creation.
- Registration is open to anyone with the link; there is no email check.
- The AI sends codes in place of names, but typed questions and submitted answers do go to the AI service.
  Use a plan whose data terms the college accepts before using real student data.

## Demo data (Preview only)

Preview must have its own database first, because `STORAGE_DATABASE_URL` is shared with Production.

1. In Neon, create a branch named `preview` from the main branch, with its data (this keeps the Placement Head account).
2. In Vercel, add `DATABASE_URL` with that branch's connection string, ticked for **Preview only**.
3. Redeploy the Preview. Sign in as Placement Head, open **Settings**, and choose **Load demo data**.

The loader refuses to run on Production, or while both variables point to the same server. It creates 9 departments, 9 mentors,
45 students, 18 workspaces and sample work, all marked as demo. Passwords are random, shown once as a CSV download, and never stored in plain text.
No sample files are uploaded.
