import {
  feedFollowerUsersSchema,
  feedFollowRequestsSchema,
  feedIdentitySchema,
  feedItemsSchema,
  feedPendingUsersSchema,
  feedRevokedFollowSecretsSchema,
} from '@/db/schema';
import type { FeedBackupData } from '@/models/backup';
import {
  FeedIdentity,
  FollowerFeedUser,
  FollowRequest,
  FollowRequestInboxMessage,
  PendingFeedUser,
  SessionUserEvent,
} from '@/models/feed-models';
import { RemoteData } from '@/models/remote';
import { makeSession } from '@/models/session-models/__test__/helpers';
import { ApiErrorType, ApiResult } from '@/services/api-error';
import { DatabaseMigrationService } from '@/services/database-migration-service';
import { Logger } from '@/services/logger';
import { showSnackbar } from '@/store/app';
import {
  confirmFeedImport,
  patchFeedState,
  selectFeedGeneration,
  selectFeedIdentityRemote,
  setIsHydrated,
} from '@/store/feed';
import { applyFeedEffects } from '@/store/feed/effects';
import { createEffectStore } from '@/utils/__test__/effect-store';
import { Instant } from '@js-joda/core';
import { drizzle, type ExpoSQLiteDatabase } from 'drizzle-orm/expo-sqlite';
import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const key = { spkiPublicKeyBytes: new Uint8Array([2]) };
function makeIdentity(id: string) {
  return new FeedIdentity(
    id,
    `lookup-${id}`,
    { value: new Uint8Array([1]) },
    { publicKey: key, privateKey: { pkcs8PrivateKeyBytes: new Uint8Array([3]) } },
    'password',
    undefined,
    false,
    false,
    false,
  );
}

