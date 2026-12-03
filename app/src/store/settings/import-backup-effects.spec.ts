import programReducer, { setActivePlan, setIsHydrated as setProgramHydrated, setSavedPlans } from '@/store/program';
import { applyHistoryImport } from '@/store/history-import-actions';
import {
  beginFeedImport,
  importData,
  importDataFromBytes,
  setLastSeenWhatsNewId,
  setPinnedLifts,
  setPreferredLanguage,
  setThemeMode,
  setWelcomeWizardCompleted,
} from '@/store/settings';
import { setStatsIsDirty } from '@/store/stats';
import { latestWhatsNewId } from '@/models/whats-new';
import { addImportBackupEffects } from '@/store/settings/import-backup-effects';
import { createAddEffectTestBed } from '@/utils/__test__/add-effect-testbed';
import { describe, expect, it, vi } from 'vitest';
import { readFile } from 'node:fs/promises';
import { resolve } from 'path';
import { gzipSync } from 'node:zlib';
import type { BackupData } from '@/models/backup';
import type { ImportRequest, ImportOutcome } from '@/services/history-import';
import { ProgramBlueprint } from '@/models/blueprint-models';
import { Session } from '@/models/session-models';
import { setIsHydrated } from '@/store/stored-sessions';
import { applyStoredSessionsEffects } from '@/store/stored-sessions/effects';
import { createEffectStore } from '@/utils/__test__/effect-store';
import { openDatabaseAsync } from 'expo-sqlite';
import { drizzle } from 'drizzle-orm/expo-sqlite';
import { DatabaseMigrationService } from '@/services/database-migration-service';
import { WorkoutRepository } from '@/services/workout-repository';
import { exercisesSchema, programsSchema } from '@/db/schema';
import { upsert } from '@/db/helpers';
import { makeSession, makeWeightedBlueprint } from '@/models/session-models/__test__/helpers';
import { showSnackbar } from '@/store/app';
import { getBackupBytes } from '@/store/settings/util';
import { loadHistoryFixture } from '@/utils/__test__/history-fixture';
import { LocalDate, OffsetDateTime, ZoneOffset } from '@js-joda/core';
import { SessionBlueprint, WeightedExerciseBlueprint } from '@/models/blueprint-models';
import { makeRecordedExercise } from '@/models/session-models/__test__/helpers';
import { stubDescriptor } from '@/models/exercise-resolver';
import { toExerciseDescriptorJSON } from '@/models/exercise-models';
import { dataMigrationsSchema } from '@/db/schema';
import { DatabaseImportService } from '@/services/database-import-service';
import { mergeExerciseNamesDataMigration } from '@/services/data-migrations/merge-exercise-names';
import { dedupeBuiltInExercisesDataMigration } from '@/services/data-migrations/dedupe-builtin-exercises';
import { restoreMuscleRolesDataMigration } from '@/services/data-migrations/restore-muscle-roles';
import { importBackendsDataMigration } from '@/services/data-migrations/import-backends';
import { seedBackendAssignmentsDataMigration } from '@/services/data-migrations/seed-backend-assignments';
import { linkExerciseIdsDataMigration } from '@/services/data-migrations/link-exercise-ids';
import { rekeyProgressionDataMigration } from '@/services/data-migrations/rekey-progression';
import { initializeStoredSessionsStateSlice } from '@/store/stored-sessions';
import { setIsHydrated as setSettingsIsHydrated } from '@/store/settings';
import { BACKUP_PREFERENCE_TABLE } from '@/store/settings/backup-preferences';
import { applySettingsEffects } from '@/store/settings/effects';
import { PreferenceService } from '@/services/preference-service';
import { KeyValueStore } from '@/services/key-value-store';
import { getTolgee } from '@/services/tolgee';

vi.mock('react-native', () => ({ Platform: { OS: 'ios' }, I18nManager: { forceRTL: vi.fn() } }));

vi.stubEnv('TZ', 'UTC');

const silentLogger = {
  info: vi.fn(),
  warn: vi.fn(),
  debug: vi.fn(),
  error: vi.fn(),
  time: async (_: string, action: () => unknown) => action(),
};

