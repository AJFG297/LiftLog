export type FeedbackKind = 'bug' | 'idea' | 'other';

export const feedbackKinds = ['bug', 'idea', 'other'] as const satisfies readonly FeedbackKind[];

/** Where the person was and what they were running when they wrote the feedback. */
export interface FeedbackContext {
  /** The route they were on when they opened feedback, e.g. `/routines/program/abc`. */
  screen: string | undefined;
  /** The routes before it, oldest first, so a report from You still shows where the trouble was. */
  previousScreens: readonly string[];
  appVersion: string;
  /** The first block of the over-the-air update id, when the phone runs one. */
  updateId: string | undefined;
  platformOs: string;
  platformVersion: string | number;
}

export interface Feedback {
  kind: FeedbackKind;
  message: string;
  context: FeedbackContext;
}

/** What a relay posts to GitHub's create-issue API, and what the prefilled new-issue page carries. */
export interface FeedbackIssue {
  title: string;
  body: string;
  labels: string[];
}

const TITLE_PREFIX: Record<FeedbackKind, string> = {
  bug: 'Bug',
  idea: 'Idea',
  other: 'Feedback',
};

const LABELS: Record<FeedbackKind, string[]> = {
  bug: ['feedback', 'bug'],
  idea: ['feedback', 'enhancement'],
  other: ['feedback'],
};

const TITLE_SUMMARY_LENGTH = 72;
/** GitHub caps an issue body at 65,536 characters; a feedback note never needs near that. */
export const FEEDBACK_MESSAGE_MAX_LENGTH = 5000;

export function buildFeedbackIssue({ kind, message, context }: Feedback): FeedbackIssue {
  const text = message.trim().slice(0, FEEDBACK_MESSAGE_MAX_LENGTH);
  return {
    title: `${TITLE_PREFIX[kind]}: ${summarise(text)}`,
    body: [text, '', '---', ...contextLines(context)].join('\n'),
    labels: LABELS[kind],
  };
}

/** The first line of the message, cut at a word near `TITLE_SUMMARY_LENGTH`. */
function summarise(text: string): string {
  const firstLine = text.split('\n', 1)[0]!.trim();
  if (firstLine.length <= TITLE_SUMMARY_LENGTH) {
    return firstLine;
  }
  const cut = firstLine.slice(0, TITLE_SUMMARY_LENGTH);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > TITLE_SUMMARY_LENGTH / 2 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

function contextLines(context: FeedbackContext): string[] {
  const lines = [
    `**Screen:** ${code(context.screen ?? 'unknown')}`,
    ...(context.previousScreens.length ? [`**Before that:** ${context.previousScreens.map(code).join(' → ')}`] : []),
    `**App version:** ${context.appVersion}${context.updateId ? ` (update ${context.updateId})` : ''}`,
    `**Platform:** ${context.platformOs} ${context.platformVersion}`,
  ];
  return ['_Sent from the app_', '', ...lines.map((line) => `- ${line}`)];
}

function code(value: string): string {
  return `\`${value.replaceAll('`', "'")}\``;
}

/**
 * GitHub's new-issue page with the issue filled in, for when no relay is set up. The person needs a GitHub
 * account and submits it themselves. Labels only apply when they can triage the repository.
 */
export function buildFeedbackIssueUrl(repoUrl: string, issue: FeedbackIssue): string {
  // Built by hand: React Native's URLSearchParams is incomplete.
  const fields: [string, string][] = [
    ['title', issue.title],
    ['body', issue.body],
    ['labels', issue.labels.join(',')],
  ];
  const query = fields.map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join('&');
  return `${repoUrl}/issues/new?${query}`;
}
