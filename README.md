# mentor-mentee

MentorTrack: students send a short update, and the mentor sees who is Red, Amber or Green.

- Live demo: https://mentortrack-demo.vercel.app
- App: `index.html` (one file, no build step)
- Plan: `MENTOR_PLAN.md`

- Server: Vercel Functions in `api/`, data in a private Vercel Blob store
- Colour rules: `lib/rules.js`. Tests: `npm test`

## Connect the LLM API

The app works with Gemini, Groq or OpenRouter. One key is enough. With more than one, the next is tried if one fails.

| Key in Vercel | Where to create it | Default model | To change the model |
|---|---|---|---|
| `GEMINI_API_KEY` | https://aistudio.google.com/apikey | `gemini-3.8-flash` | `GEMINI_MODEL` |
| `GROQ_API_KEY` | https://console.groq.com/keys | `openai/gpt-oss-120b` | `GROQ_MODEL` |
| `OPENROUTER_API_KEY` | https://openrouter.ai/settings/keys | `openrouter/free` | `OPENROUTER_MODEL` |

1. Create at least one key.
2. In Vercel, open the project, then **Settings → Environment Variables**, and add it with `MENTOR_PASSCODE`,
   a long passcode that only the mentor knows (English letters and numbers).
3. Redeploy, because new variables only work in a new deployment.
4. Open the app, enter the passcode and press **Run agent**.

If Gemini is busy, the app tries once more, then uses `gemini-3.5-flash-lite` (change with `GEMINI_BACKUP_MODEL`).

The agent can run 10 times a day. Free tiers have their own limits, and some may keep or train on what you send.

This is a demo with sample data. Anyone with the link can read updates and approved messages, and can post an update.
Only the mentor can run the agent, approve messages or reset the data. Use student codes only.