/** Reads a backup file through the actual SQL restore effect. */
async function restore(bytes: Uint8Array, outcome: ImportOutcome = { kind: 'complete', count: 0 }) {
  let data: BackupData | undefined;
  const apply = vi.fn(async (request: ImportRequest) => {
    data = request.data;
    return outcome;
  });
  const testBed = createAddEffectTestBed({
    services: {
      filePickerService: { pickFile: vi.fn().mockResolvedValue({ bytes }) },
      logger: silentLogger,
      tolgee: { t: (s: string) => s },
      historyImport: { apply },
    },
  });
  addImportBackupEffects(testBed.addEffect);
  await testBed.dispatchHandled(importData());
  expect(apply).toHaveBeenCalledOnce();
  return { ...data!, testBed };
}

describe('import-backup-effects', () => {
  it('restores the workouts, programs, exercises and feed of a backup', async () => {
    // Made by this app's own export (`getBackupBytes`): the 420-session history written through the
    // repository, beside 13 programs, 962 exercises and a feed identity.
    const bytes = await readFile(resolve(__dirname, '../../utils/__test__/backup.liftlogbackup.sqlite.gz'));

    const restored = await restore(bytes);

    expect(restored.workouts).toHaveLength(420);
    expect(Object.values(restored.programs)).toHaveLength(13);
    // Read as the backup holds them, plural pairs included: the device merges those once they are written.
    expect(Object.values(restored.exercises ?? {})).toHaveLength(962);
    expect(restored.feed).toBeDefined();
    expect(restored.testBed.dispatchedActions.filter(showSnackbar.match).at(-1)?.payload.text).toBe(
      'Restore complete!',
    );
    // Workout ids are health-export record ids and the CSV-import dedupe key, so a restore must keep them.
    const expected = loadHistoryFixture();
    expect(restored.workouts.map((x) => x.id).toSorted()).toEqual(expected.map((x) => x.id).toSorted());
    const byId = new Map(restored.workouts.map((x) => [x.id, x]));
    for (const session of expected) {
      expect(byId.get(session.id)!.toJSON()).toEqual(session.toJSON());
    }
  });

  it('rejects a pre-relational backup instead of restoring it without workouts', async () => {
    const legacyDb = await openDatabaseAsync(':memory:');
    await legacyDb.execAsync(`
      CREATE TABLE session (id text PRIMARY KEY, active integer, payload text);
      CREATE TABLE program (id text PRIMARY KEY, active integer, payload text);
      INSERT INTO program (id, active, payload) VALUES ('program', 1, '{}');
    `);
    const bytes = gzipSync(await legacyDb.serializeAsync());
    await legacyDb.closeAsync();
    const testBed = createAddEffectTestBed({
      services: {
        filePickerService: { pickFile: vi.fn().mockResolvedValue({ bytes }) },
        logger: silentLogger,
        tolgee: { t: (s: string) => s },
        historyImport: { apply: vi.fn().mockResolvedValue({ kind: 'complete', count: 0 }) },
      },
    });
    addImportBackupEffects(testBed.addEffect);

    await testBed.dispatchHandled(importData());

    expect(testBed.mockServices.historyImport.apply).not.toHaveBeenCalled();
    expect(testBed.dispatchedActions.filter(showSnackbar.match).at(-1)?.payload.text).toBe(
      "This backup is from an older version of Forza and can't be restored.",
    );
  });

  it.each([
    [
      'unrelated SQLite',
      async () => {
        const db = await openDatabaseAsync(':memory:');
        try {
          await db.execAsync('CREATE TABLE foo (id INTEGER PRIMARY KEY)');
          return await db.serializeAsync();
        } finally {
          await db.closeAsync();
        }
      },
    ],
    ['gzipped JSON', () => gzipSync('{}')],
    ['invalid gzip', () => new Uint8Array([0x1f, 0x8b, 0x08])],
    [
      'gzip with a damaged checksum',
      async () => {
        const bytes = await readFile(resolve(__dirname, '../../utils/__test__/backup.liftlogbackup.sqlite.gz'));
        const trailer = new DataView(bytes.buffer, bytes.byteOffset + bytes.length - 8, 8);
        trailer.setUint32(0, trailer.getUint32(0, true) ^ 1, true);
        return bytes;
      },
    ],
  ])('rejects %s before migration or onboarding', async (_, getBytes) => {
    const bytes = await getBytes();
    const migrate = vi.spyOn(DatabaseMigrationService.prototype, 'migrate');
    try {
      const apply = vi.fn();
      const testBed = createAddEffectTestBed({
        initialState: { settings: { welcomeWizardCompleted: false } },
        services: { logger: silentLogger, tolgee: { t: (key: string) => key }, historyImport: { apply } },
      });
      addImportBackupEffects(testBed.addEffect);

      await testBed.dispatchHandled(importDataFromBytes({ bytes }));

      expect(migrate).not.toHaveBeenCalled();
      expect(apply).not.toHaveBeenCalled();
      testBed.expectNotDispatched(setWelcomeWizardCompleted);
      expect(testBed.dispatchedActions.filter(showSnackbar.match).at(-1)?.payload.text).toBe(
        'backup.restore.error.format',
      );
    } finally {
      migrate.mockRestore();
    }
  });

  it('reports partial failure and gates feed confirmation on local completion', async () => {
    const bytes = await readFile(resolve(__dirname, '../../utils/__test__/backup.liftlogbackup.sqlite.gz'));
    const failed = await restore(bytes, {
      kind: 'failed',
      stage: 'repair',
      error: new Error('marker'),
      durableStages: ['workouts'],
      possibleWrites: ['repair'],
      committedRounds: [],
      pending: 'repair-and-cache',
    });
    failed.testBed.expectNotDispatched(beginFeedImport);
    expect(failed.testBed.dispatchedActions.filter(showSnackbar.match).at(-1)?.payload.text).toBe(
      'Restore incomplete. Some data may have been saved. Retry the restore to finish.',
    );
    const complete = await restore(bytes);
    expect(complete.testBed.getDispatchedAction(beginFeedImport).payload).toEqual(complete.feed);
  });
});

