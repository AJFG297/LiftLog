import { resolveApiBaseUrl } from '@/services/api-consts';
import { describe, expect, it } from 'vitest';

describe('resolveApiBaseUrl', () => {
  it('uses the configured URL in development and strips whitespace and trailing slashes', () => {
    expect(resolveApiBaseUrl({ envUrl: '  https://api.example.com///  ', isDev: true, platformOs: 'android' })).toBe(
      'https://api.example.com',
    );
  });

  it.each([
    ['android', 'http://10.0.2.2:5264'],
    ['ios', 'http://127.0.0.1:5264'],
  ])('uses the local development backend on %s', (platformOs, expectedUrl) => {
    expect(resolveApiBaseUrl({ envUrl: ' ', isDev: true, platformOs })).toBe(expectedUrl);
  });

  it.each([undefined, '  '])('leaves the production backend unconfigured with env URL %j', (envUrl) => {
    expect(resolveApiBaseUrl({ envUrl, isDev: false, platformOs: 'android' })).toBe('');
  });
});
