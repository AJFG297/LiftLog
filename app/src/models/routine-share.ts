import { LocalDate } from '@js-joda/core';
import { deflateSync, Inflate, strToU8 } from 'fflate';
import { ProgramBlueprint, SessionBlueprint } from '@/models/blueprint-models';
import { PLAN_FILE_MIME, planFileName, serializeProgramBlueprint } from '@/models/plan-file';
import { APP_SCHEME } from '@/utils/app-links';
import type {
  CardioExerciseBlueprintJSON,
  CardioExerciseSetBlueprintJSON,
  ExerciseBlueprintJSON,
  PlannedSetJSON,
  ProgramBlueprintJSON,
  RestJSON,
  SessionBlueprintJSON,
  WeightedExerciseBlueprintJSON,
} from '@/models/storage/versions/latest/blueprint';
import { toLocalDateJSON } from '@/models/storage/versions/latest';
import { validateLatestProgramBlueprint } from '@/models/storage/versions/latest/validate-blueprint';

export type SharePayload =
  | { kind: 'routine'; routine: SessionBlueprint }
  | { kind: 'program'; program: ProgramBlueprint };

export type ShareDecodeFailure = 'notAShare' | 'needsNewerApp' | 'tooLarge';

export type DecodedShare =
  | { ok: true; payload: SharePayload }
  | { ok: false; failure: ShareDecodeFailure; error: string };

export const SHARE_PAYLOAD_VERSION = 1;
export const SHARE_LINK_PREFIX = `${APP_SCHEME}://share?d=`;
export const MAX_QR_LINK_CHARS = 1200;
export const MAX_SHARE_TOKEN_CHARS = 16_384;
export const MAX_INFLATED_SHARE_BYTES = 256 * 1024;

type CompactRest = Pick<RestJSON, 'minRest'> & Partial<RestJSON>;
type CompactSet = Pick<PlannedSetJSON, 'reps'> & Partial<PlannedSetJSON>;
type CompactExercise =
  | (Pick<CardioExerciseBlueprintJSON, 'name'> &
      Partial<Pick<CardioExerciseBlueprintJSON, 'notes' | 'link'>> & {
        type: 'c';
        sets: (Omit<CardioExerciseSetBlueprintJSON, 'restBetweenSets'> & { restBetweenSets?: CompactRest })[];
      })
  | (Pick<WeightedExerciseBlueprintJSON, 'name'> &
      Partial<
        Pick<
          WeightedExerciseBlueprintJSON,
          'notes' | 'link' | 'progression' | 'warmupSets' | 'resistance' | 'supersetWithNext'
        >
      > & {
        type: 'w';
        plannedSets: CompactSet[];
        restBetweenSets: CompactRest;
      });

type CompactSession = Pick<SessionBlueprintJSON, 'name' | 'color'> & {
  notes?: string;
  exercises: CompactExercise[];
};
type CompactProgram = Pick<ProgramBlueprintJSON, 'name'> & { sessions: CompactSession[] };
type CompactShare =
  | { v: typeof SHARE_PAYLOAD_VERSION; k: 'r'; r: CompactSession }
  | { v: typeof SHARE_PAYLOAD_VERSION; k: 'p'; p: CompactProgram };

function compactRest({ minRest, maxRest, failureRest }: RestJSON): CompactRest {
  return {
    minRest,
    maxRest: maxRest === minRest ? undefined : maxRest,
    failureRest: failureRest === minRest ? undefined : failureRest,
  };
}

function compactExercise(exercise: ExerciseBlueprintJSON): CompactExercise {
  const common = { name: exercise.name, notes: exercise.notes || undefined, link: exercise.link || undefined };
  if (exercise.type === 'CardioExerciseBlueprint') {
    return {
      ...common,
      type: 'c',
      sets: exercise.sets.map(({ restBetweenSets, ...set }) => ({
        ...set,
        restBetweenSets: restBetweenSets && compactRest(restBetweenSets),
      })),
    };
  }
  return {
    ...common,
    type: 'w',
    plannedSets: exercise.plannedSets.map(({ reps, kind }) => ({ reps, kind: kind === 'working' ? undefined : kind })),
    restBetweenSets: compactRest(exercise.restBetweenSets),
    supersetWithNext: exercise.supersetWithNext || undefined,
    resistance: exercise.resistance === 'external' ? undefined : exercise.resistance,
    progression: exercise.progression.length ? exercise.progression : undefined,
    warmupSets: exercise.warmupSets.length ? exercise.warmupSets : undefined,
  };
}

function compactSession(session: SessionBlueprint): CompactSession {
  const { name, color, notes, exercises } = session.toJSON();
  return { name, color, notes: notes || undefined, exercises: exercises.map(compactExercise) };
}

