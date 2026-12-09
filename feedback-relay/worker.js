// Turns feedback from the Forza app into a GitHub issue. The app can't hold a GitHub token (anyone could pull it
// out of the APK), so this Worker holds it and accepts only what a feedback note needs. See README.md.

const ALLOWED_LABELS = new Set(['feedback', 'bug', 'enhancement']);
const MAX_TITLE = 120;
const MAX_BODY = 8000;

export default {
  async fetch(request, env) {
    if (request.method !== 'POST') {
      return json({ error: 'POST feedback as JSON' }, 405);
    }

    let input;
    try {
      input = await request.json();
    } catch {
      return json({ error: 'Body must be JSON' }, 400);
    }

    const title = typeof input?.title === 'string' ? input.title.trim().slice(0, MAX_TITLE) : '';
    const body = typeof input?.body === 'string' ? input.body.slice(0, MAX_BODY) : '';
    const labels = Array.isArray(input?.labels) ? input.labels.filter((label) => ALLOWED_LABELS.has(label)) : [];
    if (!title || !body.trim()) {
      return json({ error: 'title and body are required' }, 400);
    }

    const response = await fetch(`https://api.github.com/repos/${env.GITHUB_REPO}/issues`, {
      method: 'POST',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${env.GITHUB_TOKEN}`,
        'Content-Type': 'application/json',
        'User-Agent': 'forza-feedback-relay',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      body: JSON.stringify({ title, body, labels }),
    });

    if (!response.ok) {
      // The app falls back to GitHub's own page, so the status is all it needs; the detail goes to the Worker log.
      console.error('GitHub refused the issue', response.status, await response.text());
      return json({ error: 'Could not create the issue' }, 502);
    }
    const issue = await response.json();
    return json({ url: issue.html_url }, 201);
  },
};

function json(value, status) {
  return new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
}
