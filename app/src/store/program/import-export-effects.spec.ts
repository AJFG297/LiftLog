import { convertSpreadsheetWithAi } from '@/store/ai-planner';
import { showSnackbar } from '@/store/app';
import { exportPlan, importPlanFromFile, importPlanFromUri, importShareText, setPendingImport } from '@/store/program';
import { applyProgramImportExportEffects } from '@/store/program/import-export-effects';
import { receiveIncomingBackup } from '@/store/settings';
import { createAddEffectTestBed } from '@/utils/__test__/add-effect-testbed';
import { describe, expect, it, vi } from 'vitest';
import { ProgramBlueprint, SessionBlueprint, WeightedExerciseBlueprint } from '@/models/blueprint-models';
import { encodeShareLink, MAX_SHARE_TOKEN_CHARS, toShareFile } from '@/models/routine-share';
import { parseProgramBlueprintFile } from '@/models/plan-file';
import type { FileExportService } from '@/services/file-export-service';
import { LocalDate } from '@js-joda/core';
import { deflateSync } from 'fflate';
import { gzipSync } from 'node:zlib';

const mockReadUriBytes = vi.hoisted(() => vi.fn<(uri: string) => Promise<Uint8Array>>());

vi.mock('expo-file-system', () => ({
  File: class {
    constructor(private readonly uri: string) {}
    bytes() {
      return mockReadUriBytes(this.uri);
    }
  },
}));

function makeTestBed() {
  const testBed = createAddEffectTestBed({ services: { tolgee: { t: (key: string) => key } } });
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

    await testBed.dispatchHandled(importPlanFromFile({ name: 'notes.forzaplan', bytes: csv('hello') }));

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

  it('exports a saved plan with its routine IDs through the system export service', async () => {
    const program = new ProgramBlueprint(routine.name, [routine.with({ id: 'saved-routine' })], LocalDate.now());
    const exportBytes = vi.fn<FileExportService['exportBytes']>().mockResolvedValue(undefined);
    const testBed = createAddEffectTestBed({
      initialState: { program: { savedPrograms: { 'saved-program': program } } },
      services: { fileExportService: { exportBytes } },
    });
    applyProgramImportExportEffects(testBed.addEffect);

    await testBed.dispatchHandled(exportPlan({ programId: 'saved-program' }));

    expect(exportBytes).toHaveBeenCalledOnce();
    const [name, bytes, mimeType] = exportBytes.mock.calls[0]!;
    expect(name).toBe('Upper_Power.forzaplan');
    expect(mimeType).toBe('application/json');
    const parsed = parseProgramBlueprintFile(bytes);
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.blueprint.toJSON()).toEqual(program.toJSON());
  });
});

describe('incoming file URIs', () => {
  it('reports a file-open error when the handed-off URI cannot be read', async () => {
    mockReadUriBytes.mockRejectedValueOnce(new Error('Permission denied'));
    const testBed = makeTestBed();

    await testBed.dispatchHandled(importPlanFromUri({ uri: 'content://provider/backup.sqlite.gz' }));

    expect(testBed.getDispatchedAction(showSnackbar).payload.text).toBe('file.open.error.message');
    testBed.expectNotDispatched(receiveIncomingBackup);
    testBed.expectNotDispatched(importPlanFromFile);
  });

  it('routes gzipped backup files to receiveIncomingBackup instead of plan import', async () => {
    const backupBytes = new Uint8Array(gzipSync(Buffer.from('SQLite format 3\0')));
    mockReadUriBytes.mockResolvedValueOnce(backupBytes);
    const testBed = makeTestBed();

    await testBed.dispatchHandled(
      importPlanFromUri({ uri: 'content://com.ajfg297.liftlog.provider/backup.sqlite.gz' }),
    );

    expect(testBed.getDispatchedAction(receiveIncomingBackup).payload).toEqual({ bytes: backupBytes });
    testBed.expectNotDispatched(importPlanFromFile);
  });

  it('continues routing JSON plan files to importPlanFromFile', async () => {
    const planBytes = csv('{"name":"PPL","sessions":[]}');
    mockReadUriBytes.mockResolvedValueOnce(planBytes);
    const testBed = makeTestBed();

    await testBed.dispatchHandled(importPlanFromUri({ uri: 'content://provider/plan.forzaplan' }));

    expect(testBed.getDispatchedAction(importPlanFromFile).payload).toEqual({ bytes: planBytes });
    testBed.expectNotDispatched(receiveIncomingBackup);
  });
});