function toToken(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64').replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

export function encodeShareLink(payload: SharePayload): { url: string; token: string; qrSupported: boolean } {
  const wire: CompactShare =
    payload.kind === 'routine'
      ? { v: SHARE_PAYLOAD_VERSION, k: 'r', r: compactSession(payload.routine) }
      : {
          v: SHARE_PAYLOAD_VERSION,
          k: 'p',
          p: {
            name: payload.program.name,
            sessions: payload.program.sessions.map(compactSession),
          },
        };
  const bytes = strToU8(JSON.stringify(wire));
  const token = toToken(deflateSync(bytes, { level: 9 }));
  const url = SHARE_LINK_PREFIX + token;
  return { url, token, qrSupported: url.length <= MAX_QR_LINK_CHARS && bytes.length <= MAX_INFLATED_SHARE_BYTES };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function mapArray(value: unknown, map: (value: unknown) => unknown): unknown {
  return Array.isArray(value) ? value.map(map) : value;
}

function expandRest(value: unknown): unknown {
  if (!isObject(value)) {
    return value;
  }
  return { maxRest: value.minRest, failureRest: value.minRest, ...value };
}

function expandExercise(value: unknown): unknown {
  if (!isObject(value)) {
    return value;
  }
  const { exerciseId: _exerciseId, ...exercise } = value;
  const common = { notes: '', link: '', ...exercise };
  switch (exercise.type) {
    case 'w':
      return {
        resistance: 'external',
        supersetWithNext: false,
        progression: [],
        warmupSets: [],
        ...common,
        type: 'WeightedExerciseBlueprint',
        restBetweenSets: expandRest(exercise.restBetweenSets),
        plannedSets: mapArray(exercise.plannedSets, (set) => (isObject(set) ? { kind: 'working', ...set } : set)),
      };
    case 'c':
      return {
        ...common,
        type: 'CardioExerciseBlueprint',
        sets: mapArray(exercise.sets, (set) =>
          isObject(set) ? { ...set, restBetweenSets: expandRest(set.restBetweenSets) } : set,
        ),
      };
    default:
      return null;
  }
}

function expandSession(value: unknown): unknown {
  if (!isObject(value)) {
    return value;
  }
  const { id: _id, ...session } = value;
  return { notes: '', ...session, version: 11, exercises: mapArray(session.exercises, expandExercise) };
}

class ShareTooLarge extends Error {}

function inflateShare(bytes: Uint8Array): unknown {
  const output = new Uint8Array(MAX_INFLATED_SHARE_BYTES);
  let length = 0;
  const inflate = new Inflate((chunk) => {
    if (length + chunk.length > output.length) {
      throw new ShareTooLarge('The inflated share exceeds the size limit.');
    }
    output.set(chunk, length);
    length += chunk.length;
  });
  // fflate calls back once per push. Small compressed chunks bound the
  // transient output allocation even when the input is mostly backreferences.
  const chunkSize = 128;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const end = offset + chunkSize;
    inflate.push(bytes.subarray(offset, end), end >= bytes.length);
  }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(output.subarray(0, length)));
}

export function decodeShareInput(raw: string): DecodedShare {
  try {
    const trimmed = raw.trim();
    const embedded = /(?:forza|liftlog):\/\/share\?d=([%\w-]*)/i.exec(trimmed);
    const encoded = embedded?.[1] ?? trimmed;
    // Each URL-encoded ASCII character occupies at most three input characters.
    if (encoded.length > MAX_SHARE_TOKEN_CHARS * (embedded ? 3 : 1)) {
      throw new ShareTooLarge('The share token exceeds the size limit.');
    }
    const token = embedded ? decodeURIComponent(encoded) : encoded;
    if (token.length > MAX_SHARE_TOKEN_CHARS) {
      throw new ShareTooLarge('The share token exceeds the size limit.');
    }
    if (!/^[A-Za-z0-9_-]+$/.test(token) || token.length % 4 === 1) {
      return { ok: false, failure: 'notAShare', error: 'Expected a base64url share token.' };
    }
    const compressed = Buffer.from(token.replaceAll('-', '+').replaceAll('_', '/'), 'base64');
    if (toToken(compressed) !== token) {
      return { ok: false, failure: 'notAShare', error: 'The share token is not canonical base64url.' };
    }
    const wire = inflateShare(compressed);
    if (isObject(wire) && typeof wire.v === 'number' && wire.v > SHARE_PAYLOAD_VERSION) {
      return { ok: false, failure: 'needsNewerApp', error: 'Unsupported share version.' };
    }
    if (!isObject(wire) || wire.v !== SHARE_PAYLOAD_VERSION) {
      return { ok: false, failure: 'notAShare', error: 'Unrecognized share format.' };
    }
    const program = wire.k === 'r' && isObject(wire.r) ? { name: wire.r.name, sessions: [wire.r] } : wire.p;
    if ((wire.k !== 'r' && wire.k !== 'p') || (wire.k === 'r' && !isObject(wire.r)) || !isObject(program)) {
      return { ok: false, failure: 'notAShare', error: 'Unrecognized share contents.' };
    }
    const validation = validateLatestProgramBlueprint({
      version: 3 satisfies ProgramBlueprintJSON['version'],
      name: program.name,
      sessions: mapArray(program.sessions, expandSession),
      lastEdited: toLocalDateJSON(LocalDate.now()),
    });
    if (!validation.ok) {
      return { ok: false, failure: 'notAShare', error: validation.error };
    }
    if (wire.k === 'r') {
      const [routine] = validation.value.sessions;
      return { ok: true, payload: { kind: 'routine', routine: SessionBlueprint.fromJSON(routine!) } };
    }
    return { ok: true, payload: { kind: 'program', program: ProgramBlueprint.fromJSON(validation.value) } };
  } catch (error) {
    return { ok: false, failure: error instanceof ShareTooLarge ? 'tooLarge' : 'notAShare', error: String(error) };
  }
}

export function toShareFile(payload: SharePayload): { fileName: string; bytes: Uint8Array; mimeType: string } {
  const program =
    payload.kind === 'program'
      ? payload.program
      : new ProgramBlueprint(payload.routine.name, [payload.routine], LocalDate.now());
  return {
    fileName: planFileName(program.name),
    bytes: serializeProgramBlueprint(
      program.with({
        sessions: program.sessions.map(
          ({ name, exercises, notes, color }) => new SessionBlueprint(name, exercises, notes, color),
        ),
      }),
    ),
    mimeType: PLAN_FILE_MIME,
  };
}
