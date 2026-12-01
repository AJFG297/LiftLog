import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { type PropsWithChildren, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import en from '@/i18n/en.json';
import { APP_ICON_KEYS } from '@/models/app-icon';
import { themeTokens, VERMILION } from '@/utils/theme-tokens';

vi.mock('react-native', () => ({
  Platform: { OS: 'android' },
  View: ({ children }: PropsWithChildren) => <div>{children}</div>,
  Pressable: (
    props: PropsWithChildren<{
      accessibilityRole?: string;
      accessibilityLabel?: string;
      accessibilityState?: { checked?: boolean };
      testID?: string;
      onPress?: () => void;
    }>,
  ) => (
    <button
      type="button"
      role={props.accessibilityRole}
      aria-label={props.accessibilityLabel}
      aria-checked={props.accessibilityState?.checked}
      data-testid={props.testID}
      onClick={props.onPress}
    >
      {props.children}
    </button>
  ),
}));

vi.mock('react-native-gesture-handler', () => ({
  FlatList: <T,>(props: {
    data: readonly T[];
    renderItem: (info: { item: T }) => ReactNode;
    keyExtractor: (item: T) => string;
    accessibilityRole?: string;
    accessibilityLabel?: string;
    ListHeaderComponent?: ReactNode;
    ListFooterComponent?: ReactNode;
  }) => (
    <div role={props.accessibilityRole} aria-label={props.accessibilityLabel}>
      {props.ListHeaderComponent}
      {props.data.map((item) => (
        <div key={props.keyExtractor(item)}>{props.renderItem({ item })}</div>
      ))}
      {props.ListFooterComponent}
    </div>
  ),
}));

vi.mock('react-native-svg', () => ({
  default: ({ children }: PropsWithChildren) => <svg>{children}</svg>,
  Path: () => <path />,
  Rect: () => <rect />,
}));

vi.mock('@/components/presentation/foundation/focus-ring', () => ({
  ANIMATION_DURATION: 0,
  default: ({ children }: PropsWithChildren) => <>{children}</>,
}));

vi.mock('@/components/presentation/foundation/touchable-ripple', () => ({
  default: (
    props: PropsWithChildren<{
      accessibilityRole?: string;
      accessibilityLabel?: string;
      accessibilityState?: { selected?: boolean };
      testID?: string;
      onPress?: () => void;
    }>,
  ) => (
    <button
      type="button"
      role={props.accessibilityRole}
      aria-label={props.accessibilityLabel}
      aria-checked={props.accessibilityState?.selected}
      data-testid={props.testID}
      onClick={props.onPress}
    >
      {props.children}
    </button>
  ),
}));

vi.mock('@/components/presentation/foundation/segmented-list', () => ({
  SegmentedGroup: ({ children }: PropsWithChildren) => <section>{children}</section>,
  SegmentListFormElement: (props: { label: string; supportingText?: ReactNode; line2?: ReactNode }) => (
    <div>
      <span>{props.label}</span>
      <span>{props.supportingText}</span>
      {props.line2}
    </div>
  ),
}));

vi.mock('@/components/presentation/foundation/segmented-list-select', () => ({ SegmentedListSelect: () => null }));
vi.mock('@/components/presentation/foundation/segmented-list-switch', () => ({ SegmentedListSwitch: () => null }));
vi.mock('@/components/presentation/foundation/editors/color-picker-dialog', () => ({ default: () => null }));
vi.mock('@/components/presentation/foundation/surface-text', () => ({
  SurfaceText: ({ children }: PropsWithChildren) => <span>{children}</span>,
}));

vi.mock('@tolgee/react', () => ({
  useTranslate: () => ({ t: (key: string) => (en as Record<string, string>)[key] ?? key }),
}));

vi.mock('@/hooks/useAppTheme', () => ({
  canMatchWallpaper: false,
  spacing: { 2: 8, 4: 16, 12: 48 },
  useAppTheme: () => ({ tokens: themeTokens(VERMILION, 'light') }),
}));

import ThemeChooser from '@/components/presentation/foundation/editors/theme-chooser';

function renderChooser(props: { appIconSupported: boolean; onUpdateAppIcon?: () => void }) {
  return render(
    <ThemeChooser
      seed="default"
      trueBlack={false}
      setTrueBlack={vi.fn()}
      onUpdateTheme={vi.fn()}
      themeMode="system"
      setThemeMode={vi.fn()}
      appIcon="forest"
      appIconSupported={props.appIconSupported}
      onUpdateAppIcon={props.onUpdateAppIcon ?? vi.fn()}
    />,
  );
}

afterEach(cleanup);

describe('ThemeChooser app icon row', () => {
  it('offers every icon as a radio, with the current one selected', () => {
    renderChooser({ appIconSupported: true });

    const group = within(screen.getByRole('radiogroup', { name: 'App icon' }));
    const radios = group.getAllByRole('radio');
    const labels = ['Vermilion', 'Forest', 'Blue', 'Violet', 'Rose', 'Teal', 'Amber', 'Obsidian', 'Paper'];
    expect(radios).toEqual(labels.map((name) => group.getByRole('radio', { name })));
    expect(radios).toEqual(APP_ICON_KEYS.map((key) => group.getByTestId(`appIcon-${key}`)));
    expect(group.getAllByRole('radio', { checked: true })).toEqual([group.getByRole('radio', { name: 'Forest' })]);
    expect(screen.getByText('Updates on your home screen when you leave Forza')).toBeTruthy();
  });

  it('is hidden where the icon cannot change', () => {
    renderChooser({ appIconSupported: false });

    expect(screen.queryByRole('radiogroup', { name: 'App icon' })).toBeNull();
    expect(screen.queryByTestId('appIcon-forest')).toBeNull();
  });

  it('reports the picked icon', () => {
    const onUpdateAppIcon = vi.fn();
    renderChooser({ appIconSupported: true, onUpdateAppIcon });

    fireEvent.click(screen.getByTestId('appIcon-obsidian'));

    expect(onUpdateAppIcon).toHaveBeenCalledWith('obsidian');
  });
});
