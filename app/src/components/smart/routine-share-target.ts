import type { SharePayload } from '@/models/routine-share';
import { uuid } from '@/utils/uuid';
import type { Href } from 'expo-router';

let target: { id: string; payload: SharePayload } | undefined;

export function setRoutineShareTarget(payload: SharePayload): Href {
  const id = uuid();
  target = { id, payload };
  return { pathname: '/share-routine', params: { id } };
}

export function getRoutineShareTarget(id: string | undefined): SharePayload | undefined {
  return target?.id === id ? target?.payload : undefined;
}

export function clearRoutineShareTarget(id: string | undefined) {
  if (target?.id === id) {
    target = undefined;
  }
}
