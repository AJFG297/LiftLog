import { redirectSystemPath } from '@/app/+native-intent';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/store/program', () => ({}));
vi.mock('expo-linking', () => ({}));

describe('redirectSystemPath', () => {
  it.each([
    'file:///plans/training.forzaplan',
    'content://downloads/training.forzaplan',
    'file:///plans/training.liftlogplan',
    'content://downloads/training.liftlogplan',
  ])('leaves the file import hook to handle %s', (path) => {
    expect(redirectSystemPath({ path, initial: true })).toBeNull();
  });

  it.each([
    ['forza://feed/share?id=abc&name=A%20%26%20B%2BC', '/feed/share?id=abc&name=A%20%26%20B%2BC'],
    ['forza://feed/shared-item/abc?k=012ab', '/feed/shared-item/abc?k=012ab'],
    ['FORZA:///session', '/session'],
    ['forza://session', '/session'],
    ['/routines?plan=abc', '/routines?plan=abc'],
  ])('routes %s without decoding the query', (path, expected) => {
    expect(redirectSystemPath({ path, initial: false })).toBe(expected);
  });
});
