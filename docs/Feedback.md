# Feedback

**You → Send feedback** opens a sheet (`app/src/app/feedback.tsx`) where the person picks Bug, Idea or Other, types a
note and sends it. It becomes an issue on the GitHub repository.

## What goes with it

The issue body (`buildFeedbackIssue` in `app/src/models/feedback.ts`) ends with:

- **Screen**: the route the person was on when they opened the sheet.
- **Before that**: up to four routes before it, so a report sent from You still shows the screen the trouble was
  on. The root layout records each route as it shows (`app/src/services/screen-trail.ts`); the feedback route is
  never recorded. Paths only, no query strings.
- **App version**, plus the first block of the over-the-air update id when one is running, and **Platform** with its
  OS version.

The sheet shows the screen, version and platform under the message, so nothing is sent that the person can't see.
The title is the kind plus the note's first line, cut at a word. Labels: `feedback`, plus `bug` or `enhancement`.

## How it reaches GitHub

A GitHub token must never ship in the app, so issues are created by a relay that holds it:
[`feedback-relay/`](../feedback-relay/README.md), a Cloudflare Worker. The app posts to
`EXPO_PUBLIC_FEEDBACK_URL` (`app/src/services/feedback-sender.ts`), which is inlined at build or update time.

- **Relay set:** the sheet says Send. On success it closes and a toast thanks the person, with View when the relay
  returns the issue's URL. On failure the note stays and the sheet offers Continue on GitHub.
- **No relay:** the sheet says Continue on GitHub and opens GitHub's new-issue page with the title and body filled
  in. That needs a GitHub account, and labels only apply for people who can triage the repository.

The repository is public, so feedback issues are public too.

The loading screen's "stuck" help is outside the router, so it can't open the sheet. It still links to the bug report
issue template (`buildBugReportUrl` in `app/src/utils/app-links.ts`).
