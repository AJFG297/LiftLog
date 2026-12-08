import { buildFeedbackIssue, buildFeedbackIssueUrl, FeedbackContext } from '@/models/feedback';
import { describe, expect, it } from 'vitest';

const context: FeedbackContext = {
  screen: '/routines/program/abc',
  previousScreens: ['/', '/routines'],
  appVersion: '1.4.0',
  updateId: '0a1b2c3d',
  platformOs: 'android',
  platformVersion: 35,
};

describe('buildFeedbackIssue', () => {
  it('titles the issue from the first line and lists where the person was', () => {
    const issue = buildFeedbackIssue({ kind: 'bug', message: '  Save does nothing\nTried twice  ', context });
    expect(issue.title).toBe('Bug: Save does nothing');
    expect(issue.labels).toEqual(['feedback', 'bug']);
    expect(issue.body).toBe(
      [
        'Save does nothing\nTried twice',
        '',
        '---',
        '_Sent from the app_',
        '',
        '- **Screen:** `/routines/program/abc`',
        '- **Before that:** `/` → `/routines`',
        '- **App version:** 1.4.0 (update 0a1b2c3d)',
        '- **Platform:** android 35',
      ].join('\n'),
    );
  });

  it('cuts a long first line at a word', () => {
    const message = 'It would be great if the rest timer could also vibrate on my watch when the rest is over please';
    const { title } = buildFeedbackIssue({ kind: 'idea', message, context });
    expect(title).toBe('Idea: It would be great if the rest timer could also vibrate on my watch when…');
  });

  it('leaves out what it does not know', () => {
    const { body, labels } = buildFeedbackIssue({
      kind: 'other',
      message: 'Nice app',
      context: { ...context, screen: undefined, previousScreens: [], updateId: undefined },
    });
    expect(labels).toEqual(['feedback']);
    expect(body).toContain('- **Screen:** `unknown`');
    expect(body).not.toContain('Before that');
    expect(body).toContain('- **App version:** 1.4.0\n');
  });
});

describe('buildFeedbackIssueUrl', () => {
  it('fills in the new-issue page', () => {
    const url = buildFeedbackIssueUrl('https://github.com/o/r', {
      title: 'Bug: a & b',
      body: 'x\ny',
      labels: ['feedback', 'bug'],
    });
    expect(url).toBe('https://github.com/o/r/issues/new?title=Bug%3A%20a%20%26%20b&body=x%0Ay&labels=feedback%2Cbug');
  });
});
