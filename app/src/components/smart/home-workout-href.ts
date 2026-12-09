import { LocalDate } from '@js-joda/core';
import { Href } from 'expo-router';

/** Where a history card on Home goes: the past workout's detail screen. */
export function homeWorkoutHref(sessionId: string): Href {
  return `/workout-detail?sessionId=${encodeURIComponent(sessionId)}`;
}

/** History opened on one day, for a calendar day on Home with more than one workout. */
export function historyDayHref(date: LocalDate): Href {
  return `/history?date=${date.toString()}`;
}
