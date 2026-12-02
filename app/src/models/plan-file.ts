import { ProgramBlueprint } from '@/models/blueprint-models';
import type { AnyVersionProgramBlueprintJSON } from '@/models/storage/versions/any';
import { programBlueprintMigrations } from '@/models/storage/versions/migrations';
import { UnsupportedVersionError } from '@/models/storage/versions/migrations/migrator';
import { validateLatestProgramBlueprint } from '@/models/storage/versions/latest/validate-blueprint';
import { fromJsonBytes, toJsonBytes } from '@/services/encryption-service';

export const PLAN_FILE_EXTENSION = 'forzaplan';
export const PLAN_FILE_MIME = 'application/json';

/**
 * Why a plan file could not be imported. `needsNewerApp` is the one case that is
 * the app's fault rather than the file's: the plan is well formed, but written in
 * a format only a later release understands.
 */
export type PlanFileFailure = 'notAPlan' | 'needsNewerApp';

export type ParsedPlanFile =
  | { ok: true; blueprint: ProgramBlueprint }
  /** `error` is diagnostic detail for the log, never for the user. */
  | { ok: false; failure: PlanFileFailure; error: string };

export function planFileName(name: string): string {
  const cleaned = name.replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '');
  const fileStem = Array.from(cleaned).slice(0, 60).join('');
  return `${fileStem || 'plan'}.${PLAN_FILE_EXTENSION}`;
}

export function serializeProgramBlueprint(blueprint: ProgramBlueprint): Uint8Array {
  return toJsonBytes(blueprint.toJSON());
}

/**
 * Parses the bytes of a `.forzaplan` (or legacy `.liftlogplan`) file into a {@link ProgramBlueprint}.
 * Any historical version is upgraded to the latest before it is validated
 * against the latest schema - validation is the final trust gate.
 */
export function parseProgramBlueprintFile(bytes: Uint8Array): ParsedPlanFile {
  let parsed: unknown;
  try {
    parsed = fromJsonBytes(bytes);
  } catch {
    return { ok: false, failure: 'notAPlan', error: 'The file is not valid JSON.' };
  }

  if (typeof parsed !== 'object' || parsed === null) {
    return { ok: false, failure: 'notAPlan', error: 'The file is not a workout plan.' };
  }

  let migrated: unknown;
  try {
    migrated = programBlueprintMigrations.migrate(parsed as AnyVersionProgramBlueprintJSON);
  } catch (e) {
    if (e instanceof UnsupportedVersionError) {
      return { ok: false, failure: 'needsNewerApp', error: e.message };
    }
    return { ok: false, failure: 'notAPlan', error: `The file is not a recognised workout plan: ${String(e)}` };
  }

  const validation = validateLatestProgramBlueprint(migrated);
  if (!validation.ok) {
    return { ok: false, failure: 'notAPlan', error: validation.error };
  }

  return { ok: true, blueprint: ProgramBlueprint.fromJSON(validation.value) };
}