describe('feed backup import', () => {
  const identity = makeIdentity('imported');
  const previous = makeIdentity('previous');
  const followed = new PendingFeedUser('followed', key, 'Followed');
  const follower = new FollowerFeedUser('follower', key, 'Follower', 'secret');
  const request = new FollowRequestInboxMessage('sender', new Uint8Array([4]), new FollowRequest('Sender'));
  const start = Instant.ofEpochSecond(1);
  const item = new SessionUserEvent('followed', 'event', start, start.plusSeconds(60), makeSession([]));
  const backup: FeedBackupData = {
    identity,
    followed: [followed],
    followers: [follower],
    feedItems: [item],
    followRequests: [request],
  };
  const logger = Object.assign(new Logger(), { info: vi.fn(), warn: vi.fn(), error: vi.fn() });
  let database: SQLiteDatabase;
  let db: ExpoSQLiteDatabase;

  beforeEach(async () => {
    database = await openDatabaseAsync(':memory:');
    db = drizzle(database);
    await new DatabaseMigrationService(db, logger, { importOldData: async () => {} }).migrate();
  });

  afterEach(async () => {
    await database.closeAsync();
  });

  function setup() {
    const deleteFeedIdentityAsync = vi.fn<() => Promise<ApiResult<void>>>().mockResolvedValue(ApiResult.success());
    const harness = createEffectStore({
      db,
      feedIdentityService: { deleteFeedIdentityAsync } as never,
      logger,
      tolgee: { t: (key: string) => key } as never,
    });
    const reportSnackbar = vi.fn();
    applyFeedEffects(harness.addEffect);
    harness.addEffect(showSnackbar, ({ payload }) => {
      reportSnackbar(payload.text);
    });
    return { ...harness, deleteFeedIdentityAsync, reportSnackbar };
  }

  async function seed(identity: FeedIdentity) {
    await db.insert(feedIdentitySchema).values({ id: 0, payload: identity.toJSON() });
    await db.insert(feedRevokedFollowSecretsSchema).values({ secret: 'stale' });
  }

  async function expectImported(harness: ReturnType<typeof setup>) {
    const state = harness.getState();
    expect(selectFeedIdentityRemote(state).unwrapOr(undefined)).toBe(identity);
    expect(state.feed.followedUsers).toEqual({ followed });
    expect(state.feed.followers).toEqual({ follower });
    expect(state.feed.feed).toEqual([item]);
    expect(state.feed.followRequests).toEqual([request]);
    expect(await db.select().from(feedIdentitySchema)).toEqual([{ id: 0, payload: identity.toJSON() }]);
    expect(await db.select().from(feedItemsSchema)).toEqual([{ id: item.id, payload: item.toJSON() }]);
    expect(await db.select().from(feedFollowRequestsSchema)).toEqual([
      { id: request.senderUserId, payload: request.toJSON() },
    ]);
    expect(await db.select().from(feedPendingUsersSchema)).toEqual([{ id: followed.id, payload: followed.toJSON() }]);
    expect(await db.select().from(feedFollowerUsersSchema)).toEqual([{ id: follower.id, payload: follower.toJSON() }]);
    expect(await db.select().from(feedRevokedFollowSecretsSchema)).toEqual([]);
  }

  it('waits for hydration and imports into a fresh store without deleting a remote account', async () => {
    const harness = setup();
    harness.store.dispatch(confirmFeedImport(backup));
    expect(await db.select().from(feedIdentitySchema)).toEqual([]);
    harness.store.dispatch(setIsHydrated(true));
    await harness.settle();

    expect(harness.deleteFeedIdentityAsync).not.toHaveBeenCalled();
    await expectImported(harness);
  });

  it('replaces a different account only after remote deletion succeeds', async () => {
    await seed(previous);
    const harness = setup();
    let finishDelete: (result: ApiResult<void>) => void = () => {};
    harness.deleteFeedIdentityAsync.mockReturnValue(
      new Promise((resolve) => {
        finishDelete = resolve;
      }),
    );
    harness.store.dispatch(patchFeedState({ isHydrated: true, identity: RemoteData.success(previous) }));

    harness.store.dispatch(confirmFeedImport(backup));

    expect(harness.deleteFeedIdentityAsync).toHaveBeenCalledExactlyOnceWith(previous);
    expect(selectFeedIdentityRemote(harness.getState()).unwrapOr(undefined)).toBe(previous);
    expect(await db.select().from(feedIdentitySchema)).toEqual([{ id: 0, payload: previous.toJSON() }]);

    finishDelete(ApiResult.success());
    await harness.settle();
    await expectImported(harness);
  });

  it('preserves local feed data and reports an error when remote deletion fails', async () => {
    await seed(previous);
    const harness = setup();
    harness.deleteFeedIdentityAsync.mockResolvedValue(
      ApiResult.fromError({ type: ApiErrorType.Unknown, message: 'offline', exception: undefined }),
    );
    harness.store.dispatch(patchFeedState({ isHydrated: true, identity: RemoteData.success(previous) }));

    harness.store.dispatch(confirmFeedImport(backup));
    await harness.settle();

    expect(harness.deleteFeedIdentityAsync).toHaveBeenCalledExactlyOnceWith(previous);
    expect(selectFeedIdentityRemote(harness.getState()).unwrapOr(undefined)).toBe(previous);
    expect(await db.select().from(feedIdentitySchema)).toEqual([{ id: 0, payload: previous.toJSON() }]);
    expect(await db.select().from(feedRevokedFollowSecretsSchema)).toEqual([{ secret: 'stale' }]);
    expect(harness.reportSnackbar).toHaveBeenCalledExactlyOnceWith('feed.import_data.error.message');
  });

  it('re-imports the same account without deleting it remotely and advances feedGeneration', async () => {
    const localIdentity = identity.with({ name: 'Updated name' });
    await seed(localIdentity);
    const harness = setup();
    harness.store.dispatch(patchFeedState({ isHydrated: true, identity: RemoteData.success(localIdentity) }));
    const generationBefore = selectFeedGeneration(harness.getState());

    harness.store.dispatch(confirmFeedImport(backup));
    await harness.settle();

    expect(harness.deleteFeedIdentityAsync).not.toHaveBeenCalled();
    expect(selectFeedGeneration(harness.getState())).toBeGreaterThan(generationBefore);
    await expectImported(harness);
  });
});
