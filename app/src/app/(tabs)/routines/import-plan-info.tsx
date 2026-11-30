import { SettingsPage } from '@/components/layout/settings-page';
import * as Clipboard from 'expo-clipboard';
import PasteIcon from '@expo/material-symbols/content_paste.xml';
import { showSnackbar } from '@/store/app';
import { importPlanFromPicker, importShareText } from '@/store/program';
import { useTranslate } from '@tolgee/react';
import { useDispatch } from 'react-redux';
import { PageActions } from '@/components/presentation/foundation/page-actions';
import FileOpenIcon from '@expo/material-symbols/file_open.xml';

export default function ImportPlanInfoPage() {
  const { t } = useTranslate();
  const dispatch = useDispatch();

  const pasteShareLink = async () => {
    let text: string;
    try {
      text = await Clipboard.getStringAsync();
    } catch {
      dispatch(showSnackbar({ text: t('plan.share.import.clipboard_failed.message') }));
      return;
    }
    if (!text.trim()) {
      dispatch(showSnackbar({ text: t('plan.share.import.clipboard_empty.message') }));
      return;
    }
    dispatch(importShareText({ text }));
  };

  return (
    <SettingsPage
      title={t('plan.import.title')}
      caption={t('plan.import.explanation')}
      docs="PlanFileFormat.md"
      actions={
        <PageActions
          primaryKind="commit"
          secondary={[
            {
              label: t('plan.share.import.paste.button'),
              onPress: () => {
                void pasteShareLink();
              },
              icon: PasteIcon,
              systemImage: 'doc.on.clipboard',
            },
          ]}
          primary={{
            label: t('plan.import.choose_file.button'),
            onPress: () => dispatch(importPlanFromPicker()),
            icon: FileOpenIcon,
            systemImage: 'folder',
          }}
        />
      }
    />
  );
}
