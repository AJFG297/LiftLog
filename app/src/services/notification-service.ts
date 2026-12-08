import { RootState } from '@/store';
import { OffsetDateTime } from '@js-joda/core';
import { Dispatch } from '@reduxjs/toolkit';
import {
  AndroidImportance,
  AndroidNotificationVisibility,
  getPermissionsAsync,
  requestPermissionsAsync,
  setNotificationChannelAsync,
  setNotificationHandler,
} from 'expo-notifications';
import { Platform } from 'react-native';

setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

if (Platform.OS === 'android') {
  void setNotificationChannelAsync('workout_channel', {
    name: 'Workout',
    description: 'A persistent notification showing your time throughout the workout',
    importance: AndroidImportance.HIGH,
    enableVibrate: true,
    showBadge: true,
    lockscreenVisibility: AndroidNotificationVisibility.PUBLIC,
    bypassDnd: false,
  });
  void setNotificationChannelAsync('rest_channel', {
    name: 'Rest Notifications',
    description: 'A notification alerting you that your rest is over',
    importance: AndroidImportance.DEFAULT,
    enableVibrate: true,
    showBadge: true,
    lockscreenVisibility: AndroidNotificationVisibility.PUBLIC,
    bypassDnd: false,
  });
}
/**
 * Notification service is used for displaying dumb notifications through expo notifications
 * Only relevant for iOS, android uses richer notifications via WorkoutWorker
 */
export class NotificationService {
  constructor(
    readonly getState: () => RootState,
    readonly dispatch: Dispatch,
  ) {}

  /**
   * Asks for the notification permission when it hasn't been decided yet. Android 13+ drops every
   * notification without it, including the worker's rest timer, and the welcome wizard isn't the only way
   * into the app: restoring a backup on a fresh install skips it.
   */
  async ensurePermission() {
    const { granted, canAskAgain } = await getPermissionsAsync();
    if (!granted && canAskAgain) {
      await requestPermissionsAsync();
    }
  }

  async scheduleNextSetNotification(_time: OffsetDateTime) {}

  async clearSetTimerNotification() {}
}
