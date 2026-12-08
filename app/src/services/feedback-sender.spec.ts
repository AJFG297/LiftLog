import { sendFeedbackToRelay } from '@/services/feedback-sender';
import { describe, expect, it, vi } from 'vitest';

const issue = { title: 'Bug: x', body: 'y', labels: ['feedback'] };

describe('sendFeedbackToRelay', () => {
  it('posts the issue and returns the created issue link', async () => {
    const fetchFn = vi.fn(async () => Response.json({ url: 'https://github.com/o/r/issues/1' }, { status: 201 }));
    expect(await sendFeedbackToRelay('https://relay.example', issue, fetchFn)).toEqual({
      ok: true,
      issueUrl: 'https://github.com/o/r/issues/1',
    });
    expect(fetchFn).toHaveBeenCalledWith(
      'https://relay.example',
      expect.objectContaining({ method: 'POST', body: JSON.stringify(issue) }),
    );
  });

  it('still counts a sent issue when the relay returns no link', async () => {
    const fetchFn = vi.fn(async () => new Response(null, { status: 204 }));
    expect(await sendFeedbackToRelay('https://relay.example', issue, fetchFn)).toEqual({
      ok: true,
      issueUrl: undefined,
    });
  });

  it('fails on an error status or a network error', async () => {
    expect(
      await sendFeedbackToRelay(
        'u',
        issue,
        vi.fn(async () => new Response('no', { status: 502 })),
      ),
    ).toEqual({
      ok: false,
    });
    expect(
      await sendFeedbackToRelay(
        'u',
        issue,
        vi.fn(async () => {
          throw new TypeError('Network request failed');
        }),
      ),
    ).toEqual({ ok: false });
  });
});