describe('export then restore', () => {
  it.each([
    ['current backup', 'dark', 'fr', ['backup-lift']],
    ['older backup', 'light', 'en', ['local-lift']],
    ['backup with a malformed preferences table', 'light', 'en', ['local-lift']],
    ['failed history restore', 'light', 'en', ['local-lift']],
  ] as const)('handles portable preferences on restore from a %s', async (scenario, theme, language, pins) => {
    const source = await openDatabaseAsync(':memory:', { useNewConnection: true });
    const destination = await openDatabaseAsync(':memory:', { useNewConnection: true });
    try {
      const logger = { ...silentLogger, error: vi.fn(), warn: vi.fn() };
      const sourceDb = drizzle(source);
      const db = drizzle(destination);
      for (const database of [sourceDb, db]) {
        await new DatabaseMigrationService(database, logger as never, { importOldData: async () => {} }).migrate();
      }

      const keyValueStore = new KeyValueStore();
      const preferenceService = new PreferenceService(keyValueStore);
      await preferenceService.setPreference('themeMode', 'dark');
      await preferenceService.setPreference('pinnedLifts', ['backup-lift']);
      await preferenceService.setPreferredLanguage('fr');
      if (scenario === 'backup with a malformed preferences table') {
        await source.execAsync(`CREATE TABLE ${BACKUP_PREFERENCE_TABLE} (key TEXT PRIMARY KEY NOT NULL)`);
      }
      const bytes = await getBackupBytes({
        expoDb: source,
        includeFeed: false,
        preferenceService:
          scenario === 'current backup' || scenario === 'failed history restore' ? preferenceService : undefined,
      });

      const workoutRepository = new WorkoutRepository(db);
      if (scenario === 'failed history restore') {
        vi.spyOn(workoutRepository, 'prepareImport').mockImplementationOnce(() => {
          throw new Error('test history import failure');
        });
      }
      const tolgee = getTolgee(preferenceService);
      const harness = createEffectStore({
        db,
        workoutRepository,
        keyValueStore,
        preferenceService,
        logger: logger as never,
        tolgee,
      });
      applySettingsEffects(harness.addEffect);
      harness.store.dispatch(setIsHydrated(true));
      harness.store.dispatch(setProgramHydrated(true));
      harness.store.dispatch(setSettingsIsHydrated(true));
      harness.store.dispatch(setThemeMode('light'));
      harness.store.dispatch(setPinnedLifts(['local-lift']));
      harness.store.dispatch(setPreferredLanguage('en'));
      harness.store.dispatch(setWelcomeWizardCompleted(true));
      await harness.settle();

      harness.store.dispatch(importDataFromBytes({ bytes }));
      await harness.settle();

      expect(harness.getState().settings).toMatchObject({
        themeMode: theme,
        preferredLanguage: language,
        pinnedLifts: pins,
      });
      expect(await preferenceService.getPreference('themeMode')).toBe(theme);
      expect(await preferenceService.getPreference('pinnedLifts')).toEqual(pins);
      expect(preferenceService.getPreferredLanguage()).toBe(language);
      expect(await destination.getAllAsync(`PRAGMA table_info("${BACKUP_PREFERENCE_TABLE}")`)).toEqual([]);
      expect(logger.warn).not.toHaveBeenCalled();
      if (scenario === 'failed history restore') {
        expect(logger.error).toHaveBeenCalledExactlyOnceWith(
          'Local restore failed',
          expect.objectContaining({ kind: 'failed' }),
        );
      } else {
        expect(logger.error).not.toHaveBeenCalled();
      }
    } finally {
      await source.closeAsync();
      await destination.closeAsync();
    }
  });

  it('round-trips workouts, programs and exercises through a backup file', async () => {
    const expoDb = await openDatabaseAsync(':memory:');
    const db = drizzle(expoDb);
    await new DatabaseMigrationService(db, silentLogger as never, { importOldData: async () => {} }).migrate();
    const history = loadHistoryFixture().slice(0, 50);
    const inProgress = makeSession([makeWeightedBlueprint({ name: 'Bench' })]);
    const repository = new WorkoutRepository(db);
    await repository.putMany(history);
    await repository.setActive(inProgress);
    const program = ProgramBlueprint.fromJSON({
      version: 3,
      name: 'Program',
      sessions: [inProgress.blueprint.toJSON()],
      lastEdited: '2026-04-10' as never,
    });
    await db.insert(programsSchema).values({ id: 'program', active: true, payload: program.toJSON() });
    // Stored before primary and secondary muscles were split, so the restore migrates it.
    const exercise = {
      name: 'Custom exercise',
      force: null,
      level: '',
      mechanic: null,
      equipment: null,
      muscles: ['chest'],
      instructions: '',
      category: '',
    };
    await upsert(db, exercisesSchema, [{ id: 'custom', payload: exercise }]);

    const restored = await restore(await getBackupBytes({ expoDb, includeFeed: false }));

    const expected = [...history, inProgress];
    expect(restored.workouts.map((x) => x.toJSON())).toEqual(expect.arrayContaining(expected.map((x) => x.toJSON())));
    expect(restored.workouts).toHaveLength(expected.length);
    expect(restored.programs.program?.toJSON()).toEqual(program.toJSON());
    expect(restored.activeProgramId).toBe('program');
    expect(restored.exercises?.custom).toEqual({
      name: 'Custom exercise',
      force: null,
      level: '',
      mechanic: null,
      equipment: null,
      primaryMuscles: ['chest'],
      secondaryMuscles: [],
      instructions: '',
      category: '',
    });
    expect(restored.feed).toBeUndefined();
  });

  it.each([
    ['fresh', [], 'restored'],
    ['existing', [new SessionBlueprint('Local routine', [], '')], 'local'],
  ] as const)('restores active program on a %s install', async (_, localSessions, expectedActive) => {
    const expoDb = await openDatabaseAsync(':memory:');
    try {
      const db = drizzle(expoDb);
      await new DatabaseMigrationService(db, silentLogger as never, { importOldData: async () => {} }).migrate();
      const harness = createEffectStore({
        db,
        workoutRepository: new WorkoutRepository(db),
        keyValueStore: { getItem: async () => undefined, setItem: async () => {} } as never,
        logger: silentLogger as never,
      });
      harness.store.dispatch(setIsHydrated(true));
      harness.store.dispatch(setSettingsIsHydrated(true));
      harness.store.dispatch(setProgramHydrated(true));
      harness.store.dispatch(
        setSavedPlans({
          local: new ProgramBlueprint('My Plan', [...localSessions], LocalDate.now()),
        }),
      );
      harness.store.dispatch(setActivePlan({ activePlanId: 'local' }));
      const restored = new ProgramBlueprint(
        'Restored',
        [new SessionBlueprint('Restored routine', [], '')],
        LocalDate.now(),
      );

      expect(
        await harness.historyImport?.apply({
          kind: 'backup',
          data: { workouts: [], programs: { restored }, activeProgramId: 'restored' },
        }),
      ).toMatchObject({ kind: 'complete' });

      expect(harness.getState().program.activePlanId).toBe(expectedActive);
      const programs = await db.select().from(programsSchema);
      expect(programs.find((row) => row.active)?.id).toBe(expectedActive);
      expect(programs.some((row) => row.id === 'restored')).toBe(true);
    } finally {
      await expoDb.closeAsync();
    }
  });

  it('stores restored workouts with their ids, and never resumes one', async () => {
    const db = drizzle(await openDatabaseAsync(':memory:'));
    await new DatabaseMigrationService(db, silentLogger as never, { importOldData: async () => {} }).migrate();
    const workoutRepository = new WorkoutRepository(db);
    const harness = createEffectStore({
      db,
      workoutRepository,
      keyValueStore: { getItem: () => Promise.resolve(undefined), setItem: () => Promise.resolve() } as never,
      logger: silentLogger as never,
      tolgee: { t: (s: string) => s } as never,
    });
    applyStoredSessionsEffects(harness.addEffect);
    addImportBackupEffects(harness.addEffect);
    harness.store.dispatch(setIsHydrated(true));
    harness.store.dispatch(setSettingsIsHydrated(true));
    harness.store.dispatch(setProgramHydrated(true));
    const workouts = loadHistoryFixture().slice(0, 20);

    expect(await harness.historyImport!.apply({ kind: 'backup', data: { workouts, programs: {} } })).toMatchObject({
      kind: 'complete',
    });
    await harness.settle();

    const stored = await workoutRepository.loadAll();
    expect(stored.activeWorkoutId).toBeUndefined();
    expect(stored.workouts.map((x) => x.id).toSorted()).toEqual(workouts.map((x) => x.id).toSorted());
  });
});

