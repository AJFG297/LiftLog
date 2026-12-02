import { Logger } from '@/services/logger';
import { showSnackbar } from '@/store/app';
import { AddEffectFn } from '@/store/store';
import {
  beginFeedImport,
  importData,
  importDataFromBytes,
  importDataSql,
  setLastSeenWhatsNewId,
  setWelcomeWizardCompleted,
} from '@/store/settings';
import { setStatsIsDirty } from '@/store/stats';
import { latestWhatsNewId } from '@/models/whats-new';
import { streamToUint8Array, writeInChunks } from '@/utils/stream';
import { sleep } from '@/utils/sleep';
import { ProgramBlueprint } from '@/models/blueprint-models';
import {
  FeedIdentity,
  FollowerFeedUser,
  FollowRequestInboxMessage,
  fromFeedUserJSON,
  SessionUserEvent,
} from '@/models/feed-models';
import { deserializeDatabaseAsync } from 'expo-sqlite';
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
} from '@/db/schema';
import { WorkoutRepository } from '@/services/workout-repository';
import { toRecord } from '@/utils/reduce';
import {
  sessionUserEventMigrations,
  exerciseDescriptorMigrations,
  programBlueprintMigrations,
} from '@/models/storage/versions/migrations';
import { FeedUserJSON } from '@/models/storage/versions/latest';
import { fromExerciseDescriptorJSON } from '@/models/exercise-models';

export function addImportBackupEffects(addEffect: AddEffectFn) {
  async function restoreBackupBytes(
    bytes: Uint8Array,
    dispatch: Parameters<Parameters<AddEffectFn>[1]>[1]['dispatch'],
    logger: Logger,
    tolgee: Parameters<Parameters<AddEffectFn>[1]>[1]['extra']['tolgee'],
  ) {
    dispatch(
      showSnackbar({
        text: tolgee.t('Beginning restore'),
      }),
    );
    await sleep(200);
    const gunzipped = await unGzipIfZipped(bytes, logger);
    try {
      const db = await deserializeDatabaseAsync(gunzipped);
      dispatch(importDataSql({ db }));
    } catch (err) {
      logger.warn('Failed to deserialize sql', { err });
      dispatch(
        showSnackbar({
          text: 'Could not import data: Unexpected format.',
        }),
      );
    }
  }

  addEffect(importData, async (_, { dispatch, extra: { filePickerService, logger, tolgee } }) => {
    const file = await filePickerService.pickFile();
    if (!file) {
      return;
    }
    await restoreBackupBytes(file.bytes, dispatch, logger, tolgee);
  });

  addEffect(importDataFromBytes, async ({ payload: { bytes } }, { dispatch, extra: { logger, tolgee } }) => {
    dispatch(setStatsIsDirty(true));
    await restoreBackupBytes(bytes, dispatch, logger, tolgee);
  });

  addEffect(importDataSql, async (action, { dispatch, getState, extra: { logger, tolgee, historyImport } }) => {
    try {
      const {
        payload: { db: backupDb },
      } = action;
      // Backups from before workouts went relational keep them in `session`, which migration 0009
      // drops. Old formats are unsupported (ADR-0001), so refuse rather than restore everything else
      // with no workouts.
      const legacySessionTable = await backupDb.getAllAsync<{ name: string }>(
        `SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`,
        ['session'],
      );
      if (legacySessionTable.length) {
        logger.warn('Rejected a pre-relational backup', { reason: 'it has a session table' });
        dispatch(
          showSnackbar({
            text: tolgee.t("This backup is from an older version of Forza and can't be restored."),
          }),
        );
        return;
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
      const programs = (await drizzleBackupDb.select().from(programsSchema)).reduce(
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
          followed: (
            (await drizzleBackupDb.select().from(feedFollowedUsersSchema)) as {
              payload: FeedUserJSON;
            }[]
          )
            .concat(await drizzleBackupDb.select().from(feedPendingUsersSchema))
            .map((x) => fromFeedUserJSON(x.payload)),
          followers: (await drizzleBackupDb.select().from(feedFollowerUsersSchema)).map((x) =>
            FollowerFeedUser.fromJSON(x.payload),
          ),
        };
      }

      const result = await historyImport.apply({ kind: 'backup', data: { programs, exercises, workouts, feed } });
      if (result.kind === 'failed') {
        logger.error('Local restore failed', result);
        dispatch(
          showSnackbar({ text: 'Restore incomplete. Some data may have been saved. Retry the restore to finish.' }),
        );
        return;
      }
      const settings = getState()?.settings;
      if (settings && !settings.welcomeWizardCompleted) {
        dispatch(setWelcomeWizardCompleted(true));
        dispatch(setLastSeenWhatsNewId(latestWhatsNewId));
      }
      dispatch(showSnackbar({ text: tolgee.t('Restore complete!') }));
      if (feed) dispatch(beginFeedImport(feed));
    } finally {
      await action.payload.db.closeAsync();
    }
  });
}

async function unGzipIfZipped(bytes: Uint8Array, logger: Logger): Promise<Uint8Array> {
  try {
    const stream = new DecompressionStream('gzip');

    const writer = stream.writable.getWriter();

    // Start reading from the stream immediately
    const decompressPromise = streamToUint8Array(stream.readable);
    await writeInChunks(writer, bytes);
    await writer.close();
    const gunzipped = await decompressPromise;
    return gunzipped;
  } catch (e) {
    logger.warn('Could not unzip bytes', e);
    return bytes;
  }
}
