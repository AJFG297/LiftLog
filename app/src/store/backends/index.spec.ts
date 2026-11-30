import { describe, it, expect, vi } from 'vitest';
import { Backend, builtInBackendId } from '@/models/backend';
import {
  builtInBackend,
  createBuiltInBackend,
  resolveBackendForFeature,
  selectAllBackends,
  selectBackendForFeature,
} from '@/store/backends';

import { settingsReducer } from '@/store/settings';

vi.mock('@/services/api-consts', async (importOriginal) => {
  const { resolveApiBaseUrl } = await importOriginal<typeof import('@/services/api-consts')>();
  return { apiBaseUrl: resolveApiBaseUrl({ envUrl: undefined, isDev: false, platformOs: 'android' }) };
});

const selfHosted: Backend = {
  id: 'self',
  name: 'Home server',
  url: 'https://forza.example.com',
  kind: 'liftlog',
  headers: [{ name: 'X-Api-Key', value: 'secret' }],
};

const bareBackupServer: Backend = {
  id: 'bare',
  name: 'Lambda',
  url: 'https://example.com/some/path',
  kind: 'backupEndpoint',
  headers: [],
};

type SelectorState = Parameters<typeof selectBackendForFeature>[0];

function stateWith(overrides: Partial<SelectorState['backends']> = {}): SelectorState {
  return {
    backends: { backends: [], assignments: {}, isHydrated: true, ...overrides },
    settings: { ...settingsReducer(undefined, { type: 'test/init' }), proToken: 'hi' },
  };
}

describe('selectResolvedBackend', () => {
  it('refuses to resolve before the slice is hydrated', () => {
    const state = stateWith({ isHydrated: false, assignments: { backup: 'self' }, backends: [selfHosted] });

    expect(selectBackendForFeature(state, 'backup')).toBeUndefined();
    expect(selectBackendForFeature(state, 'feed')).toBeUndefined();
  });

  // Nothing is implied by a missing assignment - `seedBackendAssignments` writes the rows that put
  // feed and the AI planner on ours, so an unassigned feature genuinely has nowhere to go.
  it('leaves every feature unresolved until it is assigned', () => {
    const state = stateWith();

    expect(selectBackendForFeature(state, 'feed')).toBeUndefined();
    expect(selectBackendForFeature(state, 'aiPlanner')).toBeUndefined();
    expect(selectBackendForFeature(state, 'backup')).toBeUndefined();
  });

  it('leaves saved built-in assignments unresolved when production has no backend URL', () => {
    const state = stateWith({ assignments: { feed: builtInBackendId, aiPlanner: builtInBackendId } });

    expect(builtInBackend).toBeUndefined();
    expect(createBuiltInBackend('invalid')).toBeUndefined();
    expect(selectAllBackends(state)).toEqual([]);
    expect(selectBackendForFeature(state, 'feed')).toBeUndefined();
    expect(selectBackendForFeature(state, 'aiPlanner')).toBeUndefined();
  });

  it('uses the configured Forza backend for feed and AI, and refuses backup', () => {
    const backend = createBuiltInBackend('https://api.example.com');
    if (!backend) {
      throw new Error('Expected a built-in backend for a valid URL');
    }
    const state = {
      allBackends: [backend],
      assignments: { feed: builtInBackendId, aiPlanner: builtInBackendId, backup: builtInBackendId },
      isHydrated: true,
      proToken: 'hi',
    };

    expect(resolveBackendForFeature({ ...state, feature: 'feed' })).toMatchObject({
      backend: { id: builtInBackendId, name: 'Forza' },
      url: 'https://api.example.com',
      isBuiltIn: true,
      headers: {},
    });
    expect(resolveBackendForFeature({ ...state, feature: 'aiPlanner' })).toMatchObject({
      backend: { id: builtInBackendId, name: 'Forza' },
      headers: { Authorization: 'Bearer RevenueCat hi' },
      requiresPro: false,
    });
    expect(resolveBackendForFeature({ ...state, proToken: undefined, feature: 'aiPlanner' })?.requiresPro).toBe(true);
    expect(resolveBackendForFeature({ ...state, feature: 'backup' })).toBeUndefined();
  });

  it('will not use an incomplete assigned backend', () => {
    const state = stateWith({ assignments: { feed: 'self' }, backends: [{ ...selfHosted, url: '' }] });

    expect(selectBackendForFeature(state, 'feed')).toBeUndefined();
  });

  it('carries the backend headers through', () => {
    const state = stateWith({ backends: [selfHosted], assignments: { feed: 'self' } });

    expect(selectBackendForFeature(state, 'feed')?.headers).toEqual({ 'X-Api-Key': 'secret' });
  });

  it('keeps the pro token off a self-hosted planner', () => {
    const state = stateWith({ backends: [selfHosted], assignments: { aiPlanner: 'self' } });

    expect(selectBackendForFeature(state, 'aiPlanner')?.headers).toEqual({ 'X-Api-Key': 'secret' });
  });

  it('resolves nothing when an assignment dangles', () => {
    const state = stateWith({ backends: [], assignments: { feed: 'deleted-backend' } });

    expect(selectBackendForFeature(state, 'feed')).toBeUndefined();
  });

  it('will not serve the feed from a backup-only endpoint', () => {
    const state = stateWith({ backends: [bareBackupServer], assignments: { feed: 'bare' } });

    expect(selectBackendForFeature(state, 'feed')).toBeUndefined();
    expect(
      selectBackendForFeature(stateWith({ backends: [bareBackupServer], assignments: { backup: 'bare' } }), 'backup')
        ?.backend.id,
    ).toBe('bare');
  });
});
