import ConfirmationDialog from '@/components/presentation/foundation/confirmation-dialog';
import LimitedHtml from '@/components/presentation/foundation/limited-html';
import { useActionEffect } from '@/hooks/useActionEffect';
import { useAppTheme } from '@/hooks/useAppTheme';
import { useAppSelector, useAppStore } from '@/store';
import { confirmFeedImport } from '@/store/feed';
import {
  dismissBackupImportPrompt,
  importDataFromBytes,
  promptIncomingBackup,
  receiveIncomingBackup,
  selectBackupImportFlow,
} from '@/store/settings';
import { useTranslate } from '@tolgee/react';
import { Alert } from 'react-native';

/**
 * Handles backup files opened from outside the app (including direct LiftLog → Forza handoffs)
 * and hosts the post-restore feed-account confirmation dialog so restores work from any screen.
 */
export function BackupImportGate() {
  const { t } = useTranslate();
  const { colors } = useAppTheme();
  const { dispatch, getState } = useAppStore();
  const flow = useAppSelector(selectBackupImportFlow);

  useActionEffect(receiveIncomingBackup, ({ payload: { bytes } }) => {
    if (selectBackupImportFlow(getState()).kind !== 'idle') return;
    dispatch(promptIncomingBackup());
    const prompt = selectBackupImportFlow(getState());
    const answer = (confirmed: boolean) => {
      if (selectBackupImportFlow(getState()) !== prompt) return;
      if (confirmed) dispatch(importDataFromBytes({ bytes }));
      else dispatch(dismissBackupImportPrompt());
    };
    Alert.alert(t('backup.incoming.confirm.title'), t('backup.incoming.confirm.body'), [
      { text: t('generic.cancel.button'), style: 'cancel', onPress: () => answer(false) },
      { text: t('backup.incoming.confirm.button'), onPress: () => answer(true) },
    ]);
  });

  const answerFeed = (confirmed: boolean) => {
    const current = selectBackupImportFlow(getState());
    if (current.kind !== 'confirmFeed') return;
    if (confirmed) dispatch(confirmFeedImport(current.backup));
    else dispatch(dismissBackupImportPrompt());
  };

  return (
    <ConfirmationDialog
      headline={t('feed.import_data.confirm.title')}
      textContent={
        <LimitedHtml
          value={t('feed.import_data.confirm.body')}
          emStyles={{ color: colors.error, fontWeight: 'bold' }}
        />
      }
      onOk={() => answerFeed(true)}
      okText={t('generic.import.button')}
      onCancel={() => answerFeed(false)}
      cancelText={t('feed.dont_import.button')}
      open={flow.kind === 'confirmFeed'}
    />
  );
}