describe('restoring a backup taken before the plural merge', () => {
  const lunge = WeightedExerciseBlueprint.of({ name: 'Lunge', exerciseId: 'user-lunge' });
  const lunges = WeightedExerciseBlueprint.of({ name: 'Lunges', exerciseId: 'user-lunges' });
  const workout = (id: string, day: number, blueprint: WeightedExerciseBlueprint) =>
    new Session(
      id,
      new SessionBlueprint('Legs', [blueprint], ''),
      [
        makeRecordedExercise(blueprint, [10], undefined, () =>
          OffsetDateTime.of(2026, 3, day, 10, 0, 0, 0, ZoneOffset.UTC),
        ),
      ],
      LocalDate.of(2026, 3, day),
      undefined,
      undefined,
    );
  const ids = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `w${from + i}`);

  /** A database with Lunge and Lunges apart, as they were before the merge, and every other data migration run. */
  async function splitDb(workouts: Session[]) {
    const expoDb = await openDatabaseAsync(':memory:');
    const db = drizzle(expoDb);
    await new DatabaseMigrationService(db, silentLogger as never, { importOldData: async () => {} }).migrate();
    await db
      .insert(dataMigrationsSchema)
      .values(
        [
          dedupeBuiltInExercisesDataMigration,
          restoreMuscleRolesDataMigration,
          importBackendsDataMigration,
          seedBackendAssignmentsDataMigration,
          linkExerciseIdsDataMigration,
          rekeyProgressionDataMigration,
        ].map((id) => ({ id })),
      );
    await upsert(db, exercisesSchema, [
      { id: 'user-lunge', payload: toExerciseDescriptorJSON(stubDescriptor('Lunge')) },
      { id: 'user-lunges', payload: toExerciseDescriptorJSON(stubDescriptor('Lunges')) },
    ]);
    await new WorkoutRepository(db).putMany(workouts);
    return { expoDb, db };
  }

  it('merges again on the device, so a split the backup brings back is closed', async () => {
    // The device logged Lunge 10 times and Lunges 3 times, and its startup merge kept Lunge.
    const device = await splitDb([
      ...ids(1, 10).map((id, i) => workout(id, i + 1, lunge)),
      ...ids(11, 13).map((id, i) => workout(id, i + 11, lunges)),
    ]);
    const keyValueStore = { getItem: () => Promise.resolve(undefined), setItem: () => Promise.resolve() };
    await new DatabaseImportService(device.db, keyValueStore as never, {} as never).importOldData();
    expect((await device.db.select().from(dataMigrationsSchema)).map((x) => x.id)).toContain(
      mergeExerciseNamesDataMigration,
    );
    // The backup is older: Lunge twice and Lunges three times, so merged alone it would keep Lunges.
    const backup = await splitDb([
      ...ids(1, 2).map((id, i) => workout(id, i + 1, lunge)),
      ...ids(11, 13).map((id, i) => workout(id, i + 11, lunges)),
    ]);
    const plan = new ProgramBlueprint('Legs', [new SessionBlueprint('Legs', [lunges], '')], LocalDate.of(2026, 3, 1));
    await backup.db.insert(programsSchema).values({ id: 'legs', active: true, payload: plan.toJSON() });
    const bytes = await getBackupBytes({ expoDb: backup.expoDb, includeFeed: false });

    const workoutRepository = new WorkoutRepository(device.db);
    const harness = createEffectStore({
      db: device.db,
      workoutRepository,
      keyValueStore: keyValueStore as never,
      filePickerService: { pickFile: () => Promise.resolve({ bytes }) } as never,
      logger: silentLogger as never,
      tolgee: { t: (s: string) => s } as never,
    });
    applyStoredSessionsEffects(harness.addEffect);
    addImportBackupEffects(harness.addEffect);
    harness.store.dispatch(setSettingsIsHydrated(true));
    harness.store.dispatch(setProgramHydrated(true));
    harness.store.dispatch(initializeStoredSessionsStateSlice());
    await harness.settle();

    harness.store.dispatch(importData());
    await harness.settle();

    const lungeLike = (record: Record<string, { name: string }>) =>
      Object.entries(record)
        .filter(([, x]) => /lunge/i.test(x.name))
        .map(([id, x]) => `${id} ${x.name}`);
    expect(lungeLike(harness.getState().storedSessions.savedExercises)).toEqual(['user-lunge Lunge']);
    expect(
      lungeLike(Object.fromEntries((await device.db.select().from(exercisesSchema)).map((x) => [x.id, x.payload]))),
    ).toEqual(['user-lunge Lunge']);
    expect((await workoutRepository.workoutIdsLogging(['user-lunge'])).toSorted()).toEqual(ids(1, 13).toSorted());
    expect(await workoutRepository.workoutIdsLogging(['user-lunges'])).toEqual([]);
    // The restored plan's Lunges is the survivor too; the store is what the plans are saved from.
    expect(
      harness.getState().program.savedPrograms.legs?.sessions[0]?.exercises.map((x) => `${x.exerciseId} ${x.name}`),
    ).toEqual(['user-lunge Lunges']);
  });

  it('restores directly from incoming bytes and completes onboarding on a fresh install', async () => {
    const bytes = await readFile(resolve(__dirname, '../../utils/__test__/backup.liftlogbackup.sqlite.gz'));
    const apply = vi.fn(async (): Promise<ImportOutcome> => ({ kind: 'complete', count: 420 }));
    const testBed = createAddEffectTestBed({
      initialState: { settings: { welcomeWizardCompleted: false } },
      services: {
        logger: silentLogger,
        tolgee: { t: (s: string) => s },
        historyImport: { apply },
      },
    });
    addImportBackupEffects(testBed.addEffect);

    await testBed.dispatchHandled(importDataFromBytes({ bytes }));

    expect(apply).toHaveBeenCalledOnce();
    expect(testBed.getDispatchedAction(setStatsIsDirty).payload).toBe(true);
    expect(testBed.getDispatchedAction(setWelcomeWizardCompleted).payload).toBe(true);
    expect(testBed.getDispatchedAction(setLastSeenWhatsNewId).payload).toBe(latestWhatsNewId);
    expect(testBed.dispatchedActions.filter(showSnackbar.match).at(-1)?.payload.text).toBe('Restore complete!');
  });

  it('rejects a Drizzle journal-only SQLite database without completing onboarding', async () => {
    const unrelatedDb = await openDatabaseAsync(':memory:', { useNewConnection: true });
    try {
      await unrelatedDb.execAsync(
        'CREATE TABLE __drizzle_migrations (id INTEGER PRIMARY KEY, hash TEXT, created_at NUMERIC);',
      );
      const bytes = new Uint8Array(gzipSync(await unrelatedDb.serializeAsync()));
      const apply = vi.fn();
      const testBed = createAddEffectTestBed({
        initialState: { settings: { welcomeWizardCompleted: false, backupImport: { kind: 'idle' } } },
        services: {
          logger: silentLogger,
          tolgee: { t: (s: string) => s },
          historyImport: { apply },
        },
      });
      addImportBackupEffects(testBed.addEffect);

      await testBed.dispatchHandled(importDataFromBytes({ bytes }));

      expect(apply).not.toHaveBeenCalled();
      testBed.expectNotDispatched(setWelcomeWizardCompleted);
      expect(testBed.dispatchedActions.filter(showSnackbar.match).at(-1)?.payload.text).toBe(
        'backup.restore.error.format',
      );
    } finally {
      await unrelatedDb.closeAsync();
    }
  });

  it('ignores Settings importData while feed confirmation is active', async () => {
    const pickFile = vi.fn();
    const testBed = createAddEffectTestBed({
      initialState: {
        settings: {
          backupImport: { kind: 'confirmFeed', backup: {} as never },
        },
      },
      services: {
        filePickerService: { pickFile },
        logger: silentLogger,
        tolgee: { t: (s: string) => s },
      },
    });
    addImportBackupEffects(testBed.addEffect);

    await testBed.dispatchHandled(importData());

    expect(pickFile).not.toHaveBeenCalled();
  });

  it('keeps a populated active program untouched when a backup contains the same program ID', () => {
    const localRoutine = new SessionBlueprint('Local Push', [makeWeightedBlueprint({ name: 'Bench Press' })], '');
    const backupRoutine = new SessionBlueprint('Old Backup Push', [makeWeightedBlueprint({ name: 'Squat' })], '');
    const localPlan = new ProgramBlueprint('My Active Plan', [localRoutine], LocalDate.of(2026, 4, 1));
    const backupPlan = new ProgramBlueprint('Old Plan', [backupRoutine], LocalDate.of(2026, 1, 1));
    const otherBackupPlan = new ProgramBlueprint('Other Plan', [backupRoutine], LocalDate.of(2026, 2, 1));

    let state = programReducer(undefined, setSavedPlans({ 'plan-1': localPlan }));
    state = programReducer(state, setActivePlan({ activePlanId: 'plan-1' }));
    state = programReducer(
      state,
      applyHistoryImport({
        workouts: [],
        exercises: {},
        programs: { 'plan-1': backupPlan, 'plan-2': otherBackupPlan },
        activeProgramId: 'plan-2',
      }),
    );

    expect(state.activePlanId).toBe('plan-1');
    expect(state.savedPrograms['plan-1']?.name).toBe('My Active Plan');
    expect(state.savedPrograms['plan-1']?.sessions[0]?.name).toBe('Local Push');
    expect(state.savedPrograms['plan-2']?.name).toBe('Other Plan');
  });
});
