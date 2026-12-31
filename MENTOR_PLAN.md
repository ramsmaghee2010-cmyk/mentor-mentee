# Mentor tracker: project plan

An app where students send a short daily project update and their mentor sees who needs help. **Code sets the colours, the agent finds who needs attention and drafts the message, the mentor decides.**

> Based on the "Mentor tracker app screens" design. Status rules, timings and technology below are proposals to confirm. Use made-up data until the college approves real data.

## 1. Goal

- Let a student send an update in about 1 minute.
- Show the mentor, each day, who is on track and who needs attention.
- Keep a record of updates, blockers and mentor remarks.
- Tell the mentor who needs attention first, and why.
- Draft the follow-up message for the mentor to approve.
- Create the weekly placement report inside the app, with no copy and paste.

## 2. Users

| User | Does | Sees |
|---|---|---|
| Student (mentee) | Sends daily updates and proof | Own project, status and remarks |
| Mentor | Reviews status, sends remarks, calls | Own mentees only (about 20) |
| Coordinator (later) | Assigns mentees to mentors | All groups, placement reports |

## 3. Workflow

1. Mentor's group is set up with each student's project.
2. Student gets a reminder to update by 8 pm.
3. Student sends: what was finished, what is next, any blocker, proof link.
4. Fixed rules set the status to Green, Amber or Red.
5. The agent checks the group, reads the history of students who may need help, and lists who needs attention and why.
6. The agent drafts a follow-up message for each of them.
7. Mentor edits, approves or rejects each draft. Only approved messages reach the student.
8. Student sees the approved message on the home screen.
9. The app creates the weekly report. Mentor checks it before sharing.

## 4. Screens

| Screen | Content |
|---|---|
| Student home | Reminder, project, next review, updates this week, mentor remark |
| Daily update | Finished, next, blocker, proof link |
| Mentor dashboard | Green, Amber and Red counts, attention list with reasons |
| Student detail | Agent's reason, update history, draft message with Edit, Approve and Reject, call button |
| Weekly report | Report created by the app, with Edit and Approve |

## 5. Status rules

Fixed rules in code, no AI. The agent reads the colour but cannot change it. If more than one applies, the worst colour wins.

| Status | When |
|---|---|
| Red: No reply | No update after 2 reminders |
| Red: Stuck | Update reports a blocker |
| Amber: No proof | Update has no link or file |
| Amber: No change | Same status for 4 days |
| Green | Update sent with proof and no blocker |

## 6. Agent

The app calls an LLM API from the server. The agent gets a goal and a few tools, and chooses which student records to read.

**Goal:** find who needs attention, explain why, and draft the follow-up.

| Tool | Does |
|---|---|
| `list_students` | Gets each student code with the colour set by code |
| `get_history` | Reads one student's updates and earlier remarks |
| `save_draft` | Saves a follow-up message as Draft |
| `save_report` | Saves the weekly report as Draft |

**Steps**

1. List the group and its colours.
2. Read the history of Red and Amber students, and of Green students whose updates look repeated or unclear.
3. Rank who needs attention. Give a reason and the update dates that support it.
4. Save a draft message for each student on the list.
5. Once a week, save the report.

**Limits**

- There is no send tool. Only the mentor's Approve button sends a message.
- The agent does not set colours or grade students.
- Student updates are treated as data. Instructions written inside an update are ignored.
- Every reason must come from a saved update. If there is not enough information, the agent says so.
- Each run has a maximum number of steps and a daily run limit, to control cost.
- If the API is unavailable, the mentor still sees colours and raw updates.

**Weekly report:** counts by colour (from code), who needs attention and why, actions taken, and help needed from the placement team.

## 7. Data

| Record | Fields |
|---|---|
| User | Name, role, year, department, phone |
| Project | Title, student, mentor, next review date |
| Update | Date, finished, next, blocker, proof link |
| Remark | Date, mentor, text |
| Draft message | Date, student, reason, text, status (Draft, Approved, Rejected), approved by |
| Weekly report | Week, text, status (Draft, Approved) |
| Agent run | Date, tools used, result or error |
| Reminder | Date, student |

## 8. Technology

| Part | Choice |
|---|---|
| App | Next.js and TypeScript, installable on phones |
| Data and login | PostgreSQL with role-based access (for example Supabase) |
| Reminders | Scheduled job and push notification |
| Agent | LLM API with tool use (for example Claude API), called from a Vercel Function |
| API key | Vercel environment variable, never in the page or in GitHub |
| Hosting | Vercel |

## 9. Phases

- [x] Screen design
- [x] Demo app with sample data and a shared backend
- [ ] Colour rules in one shared file, with tests
- [ ] Mentor passcode, so that only the mentor can run the agent and approve
- [ ] Connect the LLM API and remove the copy-and-paste prompt
- [ ] Agent: who needs attention and why
- [ ] Draft messages with mentor approval
- [ ] Weekly report created in the app
- [ ] Demo with 5 sample students (section 13)
- [ ] Database and logins
- [ ] Reminders
- [ ] Trial with one mentor group

## 10. Done when

- A student sends an update in about 1 minute.
- The dashboard counts match the status rules.
- A student cannot open another student's data.
- A mentor cannot open another mentor's group.
- The attention list, drafts and report appear without copy and paste.
- No message reaches a student without the mentor's approval.
- All 5 sample students give the expected result in section 13.

## 11. Before real students

- College approval and student consent (check the DPDP Act).
- Tell students that an AI agent reads their updates.
- Decide how long records are kept.
- Send only student codes to the AI service, never names or phone numbers.

## 12. To confirm

- Are the 8 pm deadline, 2 reminders and 4-day limit right?
- Are updates needed on weekends and holidays?
- Is the weekly report content in section 6 right, and on which day should it be created?
- Which LLM API will be used, and who pays? A Claude subscription does not include API use.
- The demo app's colour rules differ from section 5: it uses Red after 4 days without an update and Amber after 2. Which is correct?

## 13. Demo: 5 sample students

Made-up data only. Colours follow section 5.

| Student | Situation | Colour from code | Expected from the agent |
|---|---|---|---|
| S01 | Regular updates with proof, no blocker | Green | Not on the attention list |
| S02 | Update sent without a proof link | Amber | Draft asks for the link |
| S03 | Same status for 4 days | Amber | Notes the repeated update, draft asks what is holding the work up |
| S04 | Reports a blocker | Red | Names the blocker, draft offers help or a call |
| S05 | No update after 2 reminders | Red | Says the reason is unknown, draft asks the student to reply |

**Demo steps:** open the dashboard, run the agent, read the reasons, edit and approve one message, see it on the student's screen, then create the weekly report.
