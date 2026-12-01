import { describe, expect, it } from 'vitest';
import brandIcons from '../brand-icons.json';
import withAppIconVariants from './app-icon-variants.js';

const applyIconAliases = (withAppIconVariants as unknown as { applyIconAliases: (manifest: Manifest) => Manifest })
  .applyIconAliases;

type Attrs = { $: Record<string, string> };
type IntentFilter = { action?: Attrs[]; category?: Attrs[]; data?: Attrs[] };
type Component = Attrs & { 'intent-filter'?: IntentFilter[] };
type Manifest = { manifest: { application: { activity: Component[]; 'activity-alias'?: Component[] }[] } };

const named = (name: string): Attrs => ({ $: { 'android:name': name } });

// The shape prebuild gives MainActivity before this plugin runs: the launcher filter plus deep links,
// file opens and the Health Connect rationale.
function prebuildManifest(): Manifest {
  return {
    manifest: {
      application: [
        {
          activity: [
            {
              $: { 'android:name': '.MainActivity', 'android:exported': 'true', 'android:launchMode': 'singleTask' },
              'intent-filter': [
                {
                  action: [named('android.intent.action.MAIN')],
                  category: [named('android.intent.category.LAUNCHER')],
                },
                {
                  action: [named('android.intent.action.VIEW')],
                  category: [named('android.intent.category.DEFAULT'), named('android.intent.category.BROWSABLE')],
                  data: [{ $: { 'android:scheme': 'liftlog' } }, { $: { 'android:scheme': 'exp+liftlog' } }],
                },
                {
                  action: [named('android.intent.action.VIEW')],
                  category: [named('android.intent.category.DEFAULT')],
                  data: [{ $: { 'android:scheme': 'content', 'android:pathPattern': '.*\\.liftlogplan' } }],
                },
                { action: [named('androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE')] },
              ],
            },
          ],
          'activity-alias': [
            {
              $: { 'android:name': 'ViewPermissionUsageActivity', 'android:targetActivity': '.MainActivity' },
              'intent-filter': [{ action: [named('android.intent.action.VIEW_PERMISSION_USAGE')] }],
            },
          ],
        },
      ],
    },
  };
}

const isLauncher = (filter: IntentFilter) =>
  !!filter.action?.some((a) => a.$['android:name'] === 'android.intent.action.MAIN') &&
  !!filter.category?.some((c) => c.$['android:name'] === 'android.intent.category.LAUNCHER');

describe('app-icon-variants manifest transform', () => {
  it('moves the launcher entry off MainActivity and keeps its other filters', () => {
    const before = prebuildManifest();
    const otherFilters = before.manifest.application[0]!.activity[0]!['intent-filter']!.slice(1);
    const mainActivity = applyIconAliases(before).manifest.application[0]!.activity[0]!;

    expect(mainActivity.$['android:exported']).toBe('true');
    expect(mainActivity['intent-filter']!.some(isLauncher)).toBe(false);
    expect(mainActivity['intent-filter']).toEqual(otherFilters);
  });

  it('adds one launcher alias per icon with only the default enabled', () => {
    const aliases = applyIconAliases(prebuildManifest()).manifest.application[0]!['activity-alias']!;
    const iconAliases = aliases.filter((alias) => alias.$['android:name']!.startsWith('.MainActivityIcon'));

    expect(iconAliases.map((alias) => alias.$['android:name'])).toEqual(
      brandIcons.variants.map((variant) => variant.androidAlias),
    );
    expect(
      iconAliases.filter((alias) => alias.$['android:enabled'] === 'true').map((a) => a.$['android:name']),
    ).toEqual(['.MainActivityIconVermilion']);
    for (const alias of iconAliases) {
      expect(alias.$['android:targetActivity']).toBe('.MainActivity');
      expect(alias.$['android:exported']).toBe('true');
      expect(alias['intent-filter']!.some(isLauncher)).toBe(true);
    }
    expect(iconAliases[0]!.$['android:icon']).toBe('@mipmap/ic_launcher');
    expect(iconAliases.at(-1)!.$['android:icon']).toBe('@mipmap/ic_launcher_paper');
    expect(iconAliases.at(-1)!.$['android:roundIcon']).toBe('@mipmap/ic_launcher_paper_round');
  });

  it('keeps aliases it does not own', () => {
    const aliases = applyIconAliases(prebuildManifest()).manifest.application[0]!['activity-alias']!;
    expect(aliases.map((alias) => alias.$['android:name'])).toContain('ViewPermissionUsageActivity');
  });

  it('is idempotent', () => {
    const once = applyIconAliases(prebuildManifest());
    const snapshot = JSON.parse(JSON.stringify(once)) as Manifest;
    expect(applyIconAliases(once)).toEqual(snapshot);
  });
});
