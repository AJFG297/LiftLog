import { AppIconSource } from '@/components/presentation/foundation/ms-icon-source';
import type { RootState } from '@/store';
import { TranslationKey } from '@tolgee/react';
import { Href } from 'expo-router';

export interface WhatsNewEntry {
  id: number;
  icon: AppIconSource;
  titleKey: TranslationKey;
  bodyKey: TranslationKey;
  cta?: {
    labelKey: TranslationKey;
    route: Href;
  };
  /** When provided, the entry is only surfaced while this returns true (e.g. hide once adopted). */
  condition?: (state: RootState) => boolean;
}

// Append-only; ids must stay monotonic since the highest id drives the unread state.
// Announce sparingly: only features that need enabling/opt-in, or would warrant a spot in the welcome
// wizard. Skip incremental changes users find along the app's hot paths (e.g. new per-exercise options).
export const whatsNewEntries: WhatsNewEntry[] = [
  {
    id: 1,
    icon: 'heartCheck',
    titleKey: 'whats_new.health_sync.title',
    bodyKey: 'whats_new.health_sync.body',
    cta: {
      labelKey: 'whats_new.health_sync.cta',
      route: '/settings/backup-and-restore',
    },
    condition: (state) => !state.settings.exportToHealthAggregator,
  },
  {
    id: 2,
    icon: 'assignment',
    titleKey: 'whats_new.plan_files.title',
    bodyKey: 'whats_new.plan_files.body',
    cta: {
      labelKey: 'whats_new.plan_files.cta',
      route: '/routines',
    },
  },
  {
    id: 3,
    icon: 'dns',
    titleKey: 'whats_new.backends.title',
    bodyKey: 'whats_new.backends.body',
    cta: {
      labelKey: 'whats_new.backends.cta',
      route: '/settings/backends',
    },
    condition: (state) => state.backends.backends.length === 0,
  },
  {
    id: 4,
    icon: 'speed',
    titleKey: 'whats_new.log_rpe.title',
    bodyKey: 'whats_new.log_rpe.body',
    cta: {
      labelKey: 'whats_new.log_rpe.cta',
      route: '/settings/app-configuration',
    },
    condition: (state) => !state.settings.logRpe,
  },
  {
    id: 5,
    icon: 'assignment',
    titleKey: 'whats_new.adaptive.title',
    bodyKey: 'whats_new.adaptive.body',
    cta: { labelKey: 'whats_new.adaptive.cta', route: '/routines' },
    condition: (state) =>
      !Object.values(state.program.savedPrograms).some((plan) =>
        plan.sessions.some((routine) =>
          routine.exercises.some((e) => e.type === 'WeightedExerciseBlueprint' && e.adaptiveProgression),
        ),
      ),
  },
];

export const latestWhatsNewId = whatsNewEntries.reduce((max, entry) => Math.max(max, entry.id), 0);
