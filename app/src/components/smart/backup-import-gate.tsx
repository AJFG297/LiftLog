import ConfirmationDialog from '@/components/presentation/foundation/confirmation-dialog';
import LimitedHtml from '@/components/presentation/foundation/limited-html';
import { useActionEffect } from '@/hooks/useActionEffect';
import { useAppTheme } from '@/hooks/useAppTheme';
import { FeedBackupData } from '@/models/backup';
import { RemoteData } from '@/models/remote';
import {
  addFollower,
  clearFeedState,
  putFollowedUser,
  resetFeedAccount,
  setFollowRequests,
  setIdentity,
  upsertFeedItems,
} from '@/store/feed';
import { beginFeedImport, importDataFromBytes, receiveIncomingBackup } from '@/store/settings';
import { useTranslate } from '@tolgee/react';
import { useState } from 'react';
import { Alert } from 'react-native';
import { useDispatch } from 'react-redux';

/**
 * Handles backup files opened from outside the app (including direct LiftLog → Forza handoffs)
 * and hosts the post-restore feed-account confirmation dialog so restores work from any screen.
 */
export function BackupImportGate() {
  const { t } = useTranslate();
  const { colors } = useAppTheme();
  const dispatch = useDispatch();
  const [feedImportDialogOpen, setFeedImportDialogOpen] = useState(false);
  const [importedFeedState, setImportedFeedState] = useState<FeedBackupData>();

  useActionEffect(receiveIncomingBackup, ({ payload: { bytes } }) => {
    Alert.alert(t('backup.incoming.confirm.title'), t('backup.incoming.confirm.body'), [
      { text: t('generic.cancel.button'), style: 'cancel' },
      {
        text: t('backup.incoming.confirm.button'),
        onPress: () => {
          dispatch(importDataFromBytes({ bytes }));
        },
      },
    ]);
  });

  useActionEffect(beginFeedImport, (action) => {
    setImportedFeedState(action.payload);
    setFeedImportDialogOpen(true);
  });

  const importFeedData = () => {
    if (!importedFeedState) {
      setFeedImportDialogOpen(false);
      return;
    }
    dispatch(
      resetFeedAccount({
        fromUserAction: true,
        createNewIdentity: false,
      }),
    );
    dispatch(clearFeedState());
    dispatch(setIdentity(RemoteData.success(importedFeedState.identity)));
    dispatch(upsertFeedItems(importedFeedState.feedItems));
    dispatch(setFollowRequests(importedFeedState.followRequests));
    importedFeedState.followed.forEach((x) => dispatch(putFollowedUser(x)));
    importedFeedState.followers.forEach((x) => dispatch(addFollower(x)));
    setFeedImportDialogOpen(false);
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
      onOk={importFeedData}
      okText={t('generic.import.button')}
      onCancel={() => setFeedImportDialogOpen(false)}
      cancelText={t('feed.dont_import.button')}
      open={feedImportDialogOpen}
    />
  );
}
