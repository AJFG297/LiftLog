import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import brandIcons from '../../brand-icons.json';
import en from '@/i18n/en.json';
import {
  APP_ICON_KEYS,
  APP_ICON_VARIANTS,
  DEFAULT_APP_ICON,
  FORZA_MARK_PATHS,
  getAppIconVariant,
  isAppIconKey,
} from '@/models/app-icon';
import { ACCENT_PRESETS } from '@/utils/theme-tokens';

const appRoot = resolve(__dirname, '../..');
const read = (path: string) => readFileSync(resolve(appRoot, path), 'utf8');
const alternates = APP_ICON_VARIANTS.filter((variant) => variant.key !== DEFAULT_APP_ICON);

describe('app icon catalog', () => {
  it('lists the typed keys in the order brand-icons.json does, with vermilion as default', () => {
    expect(brandIcons.variants.map((variant) => variant.key)).toEqual([...APP_ICON_KEYS]);
    expect(brandIcons.defaultKey).toBe(DEFAULT_APP_ICON);
    expect(getAppIconVariant(DEFAULT_APP_ICON).iosIconName).toBeNull();
    expect(alternates.every((variant) => variant.iosIconName !== null)).toBe(true);
  });

  it('narrows unknown values', () => {
    expect(isAppIconKey('paper')).toBe(true);
    expect(isAppIconKey('PAPER')).toBe(false);
    expect(isAppIconKey(undefined)).toBe(false);
  });

  it('shares its key and colour with every accent preset', () => {
    for (const preset of ACCENT_PRESETS) {
      expect(getAppIconVariant(preset.key).background.toUpperCase()).toBe(preset.seed.toUpperCase());
    }
  });

  it('has a label for every icon', () => {
    const accentKeys: readonly string[] = ACCENT_PRESETS.map((preset) => preset.key);
    const labels = en as Record<string, string>;
    for (const variant of APP_ICON_VARIANTS) {
      const key = accentKeys.includes(variant.key)
        ? `settings.theme.accent.${variant.key}.label`
        : `settings.theme.app_icon.${variant.key}.label`;
      expect(labels[key], key).toBeTruthy();
    }
  });

  it('matches the Android module alias map, in order', () => {
    const source = read('modules/native-lib/android/src/main/java/expo/modules/nativelib/ForzaAppIconModule.kt');
    const entries = [...source.matchAll(/"(\w+)" to "(\.\w+)"/g)].map((match) => [match[1], match[2]]);
    expect(entries).toEqual(APP_ICON_VARIANTS.map((variant) => [variant.key, variant.androidAlias]));
    expect(source).toContain(`DEFAULT_ICON = "${DEFAULT_APP_ICON}"`);
  });

  it('matches the iOS module icon name map', () => {
    const source = read('modules/native-lib/ios/ForzaAppIconModule.swift');
    const entries = [...source.matchAll(/"(\w+)": (nil|"(\w+)")/g)].map((match) => [match[1], match[3] ?? null]);
    expect(entries).toEqual(APP_ICON_VARIANTS.map((variant) => [variant.key, variant.iosIconName]));
    expect(source).toContain(`defaultIcon = "${DEFAULT_APP_ICON}"`);
  });

  it('draws the same mark as the asset generator', () => {
    const generator = read('scripts/generate-brand-assets.mjs');
    for (const path of FORZA_MARK_PATHS) {
      expect(generator).toContain(path);
    }
  });

  it('has generated assets for every alternate icon', () => {
    const defaultForeground = getAppIconVariant(DEFAULT_APP_ICON).foreground;
    for (const variant of alternates) {
      expect(existsSync(resolve(appRoot, `assets/app-icons/icon-${variant.key}.png`)), variant.key).toBe(true);
      expect(existsSync(resolve(appRoot, `assets/app-icons/icon-${variant.key}-legacy.png`)), variant.key).toBe(true);
      expect(existsSync(resolve(appRoot, `assets/app-icons/icon-foreground-${variant.key}.png`)), variant.key).toBe(
        variant.foreground !== defaultForeground,
      );
    }
  });
});
