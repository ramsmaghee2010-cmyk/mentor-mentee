# mentor-mentee

MentorTrack: students send a short update, and the mentor sees who is Red, Amber or Green.

- Live demo: https://mentortrack-demo.vercel.app
- App: `index.html` (one file, no build step)
- Plan: `MENTOR_PLAN.md`

- Server: Vercel Functions in `api/`, data in a private Vercel Blob store
- Colour rules: `lib/rules.js`. Tests: `npm test`

## Connect the LLM API

1. Create an API key at https://platform.claude.com and set a spending limit. API use is billed separately from a Claude subscription.
2. In Vercel, open the project, then **Settings → Environment Variables**, and add:
   - `ANTHROPIC_API_KEY`: your key
   - `MENTOR_PASSCODE`: a long passcode that only the mentor knows (English letters, numbers and symbols)
3. Redeploy, because new variables only work in a new deployment.
4. Open the app, enter the passcode and press **Run agent**.

The agent can run 10 times a day. The model needs Anthropic to keep request data for 30 days.

This is a demo with sample data. Anyone with the link can read updates and approved messages, and can post an update.
Only the mentor can run the agent, approve messages or reset the data. Use student codes only.
