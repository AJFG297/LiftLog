import { showSnackbar } from '@/store/app';
import { AddEffectFn } from '@/store/store';
import {
  backupPickerFinished,
  backupPickerStarted,
  backupRestoreFinished,
  backupRestoreStarted,
  beginFeedImport,
  importData,
  importDataFromBytes,
  setLastSeenWhatsNewId,
  setPreferredLanguage,
  setWelcomeWizardCompleted,
} from '@/store/settings';
import { BACKUP_PREFERENCE_TABLE, parseBackupPreferences, remapPinnedLifts } from '@/store/settings/backup-preferences';
import { buildPreferenceAction } from '@/store/settings/registry';
import { setStatsIsDirty } from '@/store/stats';
import { latestWhatsNewId } from '@/models/whats-new';
import { streamToUint8Array, writeInChunks } from '@/utils/stream';
import { sleep } from '@/utils/sleep';
import type { ExerciseMerge } from '@/models/exercise-merge';
import { ProgramBlueprint } from '@/models/blueprint-models';
import {
  FeedIdentity,
  FollowedFeedUser,
  FollowerFeedUser,
  FollowRequestInboxMessage,
  PendingFeedUser,
  SessionUserEvent,
} from '@/models/feed-models';
import { deserializeDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';
import { getTableName } from 'drizzle-orm';
import { isGzip, isSqlite } from '@/models/backup-file';
import { drizzle } from 'drizzle-orm/expo-sqlite';
import { DatabaseMigrationService } from '@/services/database-migration-service';
import { FeedBackupData } from '@/models/backup';
import {
  exercisesSchema,
  feedFollowedUsersSchema,
  feedFollowerUsersSchema,
  feedFollowRequestsSchema,
  feedIdentitySchema,
  feedItemsSchema,
  feedPendingUsersSchema,
  programsSchema,
  workoutsSchema,
} from '@/db/schema';
import { WorkoutRepository } from '@/services/workout-repository';
import { toRecord } from '@/utils/reduce';
import {
  sessionUserEventMigrations,
  exerciseDescriptorMigrations,
  followedFeedUserMigrations,
  pendingFeedUserMigrations,
  programBlueprintMigrations,
} from '@/models/storage/versions/migrations';
import { fromExerciseDescriptorJSON } from '@/models/exercise-models';

const MAX_BACKUP_BYTES = 256 * 1024 * 1024;
const EXPECTED_BACKUP_COLUMNS: Record<string, readonly string[]> = {
  [getTableName(workoutsSchema)]: ['id', 'active', 'blueprint_version', 'date', 'name', 'notes'],
  [getTableName(programsSchema)]: ['id', 'active', 'payload'],
  [getTableName(exercisesSchema)]: ['id', 'payload'],
};
type RestoreApi = Parameters<Parameters<AddEffectFn>[1]>[1];

export function addImportBackupEffects(addEffect: AddEffectFn) {
  let restoring = false;
  let picking = false;

  async function restoreBackupBytes(bytes: Uint8Array, api: RestoreApi) {
    const flow = api.getState()?.settings?.backupImport;
    if (restoring || (flow && flow.kind !== 'idle' && flow.kind !== 'confirmBackup' && flow.kind !== 'pickBackup')) {
      return;
    }
    restoring = true;
    const {
      dispatch,
      extra: { logger, tolgee },
    } = api;
    dispatch(backupRestoreStarted());
    try {
      dispatch(showSnackbar({ text: tolgee.t('Beginning restore') }));
      await sleep(200);
      const sqliteBytes = isGzip(bytes) ? await decompressBackup(bytes) : bytes;
      if (sqliteBytes.length > MAX_BACKUP_BYTES || !isSqlite(sqliteBytes)) {
        throw new Error('Expected a SQLite backup within the size limit.');
      }
      const db = await deserializeDatabaseAsync(sqliteBytes);
      try {
        await restoreDatabase(db, api);
      } finally {
        await db.closeAsync();
      }
    } catch (err) {
      logger.warn('Failed to restore SQLite backup', { err });
      dispatch(showSnackbar({ text: tolgee.t('backup.restore.error.format') }));
    } finally {
      restoring = false;
      dispatch(backupRestoreFinished());
    }
  }

  addEffect(importData, async (_, api) => {
    const flow = api.getState()?.settings?.backupImport;
    if (picking || restoring || (flow && flow.kind !== 'idle')) return;
    picking = true;
    api.dispatch(backupPickerStarted());
    let file: Awaited<ReturnType<typeof api.extra.filePickerService.pickFile>>;
    try {
      file = await api.extra.filePickerService.pickFile();
    } finally {
      picking = false;
      if (!file) api.dispatch(backupPickerFinished());
    }
    if (file) await restoreBackupBytes(file.bytes, api);
  });

  addEffect(importDataFromBytes, ({ payload: { bytes } }, api) => restoreBackupBytes(bytes, api));

  async function restoreDatabase(
    backupDb: SQLiteDatabase,
    { dispatch, getState, extra: { logger, tolgee, historyImport, preferenceService } }: RestoreApi,
  ) {
    const tables = await backupDb.getAllAsync<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'");
    const tableNames = new Set(tables.map(({ name }) => name));
    // Migration 0009 drops the legacy session table, so reject it before that can discard workouts.
    if (tableNames.has('session')) {
      logger.warn('Rejected a pre-relational backup', { reason: 'it has a session table' });
      dispatch(
        showSnackbar({
          text: tolgee.t("This backup is from an older version of Forza and can't be restored."),
        }),
      );
      return;
    }
    for (const [tableName, expectedColumns] of Object.entries(EXPECTED_BACKUP_COLUMNS)) {
      if (!tableNames.has(tableName)) {
        throw new Error(`Missing expected backup table: ${tableName}`);
      }
      const columns = new Set(
        (await backupDb.getAllAsync<{ name: string }>(`PRAGMA table_info("${tableName}")`)).map(({ name }) => name),
      );
      if (!expectedColumns.every((column) => columns.has(column))) {
        throw new Error(`Unexpected schema for backup table: ${tableName}`);
      }
    }
    const drizzleBackupDb = drizzle(backupDb);
    const migrator = new DatabaseMigrationService(drizzleBackupDb, logger, {
      importOldData: async () => {},
    });

    await migrator.migrate();
    // A backup taken before the plural merge can have Lunge and Lunges apart, and stubs at old-fold ids.
    // They are merged on the device once restored (see `HistoryImport`), on the device's counts.
    // A backup's in-progress workout comes back as history: restoring never resumes a workout.
    const { workouts } = await new WorkoutRepository(drizzleBackupDb).loadAll();
    const programRows = await drizzleBackupDb.select().from(programsSchema);
    const activeProgramId = programRows.find((row) => row.active)?.id;
    const programs = programRows.reduce(
      toRecord(
        (x) => x.id,
        (x) => ProgramBlueprint.fromJSON(programBlueprintMigrations.migrate(x.payload)),
      ),
      {},
    );
    const exercises = (await drizzleBackupDb.select().from(exercisesSchema)).reduce(
      toRecord(
        (x) => x.id,
        (x) => fromExerciseDescriptorJSON(exerciseDescriptorMigrations.migrate(x.payload)),
      ),
      {},
    );
    const feedIdentityDb = (await drizzleBackupDb.select().from(feedIdentitySchema)).at(0);

    let feed: FeedBackupData | undefined;
    if (feedIdentityDb) {
      feed = {
        identity: FeedIdentity.fromJSON(feedIdentityDb.payload),
        feedItems: (await drizzleBackupDb.select().from(feedItemsSchema)).map((x) =>
          SessionUserEvent.fromJSON(sessionUserEventMigrations.migrate(x.payload)),
        ),
        followRequests: (await drizzleBackupDb.select().from(feedFollowRequestsSchema)).map((x) =>
          FollowRequestInboxMessage.fromJSON(x.payload),
        ),
        followed: [
          ...(await drizzleBackupDb.select().from(feedFollowedUsersSchema)).map((row) =>
            FollowedFeedUser.fromJSON(followedFeedUserMigrations.migrate(row.payload)),
          ),
          ...(await drizzleBackupDb.select().from(feedPendingUsersSchema)).map((row) =>
            PendingFeedUser.fromJSON(pendingFeedUserMigrations.migrate(row.payload)),
          ),
        ],
        followers: (await drizzleBackupDb.select().from(feedFollowerUsersSchema)).map((x) =>
          FollowerFeedUser.fromJSON(x.payload),
        ),
      };
    }

    let preferences: ReturnType<typeof parseBackupPreferences> = [];
    if (tableNames.has(BACKUP_PREFERENCE_TABLE)) {
      const columns = await backupDb.getAllAsync<{ name: string }>(`PRAGMA table_info("${BACKUP_PREFERENCE_TABLE}")`);
      const names = new Set(columns.map(({ name }) => name));
      if (names.has('key') && names.has('value')) {
        preferences = parseBackupPreferences(
          await backupDb.getAllAsync<{ key: string; value: string }>(
            `SELECT key, value FROM ${BACKUP_PREFERENCE_TABLE}`,
          ),
        );
      }
    }

    let committedRounds: ExerciseMerge[][] = [];
    const result = await historyImport.apply({
      kind: 'backup',
      data: { programs, activeProgramId, exercises, workouts, feed },
      onCommittedRounds: (rounds) => {
        committedRounds = rounds;
      },
    });
    if (result.kind === 'failed') {
      logger.error('Local restore failed', result);
      dispatch(
        showSnackbar({ text: 'Restore incomplete. Some data may have been saved. Retry the restore to finish.' }),
      );
      return;
    }
    const preferencesToApply = preferences.map((entry) =>
      entry.key === 'pinnedLifts' ? { key: entry.key, value: remapPinnedLifts(entry.value, committedRounds) } : entry,
    );
    if (committedRounds.length && !preferencesToApply.some(({ key }) => key === 'pinnedLifts')) {
      const existingPins = getState()?.settings?.pinnedLifts;
      if (existingPins?.length) {
        const remapped = remapPinnedLifts(existingPins, committedRounds);
        if (remapped.length !== existingPins.length || remapped.some((id, index) => id !== existingPins[index])) {
          preferencesToApply.push({ key: 'pinnedLifts', value: remapped });
        }
      }
    }
    try {
      for (const entry of preferencesToApply) {
        if (entry.key === 'preferredLanguage') {
          await preferenceService?.setPreferredLanguage(entry.value);
          dispatch(setPreferredLanguage(entry.value));
        } else {
          await preferenceService?.setPreference(entry.key, entry.value as never);
          dispatch(buildPreferenceAction(entry.key, entry.value as never));
        }
      }
    } catch (error) {
      logger.error('Failed to persist restored preferences', error);
      dispatch(
        showSnackbar({ text: 'Restore incomplete. Some data may have been saved. Retry the restore to finish.' }),
      );
      return;
    }
    dispatch(setStatsIsDirty(true));
    const settings = getState()?.settings;
    if (settings && !settings.welcomeWizardCompleted) {
      dispatch(setWelcomeWizardCompleted(true));
      dispatch(setLastSeenWhatsNewId(latestWhatsNewId));
    }
    dispatch(showSnackbar({ text: tolgee.t('Restore complete!') }));
    if (feed) dispatch(beginFeedImport(feed));
  }
}

async function decompressBackup(bytes: Uint8Array): Promise<Uint8Array> {
  if (bytes.length < 18) throw new Error('Incomplete gzip backup.');
  const trailer = new DataView(bytes.buffer, bytes.byteOffset + bytes.length - 8, 8);
  const expectedSize = trailer.getUint32(4, true);
  if (expectedSize > MAX_BACKUP_BYTES) throw new Error('Gzip backup exceeds the size limit.');

  const stream = new DecompressionStream('gzip');
  const writer = stream.writable.getWriter();
  const [uncompressed] = await Promise.all([
    streamToUint8Array(stream.readable, expectedSize),
    writeInChunks(writer, bytes).then(() => writer.close()),
  ]);
  // The native app's decompression polyfill does not check the gzip trailer.
  if (uncompressed.length !== expectedSize || crc32(uncompressed) !== trailer.getUint32(0, true)) {
    throw new Error('Invalid gzip backup trailer.');
  }
  return uncompressed;
}

const crc32Table = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) {
    value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  }
  return value;
});

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = (crc >>> 8) ^ crc32Table[(crc ^ byte) & 0xff]!;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
