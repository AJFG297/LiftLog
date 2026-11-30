import { Platform } from 'react-native';
import { normalizeBackendUrl } from '@/models/backend';

export function resolveApiBaseUrl({
  envUrl,
  isDev,
  platformOs,
}: {
  envUrl: string | undefined;
  isDev: boolean;
  platformOs: string;
}): string {
  if (envUrl?.trim()) {
    return normalizeBackendUrl(envUrl);
  }
  if (isDev) {
    return platformOs === 'android' ? 'http://10.0.2.2:5264' : 'http://127.0.0.1:5264';
  }
  return '';
}

export const apiBaseUrl = resolveApiBaseUrl({
  envUrl: process.env.EXPO_PUBLIC_BACKEND_URL,
  isDev: __DEV__,
  platformOs: Platform.OS,
});
