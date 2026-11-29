import { ActionButton } from '@/components/presentation/foundation/action-button';
import { Card } from '@/components/presentation/foundation/card';
import { QrCode } from '@/components/presentation/foundation/qr-code';
import { SheetHeader } from '@/components/presentation/foundation/sheet-header';
import { SurfaceText } from '@/components/presentation/foundation/surface-text';
import { useToast } from '@/components/presentation/foundation/toast';
import { routineSummaryCounts } from '@/components/presentation/workout-editor/routine-summary';
import { programSummary } from '@/components/smart/program-list-item';
import { clearRoutineShareTarget, getRoutineShareTarget } from '@/components/smart/routine-share-target';
import { useServices } from '@/components/smart/services-provider';
import { spacing, useAppTheme } from '@/hooks/useAppTheme';
import { useOnDismiss } from '@/hooks/useOnDismiss';
import { decodeShareInput, encodeShareLink, toShareFile, type SharePayload } from '@/models/routine-share';
import { useTranslate } from '@tolgee/react';
import * as Clipboard from 'expo-clipboard';
import { Redirect, useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

export function ShareRoutineRoute() {
  const params = useLocalSearchParams<{ id?: string }>();
  const [target] = useState(() => ({ id: params.id, payload: getRoutineShareTarget(params.id) }));
  useOnDismiss(() => clearRoutineShareTarget(target.id));
  return target.payload ? <ShareRoutineSheet payload={target.payload} /> : <Redirect href="/(tabs)" />;
}

export default ShareRoutineRoute;

function ShareRoutineSheet({ payload }: { payload: SharePayload }) {
  const { t } = useTranslate();
  const { tokens } = useAppTheme();
  const { fileExportService, logger } = useServices();
  const router = useRouter();
  const navigation = useNavigation();
  const toast = useToast();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [{ url, qrSupported, linkSupported }] = useState(() => {
    const encoded = encodeShareLink(payload);
    return { ...encoded, linkSupported: encoded.qrSupported || decodeShareInput(encoded.token).ok };
  });

  const title = t(payload.kind === 'routine' ? 'plan.share.routine.title' : 'plan.share.program.title');
  const subtitle =
    payload.kind === 'routine'
      ? `${payload.routine.name} · ${routineSummaryCounts(t, payload.routine)}`
      : `${payload.program.name} · ${programSummary(t, payload.program)}`;

  const copyLink = async () => {
    setErrorMessage(null);
    let copied = false;
    try {
      copied = await Clipboard.setStringAsync(url);
    } catch {
      // Clipboard permissions and availability vary by platform.
    }
    if (!navigation.isFocused()) {
      return;
    }
    if (!copied) {
      setErrorMessage(t('plan.share.link.copy_failed.message'));
      return;
    }
    router.back();
    toast.show({ message: t('plan.share.link.copied.message') });
  };

  const sendFile = async () => {
    setErrorMessage(null);
    try {
      const { fileName, bytes, mimeType } = toShareFile(payload);
      await fileExportService.exportBytes(fileName, bytes, mimeType);
    } catch (error) {
      logger.error('Failed to export shared plan file', error);
      setErrorMessage(t('plan.share.file.failed.message'));
    }
  };

  return (
    <SafeAreaView
      testID="share-sheet"
      edges={['left', 'right', 'bottom']}
      style={{ flex: 1, backgroundColor: tokens.card }}
    >
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: spacing.pageHorizontalMargin, paddingBottom: spacing[4] }}
      >
        <SheetHeader title={title} subtitle={subtitle} onClose={() => router.back()} />
        <Card style={{ alignItems: 'center', gap: spacing[3] }}>
          {qrSupported && <QrCode value={url} accessibilityLabel={t('plan.share.qr.label')} testID="share-qr" />}
          <SurfaceText font="text-sm" style={{ color: tokens.muted, textAlign: 'center' }}>
            {t(
              qrSupported
                ? 'plan.share.qr.caption'
                : linkSupported
                  ? 'plan.share.qr.too_large.caption'
                  : 'plan.share.link.too_large.caption',
            )}
          </SurfaceText>
        </Card>
        <View style={{ gap: spacing[2], marginTop: spacing[4] }}>
          <ActionButton
            label={t('plan.share.file.send.button')}
            onPress={() => {
              void sendFile();
            }}
            testID="share-send-file"
          />
          {linkSupported && (
            <ActionButton
              variant="secondary"
              label={t('plan.share.link.copy.button')}
              onPress={() => {
                void copyLink();
              }}
              testID="share-copy-link"
            />
          )}
          {errorMessage && (
            <SurfaceText accessibilityRole="alert" style={{ color: tokens.danger }}>
              {errorMessage}
            </SurfaceText>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
