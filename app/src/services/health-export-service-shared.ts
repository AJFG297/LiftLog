import { Session } from '@/models/session-models';

export interface HealthExportService {
  canExport(): boolean;
  exportWorkout(workout: Session): Promise<void>;
  requestPermission(): Promise<boolean>;
  deleteWorkout(workoutId: string): Promise<void>;
}

export async function attemptHealthOperations(first: () => Promise<void>, second: () => Promise<void>): Promise<void> {
  let failure: { error: unknown } | undefined;
  try {
    await first();
  } catch (error) {
    failure = { error };
  }
  try {
    await second();
  } catch (error) {
    failure ??= { error };
  }
  if (failure) throw failure.error;
}
