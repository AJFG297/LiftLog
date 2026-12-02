import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { combineReducers } from '@reduxjs/toolkit';
import { sql } from 'drizzle-orm';
import { drizzle, type ExpoSQLiteDatabase } from 'drizzle-orm/expo-sqlite';
import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';
import {
  feedFollowedUsersSchema,
  feedFollowerUsersSchema,
  feedFollowRequestsSchema,
  feedIdentitySchema,
  feedItemsSchema,
  feedPendingUsersSchema,
  feedReactionsSchema,
  feedRevokedFollowSecretsSchema,
  feedSentReactionsSchema,
  feedUnpublishedSessionsSchema,
} from '@/db/schema';
import { FeedIdentity } from '@/models/feed-models';
import { RemoteData } from '@/models/remote';
import { ApiErrorType, ApiResult } from '@/services/api-error';
import { DatabaseMigrationService } from '@/services/database-migration-service';
import { KeyValueStore } from '@/services/key-value-store';
import { PreferenceService } from '@/services/preference-service';
import feedReducer, {
  createFeedIdentity,
  deleteFeedAccount,
  feedAccountDeleted,
  feedApiError,
  initializeFeedStateSlice,
  updateFeedIdentity,
} from '@/store/feed';
import programReducer from '@/store/program';
import { applyFeedEffects } from '@/store/feed/effects';
import { setIsHydrated, setShowFeed, settingsReducer } from '@/store/settings';
import { applySettingsEffects } from '@/store/settings/effects';
import { createAddEffectTestBed } from '@/utils/__test__/add-effect-testbed';

const payloadTables = [
  feedItemsSchema,
  feedFollowedUsersSchema,
  feedPendingUsersSchema,
  feedFollowerUsersSchema,
  feedFollowRequestsSchema,
  feedReactionsSchema,
  feedSentReactionsSchema,
];
const feedTables = [
  feedIdentitySchema,
  ...payloadTables,
  feedRevokedFollowSecretsSchema,
  feedUnpublishedSessionsSchema,
];

function makeIdentity(id: string) {
  return new FeedIdentity(
    id,
    `lookup-${id}`,
    { value: new Uint8Array([1]) },
    {
      publicKey: { spkiPublicKeyBytes: new Uint8Array([2]) },
      privateKey: { pkcs8PrivateKeyBytes: new Uint8Array([3]) },
    },
    'password',
    undefined,
    false,
    false,
    false,
  );
}

