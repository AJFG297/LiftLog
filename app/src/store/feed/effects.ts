import { AddEffectFn, RootState } from '@/store/store';
import {
  addFollower,
  addRevokableFollowSecret,
  addUnpublishedSessionId,
  clearFeedState,
  confirmFeedImport,
  createFeedIdentity,
  deleteFeedAccount,
  feedAccountDeleted,
  feedApiError,
  feedImportFinished,
  fetchInboxItems,
  initializeFeedStateSlice,
  patchFeedState,
  putFollowedUser,
  removeFeedItems,
  removeFollowedUser,
  removeFollower,
  removeFollowRequest,
  removeReactionsForEvents,
  removeRevokableFollowSecret,
  removeSentReaction,
  removeUnpublishedSessionId,
  replaceFeedFromBackup,
  resetFeedAccount,
  revokeFollowSecrets,
  selectFeedIdentityRemote,
  setFollowRequests,
  setIdentity,
  setIsHydrated,
  setSentReaction,
  updateFeedIdentity,
  upsertFeedItems,
  upsertReceivedReactions,
} from '@/store/feed';
import { RemoteData } from '@/models/remote';
import { addSharedItemEffects } from '@/store/feed/shared-item-effects';
import { showSnackbar } from '@/store/app';
import { addFeedItemEffects } from '@/store/feed/feed-items-effects';
import { addInboxEffects } from '@/store/feed/inbox-effects';
import { addFollowingEffects } from '@/store/feed/following-effects';
import { addReactionEffects } from '@/store/feed/reaction-effects';
import { selectActiveProgram } from '@/store/program';
import { ApiErrorType, ApiResult } from '@/services/api-error';
import { Platform } from 'react-native';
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
import { eq, inArray, sql } from 'drizzle-orm';
import { type Transaction, upsert, upsertStatement, writeAtomically } from '@/db/helpers';
import {
  FeedIdentity,
  FollowerFeedUser,
  FollowRequestInboxMessage,
  fromFeedUserJSON,
  ReceivedReaction,
  SentReaction,
  SessionUserEvent,
} from '@/models/feed-models';
import { Dispatch } from '@reduxjs/toolkit';
import { EncryptionService } from '@/services/encryption-service';
import { Logger } from '@/services/logger';
import { toRecord } from '@/utils/reduce';
import { FeedUserJSON } from '@/models/storage/versions/latest';
import { sessionUserEventMigrations } from '@/models/storage/versions/migrations';
import { setBackendAssignment, switchFeedBackend } from '@/store/backends';
import { setShowFeed } from '@/store/settings';

function clearFeedTables(tx: Transaction) {
  return [
    tx.delete(feedIdentitySchema),
    tx.delete(feedItemsSchema),
    tx.delete(feedFollowedUsersSchema),
    tx.delete(feedPendingUsersSchema),
    tx.delete(feedFollowerUsersSchema),
    tx.delete(feedFollowRequestsSchema),
    tx.delete(feedReactionsSchema),
    tx.delete(feedSentReactionsSchema),
    tx.delete(feedRevokedFollowSecretsSchema),
    tx.delete(feedUnpublishedSessionsSchema),
  ];
}

