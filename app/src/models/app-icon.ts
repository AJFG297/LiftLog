import brandIcons from '../../brand-icons.json';

/**
 * The launcher icon colours the user can pick, in display order. `brand-icons.json` is the source of
 * truth (the asset generator and the Expo config plugin read it, and the native modules mirror it); the keys are
 * restated here so they have literal types, and app-icon.spec.ts checks the two agree.
 */
export const APP_ICON_KEYS = [
  'vermilion',
  'forest',
  'blue',
  'violet',
  'rose',
  'teal',
  'amber',
  'obsidian',
  'paper',
] as const;

export type AppIconKey = (typeof APP_ICON_KEYS)[number];

export interface AppIconVariant {
  key: AppIconKey;
  background: string;
  /** The colour of the F mark drawn on `background`. */
  foreground: string;
  androidAlias: string;
  /** The alternate icon name on iOS; `null` for the primary icon. */
  iosIconName: string | null;
}

export const DEFAULT_APP_ICON: AppIconKey = 'vermilion';

export function isAppIconKey(value: unknown): value is AppIconKey {
  return typeof value === 'string' && (APP_ICON_KEYS as readonly string[]).includes(value);
}

export const APP_ICON_VARIANTS: readonly AppIconVariant[] = brandIcons.variants.map((variant) => {
  if (!isAppIconKey(variant.key)) {
    throw new Error(`brand-icons.json has an unknown app icon key: ${variant.key}`);
  }
  return { ...variant, key: variant.key };
});

export function getAppIconVariant(key: AppIconKey): AppIconVariant {
  const variant = APP_ICON_VARIANTS.find((candidate) => candidate.key === key);
  if (!variant) {
    throw new Error(`No app icon variant for ${key}`);
  }
  return variant;
}

/** The Forza mark's geometry, in a 1024 × 1024 box, as drawn by scripts/generate-brand-assets.mjs. */
export const FORZA_MARK_VIEW_BOX = '0 0 1024 1024';
export const FORZA_MARK_PATHS = [
  'M 346 298 H 716 Q 730 298 725 311 L 690 393 Q 686 404 674 404 H 346 Q 334 404 334 392 V 310 Q 334 298 346 298 Z',
  'M 346 458 H 638 Q 652 458 647 471 L 612 553 Q 608 564 596 564 H 346 Q 334 564 334 552 V 470 Q 334 458 346 458 Z',
] as const;
export const FORZA_MARK_FOOT = { x: 334, y: 618, width: 122, height: 106, rx: 12 } as const;