describe('permanent feed account deletion', () => {
  const identity = makeIdentity('old');
  const newIdentity = makeIdentity('new');
  const missingAccount = ApiResult.fromError<void>({
    type: ApiErrorType.NotFound,
    message: 'Not found',
    exception: undefined,
  });
  const action = deleteFeedAccount({ fromUserAction: true });
  let database: SQLiteDatabase;
  let db: ExpoSQLiteDatabase;

  beforeEach(async () => {
    database = await openDatabaseAsync(':memory:');
    db = drizzle(database);
    await new DatabaseMigrationService(db, { info: vi.fn() } as never, {
      importOldData: async () => {},
    }).migrate();
    await db.insert(feedIdentitySchema).values({ id: 0, payload: identity.toJSON() });
    for (const table of payloadTables) {
      // The wipe should not need to deserialize cached data.
      await db.insert(table).values({ id: 'cached', payload: sql`'{}'` });
    }
    await db.insert(feedRevokedFollowSecretsSchema).values({ secret: 'revoked-secret' });
    await db.insert(feedUnpublishedSessionsSchema).values({ sessionId: 'unpublished-workout' });
  });

  afterEach(async () => {
    await database.closeAsync();
  });

  function setup() {
    const values = new Map<string, string | Uint8Array>();
    const preferences = new PreferenceService(
      Object.assign(new KeyValueStore(), {
        getItem: async (key: string) => {
          const value = values.get(key);
          return typeof value === 'string' ? value : undefined;
        },
        setItem: async (key: string, value: string | Uint8Array) => {
          values.set(key, value);
        },
      }),
    );
    const service = {
      deleteFeedIdentityAsync: vi.fn<() => Promise<ApiResult<void>>>().mockResolvedValue(ApiResult.success()),
      createFeedIdentityAsync: vi.fn().mockResolvedValue(ApiResult.success(newIdentity)),
      updateFeedIdentityAsync: vi.fn<() => Promise<ApiResult<FeedIdentity>>>(),
    };
    function startStore(existingAccount: boolean) {
      const testBed = createAddEffectTestBed({
        reducer: combineReducers({ feed: feedReducer, settings: settingsReducer, program: programReducer }),
        initialState: existingAccount
          ? {
              feed: {
                identity: RemoteData.success(identity),
                isHydrated: true,
                revokedFollowSecrets: ['revoked-secret'],
              },
              settings: { showFeed: true, isHydrated: true },
            }
          : undefined,
        services: { db, preferenceService: preferences, feedIdentityService: service },
        runDispatchedEffects: true,
      });
      applyFeedEffects(testBed.addEffect);
      applySettingsEffects(testBed.addEffect);
      return testBed;
    }
    return { preferences, service, startStore };
  }

  async function expectTableCounts(expected: number) {
    for (const table of feedTables) {
      expect(await db.select().from(table)).toHaveLength(expected);
    }
  }

  it.each(['deleted', 'already gone'])('wipes all feed data when the server account is %s', async (outcome) => {
    const { preferences, service, startStore } = setup();
    if (outcome === 'already gone') service.deleteFeedIdentityAsync.mockResolvedValue(missingAccount);
    const store = startStore(true);

    await store.dispatchHandled(action);

    expect(service.deleteFeedIdentityAsync).toHaveBeenCalledExactlyOnceWith(identity);
    await expectTableCounts(0);
    expect(store.getState().feed).toEqual({
      ...feedReducer(undefined, { type: '@@init' }),
      isHydrated: true,
      generation: 1,
    });
    expect(store.getState().settings.showFeed).toBe(false);
    expect(await preferences.getPreference('showFeed')).toBe(false);
    expect(store.dispatchedActions).toContainEqual(feedAccountDeleted());

    // Settings can still have its default Show feed value when the feed hydrates.
    const restarted = startStore(false);
    expect(restarted.getState().settings.showFeed).toBe(true);
    await restarted.dispatchHandled(initializeFeedStateSlice());
    expect(restarted.getState().feed.identity.isNotAsked()).toBe(true);
    expect(service.createFeedIdentityAsync).not.toHaveBeenCalled();
  });

  it.each(['returns an API error', 'throws'])('preserves local data when the server %s', async (outcome) => {
    const { preferences, service, startStore } = setup();
    if (outcome === 'throws') {
      service.deleteFeedIdentityAsync.mockRejectedValue(new Error('Offline'));
    } else {
      service.deleteFeedIdentityAsync.mockResolvedValue(
        ApiResult.fromError({ type: ApiErrorType.Unauthorized, message: 'Unauthorized', exception: undefined }),
      );
    }
    const store = startStore(true);

    await store.dispatchHandled(action);

    expect(store.getDispatchedAction(feedApiError).payload.message).toBe('Failed to delete account');
    expect(store.dispatchedActions).not.toContainEqual(feedAccountDeleted());
    expect(store.getState().feed.identity.unwrapOr(undefined)).toBe(identity);
    expect(store.getState().settings.showFeed).toBe(true);
    expect(await preferences.getPreference('showFeed')).toBe(true);
    await expectTableCounts(1);
  });

  it('creates a fresh identity only after explicitly re-enabling the feed', async () => {
    const { preferences, service, startStore } = setup();
    await startStore(true).dispatchHandled(action);
    const restarted = startStore(false);
    await restarted.dispatchHandled(initializeFeedStateSlice());
    await restarted.dispatchHandled(setIsHydrated(true));

    await restarted.dispatchHandled(setShowFeed(true));

    expect(restarted.getDispatchedAction(createFeedIdentity).payload).toEqual({
      name: undefined,
      publishBodyweight: false,
      publishPlan: false,
      publishWorkouts: false,
      fromUserAction: true,
    });
    expect(service.createFeedIdentityAsync).toHaveBeenCalledExactlyOnceWith(undefined, false, false, false, undefined);
    expect(restarted.getState().feed.identity.unwrapOr(undefined)).toBe(newIdentity);
    expect(await preferences.getPreference('showFeed')).toBe(true);
    expect(await db.select().from(feedIdentitySchema)).toEqual([{ id: 0, payload: newIdentity.toJSON() }]);
  });

  it('ignores a stale profile refresh that could recreate the account after deletion', async () => {
    const { service, startStore } = setup();
    const update = Promise.withResolvers<ApiResult<FeedIdentity>>();
    service.updateFeedIdentityAsync.mockReturnValue(update.promise);
    const store = startStore(true);
    const refreshing = store.dispatchHandled(updateFeedIdentity({ updates: {}, fromUserAction: false }));
    expect(service.updateFeedIdentityAsync).toHaveBeenCalledOnce();

    await store.dispatchHandled(action);
    update.resolve(ApiResult.fromFailure(missingAccount));
    await refreshing;

    expect(service.createFeedIdentityAsync).not.toHaveBeenCalled();
    expect(store.getState().feed.identity.isNotAsked()).toBe(true);
    await expectTableCounts(0);
  });
});
