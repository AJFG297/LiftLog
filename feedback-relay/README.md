# Feedback relay

A Cloudflare Worker that turns feedback from the app's **Send feedback** sheet into a GitHub issue. The app can't
hold a GitHub token itself, so it posts the note here and this Worker creates the issue. It is free on Cloudflare's
Workers plan and never sleeps.

The contract the app relies on (`app/src/services/feedback-sender.ts`):

- `POST` JSON `{ "title": string, "body": string, "labels": string[] }`.
- Answers 2xx when the issue exists, optionally with `{ "url": "<issue page>" }` so the app can offer **View**.
- Anything else counts as failed, and the app offers GitHub's prefilled new-issue page instead.

## Set it up once

1. Turn on Issues for the repository (Settings → General → Features → Issues).
2. Create a [fine-grained token](https://github.com/settings/personal-access-tokens/new) for only this repository
   with **Issues: Read and write** and nothing else.
3. From this folder, sign in to Cloudflare and deploy:

   ```sh
   npx wrangler login
   npx wrangler secret put GITHUB_TOKEN   # paste the token
   npx wrangler deploy
   ```

   It prints the Worker's URL, such as `https://forza-feedback.<you>.workers.dev`.

4. Point the app at it: set `EXPO_PUBLIC_FEEDBACK_URL` to that URL in the EAS environments the app is built and
   updated from (expo.dev → the project → Environment variables, visibility Plain text, for preview and
   production). The app reads it as JavaScript, so the next `eas update` carries it: no new build needed.

Until step 4, Send feedback opens GitHub's prefilled new-issue page, which needs a GitHub account.

## Limits

The Worker accepts only a short title, a body up to 8,000 characters and the `feedback`, `bug` and `enhancement`
labels, so it can't be used to post anything else to the repository. Anyone who finds its URL could still file
issues through it; if that ever happens, add a Cloudflare rate-limiting rule on the Worker's route.
