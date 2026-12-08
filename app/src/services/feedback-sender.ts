import type { FeedbackIssue } from '@/models/feedback';

const SEND_TIMEOUT_MS = 15_000;

/**
 * The relay that turns feedback into a GitHub issue, which holds the token the app must never ship. Inlined at
 * build or update time, so setting it needs only an EAS Update. Unset, feedback opens GitHub's new-issue page.
 * The relay contract is in docs/Feedback.md.
 */
export const feedbackRelayUrl = process.env.EXPO_PUBLIC_FEEDBACK_URL?.trim() || undefined;

export type FeedbackSendResult = { ok: true; issueUrl: string | undefined } | { ok: false };

export async function sendFeedbackToRelay(
  relayUrl: string,
  issue: FeedbackIssue,
  fetchFn: typeof fetch = fetch,
): Promise<FeedbackSendResult> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS);
  try {
    const response = await fetchFn(relayUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(issue),
      signal: controller.signal,
    });
    if (!response.ok) {
      return { ok: false };
    }
    const json = (await response.json().catch(() => undefined)) as { url?: unknown } | undefined;
    return { ok: true, issueUrl: typeof json?.url === 'string' ? json.url : undefined };
  } catch {
    return { ok: false };
  } finally {
    clearTimeout(timeout);
  }
}
