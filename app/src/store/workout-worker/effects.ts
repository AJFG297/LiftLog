import { setRestNotifications, setRestTimersEnabled } from '@/store/settings';
import {
  deleteStoredSession,
  putStoredSession,
  selectActiveSession,
  setActiveSessionId,
  setIsHydrated as setStoredSessionsIsHydrated,
  setActiveSession,
  updateStoredSession,
} from '@/store/stored-sessions';
import { AddEffectFn } from '@/store/store';
import type { Services } from '@/services';
import {
  activeSessionUpdated,
  broadcastWorkoutEvent,
  clearSetTimerNotification,
  notifySetTimer,
} from '@/store/workout-worker';
import { workoutUpdatedEvent } from '@/store/workout-worker/helpers';
import { ACTIVE_REST_TIMER_KEY, decodeRestTimer, encodeRestTimer } from '@/store/workout-worker/rest-timer-storage';
import { OffsetDateTime } from '@js-joda/core';

/** Anything that can change which session is active, or what is in it. */
const sessionMutations = [
  setActiveSessionId,
  putStoredSession,
  updateStoredSession,
  deleteStoredSession,
  setActiveSession,
];

export function applyWorkoutWorkerEffects(addEffect: AddEffectFn) {
  addEffect(sessionMutations, (_, { stateBeforeReduce, stateAfterReduce, dispatch }) => {
    const before = selectActiveSession(stateBeforeReduce);
    const after = selectActiveSession(stateAfterReduce);
    if (before !== after) {
      dispatch(activeSessionUpdated({ before, after }));
    }
  });

  addEffect(activeSessionUpdated, (action, { dispatch, getState }) => {
    const previousValue = action.payload.before;
    const currentValue = action.payload.after;
    const { restTimersEnabled } = getState().settings;
    if (!previousValue && currentValue) {
      dispatch(broadcastWorkoutEvent({ type: 'WorkoutStartedEvent' }));
    }
    const previousEndTime = previousValue?.restTimerEndTime;
    const currentEndTime = currentValue?.restTimerEndTime;
    const restTimerEndTimeChanged = previousEndTime
      ? !previousEndTime.isEqual(currentEndTime ?? OffsetDateTime.MAX)
      : currentEndTime !== undefined;
    if (restTimerEndTimeChanged) {
      dispatch(notifySetTimer());
    }
    if (currentValue) {
      dispatch(broadcastWorkoutEvent(workoutUpdatedEvent(currentValue, restTimersEnabled)));
    }
    if (previousValue && !currentValue) {
      dispatch(clearSetTimerNotification());
      dispatch(broadcastWorkoutEvent({ type: 'WorkoutEndedEvent' }));
    }
  });

  // The rest timer notification needs the notification permission, which only the welcome wizard used to
  // ask for. Ask when a workout starts or the setting is switched on, so installs that skipped the wizard
  // (a backup restore marks it done) still get the prompt once.
  addEffect(activeSessionUpdated, async (action, { getState, extra: { notificationService, logger } }) => {
    if (action.payload.before || !action.payload.after || !getState().settings.restNotifications) {
      return;
    }
    await ensureNotificationPermission(notificationService, logger);
  });

  addEffect(setRestNotifications, async (action, { extra: { notificationService, logger } }) => {
    if (action.payload) {
      await ensureNotificationPermission(notificationService, logger);
    }
  });

  addEffect(setRestTimersEnabled, (action, { dispatch, getState }) => {
    dispatch(notifySetTimer());
    const activeSession = selectActiveSession(getState());
    if (activeSession) {
      dispatch(broadcastWorkoutEvent(workoutUpdatedEvent(activeSession, action.payload)));
    }
  });

  // The rest timer isn't stored with the workout, so it is mirrored to its own key to survive a relaunch.
  addEffect(activeSessionUpdated, async (action, { stateAfterReduce, extra: { keyValueStore } }) => {
    // Hydration sets the active workout before its timer is read back; writing then would erase it.
    if (!stateAfterReduce.storedSessions.isHydrated) {
      return;
    }
    const { before, after } = action.payload;
    const timer = after?.restTimer;
    if (before?.id === after?.id && (timer ? timer.equals(before?.restTimer) : !before?.restTimer)) {
      return;
    }
    if (after && timer) {
      await keyValueStore.setItem(ACTIVE_REST_TIMER_KEY, encodeRestTimer(after.id, timer));
    } else {
      await keyValueStore.removeItem(ACTIVE_REST_TIMER_KEY);
    }
  });

  addEffect(setStoredSessionsIsHydrated, async (action, { getState, dispatch, extra: { keyValueStore } }) => {
    const session = selectActiveSession(getState());
    if (!action.payload || !session || session.restTimer) {
      return;
    }
    const timer = decodeRestTimer(await keyValueStore.getItem(ACTIVE_REST_TIMER_KEY), session.id);
    if (timer) {
      dispatch(
        updateStoredSession({
          sessionId: session.id,
          update: (s) => (s.restTimer ? s : s.with({ restTimer: timer })),
        }),
      );
    }
  });

  addEffect(broadcastWorkoutEvent, (action, { extra: { workoutWorkerService } }) => {
    workoutWorkerService.broadcast(action.payload);
  });

  addEffect(clearSetTimerNotification, async (_, { extra: { notificationService } }) => {
    await notificationService.clearSetTimerNotification();
  });

  addEffect(notifySetTimer, async (_, { extra: { notificationService }, getState }) => {
    await notificationService.clearSetTimerNotification();
    const state = getState();
    const { restNotifications, restTimersEnabled } = state.settings;
    if (!restNotifications || !restTimersEnabled) {
      return;
    }
    const restTimerEndTime = selectActiveSession(state)?.restTimerEndTime;
    if (restTimerEndTime && restTimerEndTime.isAfter(OffsetDateTime.now())) {
      await notificationService.scheduleNextSetNotification(restTimerEndTime);
    }
  });
}

async function ensureNotificationPermission(
  notificationService: Services['notificationService'],
  logger: Services['logger'],
) {
  try {
    await notificationService.ensurePermission();
  } catch (error) {
    logger.error('Failed to request the notification permission', error);
  }
}
