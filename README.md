# mentor-mentee

MentorTrack: students send a short update, and the mentor sees who is Red, Amber or Green.

- Live demo: https://mentortrack-demo.vercel.app
- App: `index.html` (one file, no build step)
- Plan: `MENTOR_PLAN.md`

- Backend: `api/updates.js` (Vercel Function), stored in a private Vercel Blob store

This is a demo with sample data. There is no login: anyone with the link can read, change or reset updates. Use student codes only.
The app does not call an LLM API yet: it prepares a prompt to copy into Claude.
