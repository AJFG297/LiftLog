import { importPlanFromUri } from '@/store/program';
import * as Linking from 'expo-linking';
import { useEffect } from 'react';
import { useDispatch } from 'react-redux';

// The initial URL can be returned on every mount, even after its live event was handled.
const receivedFileUris = new Set<string>();

/** True for URIs the OS hands us when opening a file, rather than any navigable link. */
export function isFileUri(url: string): boolean {
  return url.startsWith('file://') || url.startsWith('content://');
}

/**
 * Ingests a `.forzaplan` (or legacy `.liftlogplan`) file the OS handed us - either the URL the app was
 * launched with, or one received while already running. HTTPS app links and the
 * `forza://` scheme are left for expo-router; we only handle file/content URIs.
 */
export function useIncomingPlanFile() {
  const dispatch = useDispatch();
  useEffect(() => {
    let active = true;
    const importFile = (uri: string) => {
      receivedFileUris.add(uri);
      dispatch(importPlanFromUri({ uri }));
    };
    const subscription = Linking.addEventListener('url', ({ url }) => {
      if (isFileUri(url)) importFile(url);
    });
    void Linking.getInitialURL().then(
      (url) => {
        if (active && url && isFileUri(url) && !receivedFileUris.has(url)) importFile(url);
      },
      () => {},
    );

    return () => {
      active = false;
      subscription.remove();
    };
  }, [dispatch]);
}
