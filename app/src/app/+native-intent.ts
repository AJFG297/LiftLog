import { isFileUri } from '@/hooks/useIncomingPlanFile';

/**
 * File and content URIs are plan files the OS asked us to open, not routes -
 * `useIncomingPlanFile` imports them. Returning null stops expo-router matching
 * them as a path and landing on the not-found screen.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string | null {
  if (isFileUri(path)) {
    return null;
  }

  // Passing a relative route keeps Expo Router from decoding the query before it parses it.
  return path.replace(/^liftlog:\/\/\/*/i, '/');
}
