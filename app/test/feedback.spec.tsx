import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '@/i18n/en.json';
import { recordScreen, resetScreenTrail } from '@/services/screen-trail';

const mocks = vi.hoisted(() => ({
  relayUrl: undefined as string | undefined,
  sendFeedbackToRelay: vi.fn(),
  openUrl: vi.fn(),
  back: vi.fn(),
  showToast: vi.fn(),
}));

vi.mock('react-native', () => ({
  Platform: { OS: 'android', Version: 35 },
  View: ({ children }: PropsWithChildren) => <div>{children}</div>,
  ScrollView: ({ children }: PropsWithChildren) => <div>{children}</div>,
  TextInput: ({
    testID,
    value,
    onChangeText,
  }: {
    testID: string;
    value: string;
    onChangeText: (v: string) => void;
  }) => (
    <textarea
      data-testid={testID}
      value={value}
      onChange={(e) => onChangeText((e.target as unknown as { value: string }).value)}
    />
  ),
}));
vi.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock('expo-application', () => ({ nativeApplicationVersion: '1.4.0', nativeBuildVersion: '40' }));
vi.mock('expo-updates', () => ({ isEmbeddedLaunch: true, updateId: null }));
vi.mock('expo-router', () => ({
  useLocalSearchParams: () => ({}),
  useNavigation: () => ({ isFocused: () => true }),
  useRouter: () => ({ back: mocks.back }),
}));
vi.mock('@tolgee/react', () => ({
  useTranslate: () => ({
    t: (key: string, params?: Record<string, string>) =>
      ((en as Record<string, string>)[key] ?? key).replace(/\{(\w+)\}/g, (_, name: string) => params?.[name] ?? ''),
  }),
}));
vi.mock('@/hooks/useAppTheme', () => ({
  fontFamily: { text: 'Geist' },
  spacing: { 1: 4, 2: 8, 3: 12, 4: 16, pageHorizontalMargin: 16 },
  useAppTheme: () => ({ tokens: {} }),
}));
vi.mock('@/components/presentation/foundation/sheet-header', () => ({
  SheetHeader: ({ title }: { title: string }) => <h1>{title}</h1>,
}));
vi.mock('@/components/presentation/foundation/surface-text', () => ({
  SurfaceText: ({ children, testID }: PropsWithChildren<{ testID?: string }>) => (
    <span data-testid={testID}>{children}</span>
  ),
}));
vi.mock('@/components/presentation/foundation/segmented-control', () => ({
  segmentedOptions: (values: string[], label: (v: string) => string) =>
    values.map((value) => ({ value, label: label(value) })),
  SegmentedControl: ({
    options,
    onChange,
  }: {
    options: { value: string; label: string }[];
    onChange: (v: string) => void;
  }) => (
    <div>
      {options.map((o) => (
        <button key={o.value} type="button" onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  ),
}));
vi.mock('@/components/presentation/foundation/action-button', () => ({
  ActionButton: ({
    label,
    onPress,
    disabled,
    testID,
  }: {
    label: string;
    onPress: () => void;
    disabled?: boolean;
    testID?: string;
  }) => (
    <button type="button" data-testid={testID} disabled={disabled} onClick={onPress}>
      {label}
    </button>
  ),
}));
vi.mock('@/components/presentation/foundation/toast', () => ({ useToast: () => ({ show: mocks.showToast }) }));
vi.mock('@/utils/open-url', () => ({ openUrl: mocks.openUrl }));
vi.mock('@/services/feedback-sender', () => ({
  get feedbackRelayUrl() {
    return mocks.relayUrl;
  },
  sendFeedbackToRelay: mocks.sendFeedbackToRelay,
}));

import { FeedbackSheet } from '@/app/feedback';

beforeEach(() => {
  resetScreenTrail();
  recordScreen('/');
  recordScreen('/routines');
  mocks.relayUrl = undefined;
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function typeAndSend(screen: ReturnType<typeof render>, message: string) {
  fireEvent.change(screen.getByTestId('feedback-message'), { target: { value: message } });
  fireEvent.click(screen.getByTestId('feedback-send'));
}

describe('FeedbackSheet', () => {
  it('shows what it sends along and waits for a message', () => {
    const screen = render(<FeedbackSheet />);
    expect(screen.getByText('Sent with: /routines · Forza 1.4.0 · Android 35')).toBeTruthy();
    fireEvent.click(screen.getByTestId('feedback-send'));
    expect(mocks.openUrl).not.toHaveBeenCalled();
  });

  it('opens the prefilled GitHub page when no relay is set up', () => {
    const screen = render(<FeedbackSheet />);
    expect(screen.getByText('Continue on GitHub')).toBeTruthy();
    fireEvent.click(screen.getByText('Idea'));
    typeAndSend(screen, 'Dark mode for the rest timer');

    const url = mocks.openUrl.mock.calls[0]![0] as string;
    expect(url).toContain('/issues/new?title=Idea%3A%20Dark%20mode%20for%20the%20rest%20timer');
    expect(decodeURIComponent(url)).toContain('**Screen:** `/routines`');
    expect(decodeURIComponent(url)).toContain('**Before that:** `/`');
    expect(mocks.back).toHaveBeenCalled();
  });

  it('sends through the relay and offers the new issue', async () => {
    mocks.relayUrl = 'https://relay.example';
    mocks.sendFeedbackToRelay.mockResolvedValue({ ok: true, issueUrl: 'https://github.com/o/r/issues/7' });
    const screen = render(<FeedbackSheet />);
    typeAndSend(screen, 'Save does nothing');

    await waitFor(() => expect(mocks.showToast).toHaveBeenCalled());
    expect(mocks.sendFeedbackToRelay).toHaveBeenCalledWith(
      'https://relay.example',
      expect.objectContaining({ title: 'Bug: Save does nothing', labels: ['feedback', 'bug'] }),
    );
    expect(mocks.back).toHaveBeenCalled();
    const toast = mocks.showToast.mock.calls[0]![0] as { message: string; action: { onPress: () => void } };
    expect(toast.message).toBe('Thanks! Your feedback was sent.');
    toast.action.onPress();
    expect(mocks.openUrl).toHaveBeenCalledWith('https://github.com/o/r/issues/7');
  });

  it('keeps the message and offers GitHub when the relay fails', async () => {
    mocks.relayUrl = 'https://relay.example';
    mocks.sendFeedbackToRelay.mockResolvedValue({ ok: false });
    const screen = render(<FeedbackSheet />);
    typeAndSend(screen, 'Save does nothing');

    fireEvent.click(await screen.findByTestId('feedback-open-github'));
    expect(mocks.back).toHaveBeenCalledTimes(1);
    expect(mocks.openUrl.mock.calls[0]![0]).toContain('title=Bug%3A%20Save%20does%20nothing');
    expect(mocks.showToast).not.toHaveBeenCalled();
  });
});
