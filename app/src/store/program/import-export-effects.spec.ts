import { convertSpreadsheetWithAi } from '@/store/ai-planner';
import { showSnackbar } from '@/store/app';
import { exportShareFile, importPlanFromFile, importShareText, setPendingImport } from '@/store/program';
import { applyProgramImportExportEffects } from '@/store/program/import-export-effects';
import { createAddEffectTestBed } from '@/utils/__test__/add-effect-testbed';
import { describe, expect, it, vi } from 'vitest';
import { ProgramBlueprint, SessionBlueprint, WeightedExerciseBlueprint } from '@/models/blueprint-models';
import { encodeShareLink, MAX_SHARE_TOKEN_CHARS, toShareFile } from '@/models/routine-share';
import { parseProgramBlueprintFile } from '@/models/plan-file';
import type { FileExportService } from '@/services/file-export-service';
import { LocalDate } from '@js-joda/core';
import { deflateSync } from 'fflate';

function makeTestBed(fileExportService?: FileExportService) {
  const testBed = createAddEffectTestBed({ services: { tolgee: { t: (key: string) => key }, fileExportService } });
  applyProgramImportExportEffects(testBed.addEffect);
  return testBed;
}

const csv = (text: string) => new TextEncoder().encode(text);

describe('importing a spreadsheet with no routine table', () => {
  it('offers to convert its sheets with AI', async () => {
    const testBed = makeTestBed();

    await testBed.dispatchHandled(
      importPlanFromFile({ name: 'Program.csv', bytes: csv('Week 1\nSquat 5x5 @ 75%\nBench 3x8\n') }),
    );

    expect(testBed.getDispatchedAction(showSnackbar).payload).toEqual({
      text: 'plan.import.error.no_routine_table.message',
      action: 'plan.import.convert_with_ai.button',
      dispatchAction: convertSpreadsheetWithAi({
        fileName: 'Program.csv',
        sheets: [{ name: '', rows: [['Week 1'], ['Squat 5x5 @ 75%'], ['Bench 3x8']] }],
      }),
    });
    testBed.expectNotDispatched(setPendingImport);
  });

  it('offers nothing for a file that is not a plan at all', async () => {
    const testBed = makeTestBed();

    await testBed.dispatchHandled(importPlanFromFile({ name: 'notes.liftlogplan', bytes: csv('hello') }));

    expect(testBed.getDispatchedAction(showSnackbar).payload).toEqual({ text: 'plan.import.error.message' });
  });
});

describe('sharing from the import and export effects', () => {
  const routine = new SessionBlueprint('Upper / Power', [WeightedExerciseBlueprint.of({ name: 'Bench Press' })], '');

  it('queues a routine from pasted chat text and a program from its file', async () => {
    const { url } = encodeShareLink({ kind: 'routine', routine });
    const testBed = makeTestBed();
    await testBed.dispatchHandled(importShareText({ text: `Try this: ${url}` }));
    expect(testBed.getDispatchedAction(setPendingImport).payload).toMatchObject({
      kind: 'routine',
      sessionBlueprint: { name: routine.name },
    });

    const { fileName, bytes } = toShareFile({ kind: 'routine', routine });
    const fileImport = makeTestBed();
    await fileImport.dispatchHandled(importPlanFromFile({ name: fileName, bytes }));
    expect(fileImport.getDispatchedAction(setPendingImport).payload).toMatchObject({
      kind: 'program',
      programBlueprint: { name: routine.name, sessions: [{ name: routine.name }] },
    });
  });

  it('queues a shared program', async () => {
    const program = new ProgramBlueprint('Upper Lower', [routine], LocalDate.now());
    const testBed = makeTestBed();
    await testBed.dispatchHandled(importShareText({ text: encodeShareLink({ kind: 'program', program }).token }));
    expect(testBed.getDispatchedAction(setPendingImport).payload).toMatchObject({
      kind: 'program',
      programBlueprint: { name: program.name, sessions: [{ name: routine.name }] },
    });
  });

  it.each([
    ['hi there!', 'invalid'],
    [Buffer.from(deflateSync(csv('{"v":2}'))).toString('base64url'), 'needs_newer_app'],
    ['x'.repeat(MAX_SHARE_TOKEN_CHARS + 1), 'too_large'],
  ])('rejects a bad link with a localized error (%#)', async (text, key) => {
    const testBed = makeTestBed();
    await testBed.dispatchHandled(importShareText({ text }));
    expect(testBed.getDispatchedAction(showSnackbar).payload.text).toBe(`plan.share.import.${key}.message`);
    testBed.expectNotDispatched(setPendingImport);
  });

  it('exports a share file using the system export service', async () => {
    const exportBytes = vi.fn<FileExportService['exportBytes']>().mockResolvedValue(undefined);
    const testBed = makeTestBed({ exportBytes });
    await testBed.dispatchHandled(exportShareFile({ payload: { kind: 'routine', routine } }));
    expect(exportBytes).toHaveBeenCalledOnce();
    const [name, bytes, mimeType] = exportBytes.mock.calls[0]!;
    expect(name).toBe('Upper_Power.liftlogplan');
    expect(mimeType).toBe('application/json');
    expect(parseProgramBlueprintFile(bytes)).toMatchObject({ ok: true, blueprint: { name: routine.name } });
  });

  it('shows a localized error if the file cannot be sent', async () => {
    const exportBytes = vi.fn<FileExportService['exportBytes']>().mockRejectedValue(new Error('disk error'));
    const testBed = makeTestBed({ exportBytes });
    await testBed.dispatchHandled(exportShareFile({ payload: { kind: 'routine', routine } }));
    expect(testBed.getDispatchedAction(showSnackbar).payload.text).toBe('plan.share.file.failed.message');
  });
});
