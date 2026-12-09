import { ActionButton } from '@/components/presentation/foundation/action-button';
import { segmentedOptions, SegmentedControl } from '@/components/presentation/foundation/segmented-control';
import { SheetHeader } from '@/components/presentation/foundation/sheet-header';
import { SurfaceText } from '@/components/presentation/foundation/surface-text';
import { useToast } from '@/components/presentation/foundation/toast';
import { fontFamily, spacing, useAppTheme } from '@/hooks/useAppTheme';
import {
  buildFeedbackIssue,
  buildFeedbackIssueUrl,
  FEEDBACK_MESSAGE_MAX_LENGTH,
  FeedbackContext,
  FeedbackKind,
  feedbackKinds,
} from '@/models/feedback';
import { feedbackRelayUrl, sendFeedbackToRelay } from '@/services/feedback-sender';
import { currentScreenTrail } from '@/services/screen-trail';
import { FORZA_REPO_URL } from '@/utils/app-links';
import { openUrl } from '@/utils/open-url';
import { useTranslate } from '@tolgee/react';
import * as Application from 'expo-application';
import * as Updates from 'expo-updates';
import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useState } from 'react';
import { Platform, ScrollView, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

function readFeedbackContext(): FeedbackContext {
  return {
    ...currentScreenTrail(),
    appVersion: Application.nativeApplicationVersion ?? Application.nativeBuildVersion ?? 'Unknown',
    updateId: Updates.isEmbeddedLaunch || !Updates.updateId ? undefined : Updates.updateId.slice(0, 8),
    platformOs: Platform.OS,
    platformVersion: Platform.Version,
  };
}

function isFeedbackKind(value: string | undefined): value is FeedbackKind {
  return feedbackKinds.some((kind) => kind === value);
}

/**
 * Feedback from anywhere in the app: a short note that becomes a GitHub issue, with the screen the person was on
 * attached. Through the relay when one is set up (no GitHub account needed), otherwise GitHub's prefilled
 * new-issue page.
 */
export function FeedbackSheet() {
  const { t } = useTranslate();
  const { tokens } = useAppTheme();
  const router = useRouter();
  const navigation = useNavigation();
  const toast = useToast();
  const params = useLocalSearchParams<{ kind?: string }>();
  const [kind, setKind] = useState<FeedbackKind>(isFeedbackKind(params.kind) ? params.kind : 'bug');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  // Read once: the trail moves on to this sheet's own route while it is open.
  const [context] = useState(readFeedbackContext);

  const issue = () => buildFeedbackIssue({ kind, message, context });
  const openOnGitHub = () => {
    openUrl(buildFeedbackIssueUrl(FORZA_REPO_URL, issue()));
    router.back();
  };

  const send = async () => {
    if (!feedbackRelayUrl) {
      openOnGitHub();
      return;
    }
    setSending(true);
    setFailed(false);
    const result = await sendFeedbackToRelay(feedbackRelayUrl, issue());
    if (!navigation.isFocused()) {
      return;
    }
    setSending(false);
    if (!result.ok) {
      setFailed(true);
      return;
    }
    router.back();
    const { issueUrl } = result;
    toast.show({
      message: t('feedback.sent.message'),
      action: issueUrl ? { label: t('feedback.sent.view.button'), onPress: () => openUrl(issueUrl) } : undefined,
    });
  };

  const contextSummary = [
    context.screen,
    `Forza ${context.appVersion}`,
    `${Platform.OS === 'ios' ? 'iOS' : Platform.OS === 'android' ? 'Android' : Platform.OS} ${context.platformVersion}`,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <SafeAreaView
      testID="feedback-sheet"
      edges={['left', 'right', 'bottom']}
      style={{ flex: 1, backgroundColor: tokens.card }}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingHorizontal: spacing.pageHorizontalMargin,
          paddingBottom: spacing[4],
          gap: spacing[3],
        }}
      >
        <SheetHeader title={t('feedback.title')} subtitle={t('feedback.subtitle')} onClose={() => router.back()} />
        <SegmentedControl
          testID="feedback-kind"
          accessibilityLabel={t('feedback.kind.label')}
          options={segmentedOptions(feedbackKinds, (value) => t(`feedback.kind.${value}`))}
          value={kind}
          onChange={setKind}
        />
        <TextInput
          testID="feedback-message"
          value={message}
          onChangeText={setMessage}
          autoFocus
          multiline
          maxLength={FEEDBACK_MESSAGE_MAX_LENGTH}
          textAlignVertical="top"
          placeholder={t(`feedback.message.${kind}.placeholder`)}
          placeholderTextColor={tokens.placeholder}
          accessibilityLabel={t('feedback.message.label')}
          style={{
            minHeight: 140,
            borderRadius: 14,
            borderWidth: 1,
            borderColor: tokens.line,
            backgroundColor: tokens.bg,
            padding: spacing[3],
            fontFamily: fontFamily.text,
            fontSize: 16,
            color: tokens.ink,
          }}
        />
        <SurfaceText testID="feedback-context" font="text-sm" style={{ color: tokens.muted }}>
          {t('feedback.context.caption', { context: contextSummary })}
        </SurfaceText>
        <View style={{ gap: spacing[2] }}>
          <ActionButton
            testID="feedback-send"
            label={t(
              sending
                ? 'feedback.sending.button'
                : feedbackRelayUrl
                  ? 'feedback.send.button'
                  : 'feedback.continue_on_github.button',
            )}
            disabled={sending || !message.trim()}
            onPress={() => {
              void send();
            }}
          />
          {failed && (
            <>
              <SurfaceText accessibilityRole="alert" style={{ color: tokens.danger }}>
                {t('feedback.failed.message')}
              </SurfaceText>
              <ActionButton
                testID="feedback-open-github"
                variant="secondary"
                label={t('feedback.continue_on_github.button')}
                onPress={openOnGitHub}
              />
            </>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

export default FeedbackSheet;
