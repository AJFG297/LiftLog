import type { ExpoSQLiteDatabase } from 'drizzle-orm/expo-sqlite';
import { sql } from 'drizzle-orm';
import { writeAtomically } from '@/db/helpers';
import { dataMigrationsSchema, workoutsSchema } from '@/db/schema';
import { SET_KIND_RULES, type SetKind } from '@/models/session-models/set-kind';

export const clampWorkoutVolumeDataMigration = 'CLAMP_WORKOUT_VOLUME';

const volumeKinds = (Object.keys(SET_KIND_RULES) as SetKind[]).filter(
  (kind) => SET_KIND_RULES[kind].countsTowardsVolume,
);

/** Repair cached activity volumes while preserving the original set weights. */
export function clampWorkoutVolume(db: ExpoSQLiteDatabase): Promise<void> {
  return writeAtomically(db, (tx) => [
    tx.update(workoutsSchema).set({
      volumeKg: sql`(
          select sum(max(0, s.effective_weight_kg) * s.reps)
          from weighted_set s
          where s.workout_id = workout.id and s.reps is not null and s.kind in ${volumeKinds}
        )`,
    }).where(sql`id in (
        select workout_id from weighted_set
        where effective_weight_kg < 0 and reps > 0 and kind in ${volumeKinds}
      )`),
    tx.insert(dataMigrationsSchema).values({ id: clampWorkoutVolumeDataMigration }).onConflictDoNothing(),
  ]);
}
