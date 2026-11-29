import { decodeShareInput, toShareFile, type ShareDecodeFailure } from '@/models/routine-share';
import { parsePlanImport, type PlanImportFailure } from '@/services/plan-import';
import { convertSpreadsheetWithAi } from '@/store/ai-planner';
import { showSnackbar } from '@/store/app';
import {
  exportPlan,
  exportShareFile,
  importShareText,
  importPlanFromFile,
  importPlanFromPicker,
  importPlanFromUri,
  setPendingImport,
} from '@/store/program';
import { AddEffectFn } from '@/store/store';
import { File } from 'expo-file-system';

const PLAN_IMPORT_ERROR_KEYS: Record<PlanImportFailure, string> = {
  notAPlan: 'plan.import.error.message',
  needsNewerApp: 'plan.import.error.needs_newer_app.message',
  legacySpreadsheet: 'plan.import.error.legacy_spreadsheet.message',
  unreadableSpreadsheet: 'plan.import.error.unreadable_spreadsheet.message',
  spreadsheetTooLarge: 'plan.import.error.spreadsheet_too_large.message',
  noRoutineTable: 'plan.import.error.no_routine_table.message',
};

const SHARE_IMPORT_ERROR_KEYS: Record<ShareDecodeFailure, string> = {
  notAShare: 'plan.share.import.invalid.message',
  needsNewerApp: 'plan.share.import.needs_newer_app.message',
  tooLarge: 'plan.share.import.too_large.message',
};

export function applyProgramImportExportEffects(addEffect: AddEffectFn) {
  addEffect(exportPlan, async ({ payload: { programId } }, { getState, extra: { fileExportService } }) => {
    const blueprint = getState().program.savedPrograms[programId];
    if (!blueprint) {
      return;
    }
    const { fileName, bytes, mimeType } = toShareFile({ kind: 'program', program: blueprint });
    await fileExportService.exportBytes(fileName, bytes, mimeType);
  });

  addEffect(
    exportShareFile,
    async ({ payload: { payload } }, { dispatch, extra: { fileExportService, logger, tolgee } }) => {
      try {
        const { fileName, bytes, mimeType } = toShareFile(payload);
        await fileExportService.exportBytes(fileName, bytes, mimeType);
      } catch (error) {
        logger.error('Failed to export shared plan file', error);
        dispatch(showSnackbar({ text: tolgee.t('plan.share.file.failed.message') }));
      }
    },
  );

  addEffect(importShareText, ({ payload: { text } }, { dispatch, extra: { tolgee } }) => {
    const result = decodeShareInput(text);
    if (!result.ok) {
      dispatch(showSnackbar({ text: tolgee.t(SHARE_IMPORT_ERROR_KEYS[result.failure]) }));
      return;
    }
    const { payload } = result;
    dispatch(
      setPendingImport(
        payload.kind === 'routine'
          ? { kind: 'routine', sessionBlueprint: payload.routine }
          : { kind: 'program', programBlueprint: payload.program },
      ),
    );
  });

  addEffect(importPlanFromPicker, async (_, { dispatch, extra: { filePickerService } }) => {
    const picked = await filePickerService.pickFile();
    if (!picked) {
      return;
    }
    dispatch(importPlanFromFile({ name: picked.name, bytes: picked.bytes }));
  });

  addEffect(importPlanFromUri, async ({ payload: { uri } }, { dispatch, extra: { tolgee, logger } }) => {
    let bytes: Uint8Array;
    try {
      bytes = await new File(uri).bytes();
    } catch (e) {
      logger.error(`Failed to read plan file at ${uri}:`, e);
      dispatch(showSnackbar({ text: tolgee.t('plan.import.error.message') }));
      return;
    }
    dispatch(importPlanFromFile({ bytes }));
  });

  addEffect(importPlanFromFile, async ({ payload }, { dispatch, extra: { tolgee, logger } }) => {
    const result = parsePlanImport(payload);
    if (!result.ok) {
      logger.error('Failed to import plan file', { failure: result.failure, error: result.error });
      const text = tolgee.t(PLAN_IMPORT_ERROR_KEYS[result.failure]);
      if (result.failure === 'noRoutineTable') {
        dispatch(
          showSnackbar({
            text,
            action: tolgee.t('plan.import.convert_with_ai.button'),
            dispatchAction: convertSpreadsheetWithAi({
              fileName: payload.name || result.planName,
              sheets: result.sheets,
            }),
          }),
        );
        return;
      }
      dispatch(showSnackbar({ text }));
      return;
    }
    dispatch(setPendingImport({ kind: 'program', programBlueprint: result.blueprint }));
  });
}