export function applyFeedEffects(addEffect: AddEffectFn) {
  let changingAccount = false;
  let importingFeed = false;

  async function changeAccount(change: () => Promise<void>) {
    if (changingAccount || importingFeed) return;
    changingAccount = true;
    try {
      await change();
    } finally {
      changingAccount = false;
    }
  }
  addEffect(
    initializeFeedStateSlice,
    async (
      _,
      { cancelActiveListeners, getState, dispatch, extra: { db, logger, encryptionService, preferenceService } },
    ) => {
      cancelActiveListeners();
      const sw = performance.now();
      try {
        const showFeed = await preferenceService.getPreference('showFeed');
        const identity = (await db.select().from(feedIdentitySchema)).at(0);
        dispatch(
          patchFeedState({
            identity: identity ? RemoteData.success(FeedIdentity.fromJSON(identity.payload)) : RemoteData.notAsked(),
            feed: (await db.select().from(feedItemsSchema)).map((x) =>
              SessionUserEvent.fromJSON(sessionUserEventMigrations.migrate(x.payload)),
            ),
            followRequests: (await db.select().from(feedFollowRequestsSchema)).map((x) =>
              FollowRequestInboxMessage.fromJSON(x.payload),
            ),
            followedUsers: (
              (await db.select().from(feedFollowedUsersSchema)) as {
                payload: FeedUserJSON;
              }[]
            )
              .concat(await db.select().from(feedPendingUsersSchema))
              .map((x) => fromFeedUserJSON(x.payload))
              .reduce(
                toRecord(
                  (x) => x.id,
                  (x) => x,
                ),
                {},
              ),
            revokedFollowSecrets: (await db.select().from(feedRevokedFollowSecretsSchema)).map((x) => x.secret),
            followers: (await db.select().from(feedFollowerUsersSchema))
              .map((x) => FollowerFeedUser.fromJSON(x.payload))
              .reduce(
                toRecord(
                  (x) => x.id,
                  (x) => x,
                ),
                {},
              ),
            receivedReactions: (await db.select().from(feedReactionsSchema))
              .map((x) => ReceivedReaction.fromJSON(x.payload))
              .reduce(
                toRecord(
                  (x) => x.id,
                  (x) => x,
                ),
                {},
              ),
            sentReactions: (await db.select().from(feedSentReactionsSchema))
              .map((x) => SentReaction.fromJSON(x.payload))
              .reduce(
                toRecord(
                  (x) => x.id,
                  (x) => x,
                ),
                {},
              ),
          }),
        );
        if (!identity && showFeed) {
          dispatch(
            createFeedIdentity({
              name: undefined,
              publishBodyweight: false,
              publishPlan: false,
              publishWorkouts: false,
              fromUserAction: false,
            }),
          );
        } else if (identity) {
          await fixIosBadRSAKey(getState, dispatch, encryptionService, logger);
        }

        dispatch(setIsHydrated(true));
        dispatch(revokeFollowSecrets({ fromUserAction: false }));
        // Refreshes the identity if it no longer exists on the server
        dispatch(updateFeedIdentity({ fromUserAction: false, updates: {} }));
        dispatch(fetchInboxItems({ fromUserAction: false }));
        const elapsedMilliseconds = performance.now() - sw;
        logger.info(`Feed state initialized in ${elapsedMilliseconds}ms`);
      } catch (e) {
        logger.error('Failed to initialize feed state', e);
        throw e;
      }
    },
  );
  addEffect(setShowFeed, (action, { stateAfterReduce, dispatch }) => {
    const { feed, settings } = stateAfterReduce;
    if (action.payload && !importingFeed && settings.isHydrated && feed.isHydrated && feed.identity.isNotAsked()) {
      dispatch(
        createFeedIdentity({
          name: undefined,
          publishBodyweight: false,
          publishPlan: false,
          publishWorkouts: false,
          fromUserAction: true,
        }),
      );
    }
  });

  addEffect(setIdentity, async (action, { extra: { db } }) => {
    if (!action.payload.isSuccess()) {
      return;
    }
    await upsert(db, feedIdentitySchema, [
      {
        id: 0,
        payload: action.payload.data.toJSON(),
      },
    ]);
  });

  addEffect(removeFollowedUser, async (action, { extra: { db } }) => {
    await db.delete(feedFollowedUsersSchema).where(eq(feedFollowedUsersSchema.id, action.payload));
    await db.delete(feedPendingUsersSchema).where(eq(feedPendingUsersSchema.id, action.payload));
  });

  addEffect(setFollowRequests, async (action, { extra: { db } }) => {
    const rows = action.payload.map((req) => ({
      id: req.senderUserId,
      payload: req.toJSON(),
    }));
    await writeAtomically(db, (tx) =>
      [tx.delete(feedFollowRequestsSchema), upsertStatement(tx, feedFollowRequestsSchema, rows)].filter(
        (statement) => statement !== undefined,
      ),
    );
  });
  addEffect(addFollower, async (action, { extra: { db } }) => {
    await upsert(db, feedFollowerUsersSchema, [
      {
        id: action.payload.id,
        payload: action.payload.toJSON(),
      },
    ]);
  });
  addEffect(removeFollower, async (action, { extra: { db } }) => {
    await db.delete(feedFollowerUsersSchema).where(eq(feedFollowerUsersSchema.id, action.payload));
  });
  addEffect(removeFollowRequest, async (action, { extra: { db } }) => {
    await db.delete(feedFollowRequestsSchema).where(eq(feedFollowRequestsSchema.id, action.payload.senderUserId));
  });
  addEffect(putFollowedUser, async (action, { extra: { db } }) => {
    const user = action.payload;
    await writeAtomically(db, (tx) =>
      (user.type === 'PendingFeedUser'
        ? [
            upsertStatement(tx, feedPendingUsersSchema, [{ id: user.id, payload: user.toJSON() }]),
            tx.delete(feedFollowedUsersSchema).where(eq(feedFollowedUsersSchema.id, user.id)),
          ]
        : [
            tx.delete(feedPendingUsersSchema).where(eq(feedPendingUsersSchema.id, user.id)),
            upsertStatement(tx, feedFollowedUsersSchema, [{ id: user.id, payload: user.toJSON() }]),
          ]
      ).filter((statement) => statement !== undefined),
    );
  });
  addEffect(upsertFeedItems, async (action, { extra: { db } }) => {
    await upsert(
      db,
      feedItemsSchema,
      action.payload.map((x) => ({
        id: x.id,
        payload: x.toJSON(),
      })),
    );
  });
  addEffect(removeFeedItems, async (action, { extra: { db } }) => {
    if (!action.payload.length) {
      return;
    }
    await db.delete(feedItemsSchema).where(inArray(feedItemsSchema.id, action.payload));
  });
  addEffect(upsertReceivedReactions, async (action, { extra: { db } }) => {
    await upsert(
      db,
      feedReactionsSchema,
      action.payload.map((x) => ({ id: x.id, payload: x.toJSON() })),
    );
  });
  addEffect(setSentReaction, async (action, { extra: { db } }) => {
    await upsert(db, feedSentReactionsSchema, [{ id: action.payload.id, payload: action.payload.toJSON() }]);
  });
  addEffect(removeSentReaction, async (action, { extra: { db } }) => {
    await db.delete(feedSentReactionsSchema).where(eq(feedSentReactionsSchema.id, action.payload));
  });
  // Rows are keyed by reactionId, so deleting a session's cheers has to match on the payload's eventId.
  addEffect(removeReactionsForEvents, async (action, { extra: { db } }) => {
    if (!action.payload.length) {
      return;
    }
    await db
      .delete(feedReactionsSchema)
      .where(inArray(sql`json_extract(${feedReactionsSchema.payload}, '$.eventId')`, action.payload));
    await db
      .delete(feedSentReactionsSchema)
      .where(inArray(sql`json_extract(${feedSentReactionsSchema.payload}, '$.eventId')`, action.payload));
  });
  addEffect(addRevokableFollowSecret, async (action, { extra: { db } }) => {
    await db
      .insert(feedRevokedFollowSecretsSchema)
      .values([{ secret: action.payload }])
      .onConflictDoNothing();
  });
  addEffect(removeRevokableFollowSecret, async (action, { extra: { db } }) => {
    await db.delete(feedRevokedFollowSecretsSchema).where(eq(feedRevokedFollowSecretsSchema.secret, action.payload));
  });

  addEffect(addUnpublishedSessionId, async (action, { extra: { db } }) => {
    await db
      .insert(feedUnpublishedSessionsSchema)
      .values([{ sessionId: action.payload }])
      .onConflictDoNothing();
  });
  addEffect(removeUnpublishedSessionId, async (action, { extra: { db } }) => {
    await db.delete(feedUnpublishedSessionsSchema).where(eq(feedUnpublishedSessionsSchema.sessionId, action.payload));
  });

  addEffect(feedApiError, async (action, { dispatch, extra: { logger } }) => {
    if (action.payload.action.payload.fromUserAction) {
      dispatch(showSnackbar({ text: action.payload.message }));
    }
    logger.error(
      action.payload.message + ' [msg=' + action.payload.error.message + '; type=' + action.payload.error.type + ']',
      {
        action,
        error: action.payload.error,
      },
    );
  });

  addEffect(
    createFeedIdentity,
    async (action, { cancelActiveListeners, getState, dispatch, extra: { feedIdentityService } }) => {
      cancelActiveListeners();
      if (getState().feed.identity.isLoading()) {
        return;
      }
      const payload = action.payload;
      dispatch(setIdentity(RemoteData.loading()));
      const identityResult = await feedIdentityService.createFeedIdentityAsync(
        payload.name,
        payload.publishBodyweight,
        payload.publishPlan,
        payload.publishWorkouts,
        undefined,
      );
      if (!identityResult.isSuccess()) {
        dispatch(
          feedApiError({
            message: 'Failed to create user',
            error: identityResult.error!,
            action,
          }),
        );
        dispatch(setIdentity(RemoteData.error(identityResult.error)));
        return;
      }
      dispatch(setIdentity(RemoteData.success(identityResult.data)));
    },
  );

  // Repointing the feed is destructive by nature: the account, its followers and its follow secrets
  // were all issued by the server holding them, and there is no federation to carry them across.
  addEffect(switchFeedBackend, (action, { dispatch, stateAfterReduce, extra: { feedIdentityService, logger } }) =>
    changeAccount(async () => {
      const previous = selectFeedIdentityRemote(stateAfterReduce).match({
        success: (identity) => identity,
        error: () => undefined,
        loading: () => undefined,
        notAsked: () => undefined,
      });

      if (previous) {
        const result = await feedIdentityService.deleteFeedIdentityAsync(previous);
        // A server we can no longer reach must not strand the user on it - wipe locally regardless.
        if (result.isError() && result.error.type !== ApiErrorType.NotFound) {
          logger.warn('Could not delete the feed account on the previous backend', result.error);
        }
      }

      dispatch(clearFeedState());
      dispatch(setBackendAssignment({ feature: 'feed', backendId: action.payload.backendId }));
      dispatch(
        createFeedIdentity({
          name: previous?.name,
          publishBodyweight: previous?.publishBodyweight ?? false,
          publishPlan: previous?.publishPlan ?? false,
          publishWorkouts: previous?.publishWorkouts ?? false,
          fromUserAction: true,
        }),
      );
    }),
  );

  addEffect(resetFeedAccount, (action, { dispatch, stateAfterReduce, extra: { feedIdentityService } }) =>
    changeAccount(async () => {
      const identityRemote = selectFeedIdentityRemote(stateAfterReduce);

      const result = await identityRemote
        .map((i) => feedIdentityService.deleteFeedIdentityAsync(i))
        .unwrapOr(Promise.resolve(ApiResult.success()));
      if (result.isError() && result.error.type !== ApiErrorType.NotFound) {
        dispatch(
          feedApiError({
            message: 'Failed to reset account',
            error: result.error,
            action,
          }),
        );
        return;
      }
      dispatch(clearFeedState());
      if (action.payload.createNewIdentity === false) {
        return;
      }
      dispatch(
        createFeedIdentity({
          fromUserAction: true,
          name: action.payload.newIdentity?.name,
          publishBodyweight: action.payload.newIdentity?.publishBodyweight ?? false,
          publishPlan: action.payload.newIdentity?.publishPlan ?? false,
          publishWorkouts: action.payload.newIdentity?.publishWorkouts ?? false,
        }),
      );
    }),
  );

  addEffect(confirmFeedImport, async ({ payload }, { condition, dispatch, getState, extra }) => {
    if (importingFeed) return;
    importingFeed = true;
    const { db, feedIdentityService, logger, tolgee } = extra;
    try {
      const feedReady = ({ feed }: RootState) => feed.isHydrated && !feed.identity.isLoading();
      if (!feedReady(getState())) await condition((_, state) => feedReady(state));
      if (changingAccount) throw new Error('Another feed account change is in progress.');

      const current = selectFeedIdentityRemote(getState()).unwrapOr(undefined);
      // The server deletes by account ID, which stays the same when profile details or keys change.
      if (current && current.id !== payload.identity.id) {
        const result = await feedIdentityService.deleteFeedIdentityAsync(current);
        if (result.isError() && result.error.type !== ApiErrorType.NotFound) {
          throw result.error;
        }
      }

      await writeAtomically(
        db,
        (tx) => [
          ...clearFeedTables(tx),
          tx.insert(feedIdentitySchema).values({ id: 0, payload: payload.identity.toJSON() }),
          ...payload.feedItems.map((item) =>
            tx.insert(feedItemsSchema).values({ id: item.id, payload: item.toJSON() }),
          ),
          ...payload.followRequests.map((request) =>
            tx.insert(feedFollowRequestsSchema).values({ id: request.senderUserId, payload: request.toJSON() }),
          ),
          ...payload.followed.map((user) =>
            user.type === 'PendingFeedUser'
              ? tx.insert(feedPendingUsersSchema).values({ id: user.id, payload: user.toJSON() })
              : tx.insert(feedFollowedUsersSchema).values({ id: user.id, payload: user.toJSON() }),
          ),
          ...payload.followers.map((user) =>
            tx.insert(feedFollowerUsersSchema).values({ id: user.id, payload: user.toJSON() }),
          ),
        ],
        () => dispatch(replaceFeedFromBackup(payload)),
      );
    } catch (error) {
      logger.warn('Failed to restore feed account', { error });
      dispatch(showSnackbar({ text: tolgee.t('feed.import_data.error.message') }));
    } finally {
      importingFeed = false;
      dispatch(feedImportFinished());
    }
  });

  addEffect(deleteFeedAccount, (action, { dispatch, stateAfterReduce, extra: { db, feedIdentityService } }) =>
    changeAccount(async () => {
      try {
        const identity = selectFeedIdentityRemote(stateAfterReduce).unwrapOr(undefined);
        if (identity) {
          const result = await feedIdentityService.deleteFeedIdentityAsync(identity);
          if (result.isError() && result.error.type !== ApiErrorType.NotFound) {
            dispatch(feedApiError({ message: 'Failed to delete account', error: result.error, action }));
            return;
          }
        }

        await writeAtomically(db, clearFeedTables, () => {
          dispatch(clearFeedState());
          dispatch(setShowFeed(false));
          dispatch(feedAccountDeleted());
        });
      } catch (exception) {
        dispatch(
          feedApiError({
            message: 'Failed to delete account',
            error: {
              type: ApiErrorType.Unknown,
              message: exception instanceof Error ? exception.message : String(exception),
              exception,
            },
            action,
          }),
        );
      }
    }),
  );

  addEffect(
    updateFeedIdentity,
    async (
      action,
      { stateAfterReduce, dispatch, getState, extra: { feedIdentityService }, cancelActiveListeners, signal },
    ) => {
      cancelActiveListeners();
      const oldFeedIdentity = selectFeedIdentityRemote(stateAfterReduce);
      if (changingAccount || importingFeed || !oldFeedIdentity.isSuccess()) {
        return;
      }
      dispatch(setIdentity(oldFeedIdentity.map((x) => x.with(action.payload.updates))));
      const feedIdentityRemote = selectFeedIdentityRemote(getState());
      if (!feedIdentityRemote.isSuccess()) {
        dispatch(setIdentity(oldFeedIdentity));
        return;
      }
      const identity = feedIdentityRemote.data;
      // We optimistically updated the identity, so now we can just use its values
      const result = await feedIdentityService.updateFeedIdentityAsync(
        identity.id,
        identity.lookup,
        identity.password,
        identity.aesKey,
        identity.rsaKeyPair,
        identity.name,
        identity.publishBodyweight,
        identity.publishPlan,
        identity.publishWorkouts,
        stateAfterReduce.program.isHydrated ? selectActiveProgram(stateAfterReduce) : undefined,
      );
      if (
        signal.aborted ||
        changingAccount ||
        importingFeed ||
        selectFeedIdentityRemote(getState()) !== feedIdentityRemote
      ) {
        return;
      }

      if (result.isError()) {
        if (result.error.type === ApiErrorType.NotFound) {
          dispatch(
            resetFeedAccount({
              fromUserAction: action.payload.fromUserAction,
              newIdentity: identity,
            }),
          );
        }
        dispatch(
          feedApiError({
            message: 'Failed to update profile',
            error: result.error,
            action,
          }),
        );
        dispatch(setIdentity(oldFeedIdentity));
        return;
      }

      dispatch(setIdentity(RemoteData.success(result.data!)));
    },
  );

  addSharedItemEffects(addEffect);
  addFeedItemEffects(addEffect);
  addInboxEffects(addEffect);
  addFollowingEffects(addEffect);
  addReactionEffects(addEffect);
}

// There was a period of time where we generated bad keys on IOS
// We can remove this code after December 2026
async function fixIosBadRSAKey(
  getState: () => RootState,
  dispatch: Dispatch,
  encryptionService: EncryptionService,
  logger: Logger,
) {
  if (Platform.OS === 'ios') {
    try {
      await selectFeedIdentityRemote(getState())
        .map((identity) =>
          encryptionService.encryptRsaOaepSha256Async(new Uint8Array([1, 2, 3]), identity.rsaKeyPair.publicKey),
        )
        .unwrapOr(Promise.resolve());
    } catch (error) {
      logger.warn('Failed to encrypt with RSA public key, generating a new one', { error });
      const newKeyPair = await encryptionService.generateRsaKeys();
      dispatch(
        updateFeedIdentity({
          updates: {
            rsaKeyPair: newKeyPair,
          },
          fromUserAction: false,
        }),
      );
    }
  }
}
