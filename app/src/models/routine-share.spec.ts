import { Duration } from '@js-joda/core';
import fc from 'fast-check';
import { deflateSync, strToU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import { SessionBlueprint } from '@/models/blueprint-models';
import { BuiltInPrograms } from '@/models/built-in-programs';
import { parseProgramBlueprintFile } from '@/models/plan-file';
import {
  decodeShareInput,
  encodeShareLink,
  MAX_INFLATED_SHARE_BYTES,
  MAX_QR_LINK_CHARS,
  MAX_SHARE_TOKEN_CHARS,
  SHARE_LINK_PREFIX,
  toShareFile,
} from '@/models/routine-share';
import { toBigNumberJSON, toDurationJSON } from '@/models/storage/versions/latest';
import type { SessionBlueprintJSON } from '@/models/storage/versions/latest/blueprint';
import BigNumber from 'bignumber.js';

const phul = Object.values(BuiltInPrograms).find((program) => program.name === 'PHUL')!;
const upperPower = phul.sessions.find((routine) => routine.name === 'Upper Power')!;
const stripIds = ({ id: _id, exercises, ...routine }: SessionBlueprintJSON) => ({
  ...routine,
  exercises: exercises.map(({ exerciseId: _exerciseId, ...exercise }) => exercise),
});
const wireToken = (wire: unknown) => Buffer.from(deflateSync(strToU8(JSON.stringify(wire)))).toString('base64url');

describe('routine sharing', () => {
  it.each(Object.values(BuiltInPrograms).map((program) => [program.name, program] as const))(
    'round-trips %s as a program and as individual routines',
    (_, program) => {
      const decoded = decodeShareInput(encodeShareLink({ kind: 'program', program }).url);
      if (!decoded.ok || decoded.payload.kind !== 'program') throw new Error('Expected a program');
      expect(decoded.payload.program.name).toBe(program.name);
      expect(decoded.payload.program.sessions.map(stripRoutineIds)).toEqual(
        program.sessions.map((routine) => stripIds(routine.toJSON())),
      );
      for (const routine of program.sessions) {
        const single = decodeShareInput(encodeShareLink({ kind: 'routine', routine }).token);
        if (!single.ok || single.payload.kind !== 'routine') throw new Error('Expected a routine');
        expect(stripRoutineIds(single.payload.routine)).toEqual(stripRoutineIds(routine));
        expect(single.payload.routine.id).toBeUndefined();
        expect(single.payload.routine.exercises.every((exercise) => !exercise.isLinked)).toBe(true);
      }
    },
  );

  it('fits PHUL and Upper Power in scannable links', () => {
    for (const encoded of [
      encodeShareLink({ kind: 'program', program: phul }),
      encodeShareLink({ kind: 'routine', routine: upperPower }),
    ]) {
      expect(encoded.url.length).toBeLessThanOrEqual(MAX_QR_LINK_CHARS);
      expect(encoded.qrSupported).toBe(true);
    }
  });

  it('round-trips non-default sets, warm-up loads, rests, progression, color, notes and links', () => {
    const original = upperPower.toJSON().exercises[0];
    if (original?.type !== 'WeightedExerciseBlueprint') throw new Error('Expected a weighted exercise');
    const twoMinutes = toDurationJSON(Duration.ofMinutes(2));
    const threeMinutes = toDurationJSON(Duration.ofMinutes(3));
    const five = toBigNumberJSON(new BigNumber(5));
    const routine = SessionBlueprint.fromJSON({
      version: 12,
      id: 'local-routine',
      name: 'Élan 🏋️',
      notes: 'Easy start',
      color: 'blue',
      exercises: [
        {
          ...original,
          exerciseId: 'local-movement',
          notes: 'Pause',
          link: 'https://example.com/bench',
          supersetWithNext: true,
          restBetweenSets: { minRest: twoMinutes, maxRest: twoMinutes, failureRest: threeMinutes },
          plannedSets: [
            { reps: { min: 4, max: 6 }, kind: 'working' },
            { reps: { min: 6, max: 6 }, kind: 'failure' },
            { reps: { min: 7, max: 7 }, kind: 'drop' },
            { reps: { min: 8, max: 8 }, kind: 'myo' },
          ],
          progression: [
            {
              axis: 'reps',
              trigger: 'allSetsMetTarget',
              step: toBigNumberJSON(new BigNumber(1)),
              ceiling: five,
              onCeiling: 'reset',
              scope: { type: 'lowestSets', pick: 'middle' },
            },
            { axis: 'load', trigger: 'allSetsMetTarget', step: five, scope: { type: 'allSets' } },
          ],
          warmupSets: [
            { reps: 5, load: { type: 'percent', percent: 50 } },
            { reps: 3, load: { type: 'absolute', weight: { value: five, unit: 'pounds' } } },
            { reps: 2 },
          ],
        },
        {
          type: 'CardioExerciseBlueprint',
          name: 'Row',
          exerciseId: 'local-cardio',
          notes: '',
          link: '',
          sets: [
            {
              target: { type: 'time', value: twoMinutes },
              trackDuration: true,
              trackDistance: true,
              trackResistance: false,
              trackIncline: false,
              trackWeight: false,
              trackSteps: true,
            },
            {
              target: { type: 'distance', value: { value: five, unit: 'kilometre' } },
              trackDuration: true,
              trackDistance: false,
              trackResistance: true,
              trackIncline: true,
              trackWeight: true,
              trackSteps: false,
              restBetweenSets: { minRest: twoMinutes, maxRest: twoMinutes, failureRest: twoMinutes },
            },
          ],
        },
      ],
    });
    const encoded = encodeShareLink({ kind: 'routine', routine });
    expect(encoded.url.startsWith('forza://share?d=')).toBe(true);
    const decoded = decodeShareInput(
      'Here is today’s routine! (' +
        SHARE_LINK_PREFIX +
        '%' +
        encoded.token.charCodeAt(0).toString(16) +
        encoded.token.slice(1) +
        ').',
    );
    if (!decoded.ok || decoded.payload.kind !== 'routine') throw new Error('Expected a routine');
    expect(stripRoutineIds(decoded.payload.routine)).toEqual(stripRoutineIds(routine));

    const legacyDecoded = decodeShareInput(`liftlog://share?d=${encoded.token}`);
    if (!legacyDecoded.ok || legacyDecoded.payload.kind !== 'routine') throw new Error('Expected a routine');
    expect(stripRoutineIds(legacyDecoded.payload.routine)).toEqual(stripRoutineIds(routine));
  });

  it('round-trips arbitrary routine text and preserves all other fields', () => {
    fc.assert(
      fc.property(fc.string(), fc.string(), (name, notes) => {
        const routine = upperPower.with({ name, notes });
        const decoded = decodeShareInput(encodeShareLink({ kind: 'routine', routine }).url);
        return (
          decoded.ok &&
          decoded.payload.kind === 'routine' &&
          decoded.payload.routine.name === name &&
          decoded.payload.routine.notes === notes
        );
      }),
    );
  });

  it('rejects malformed and oversized shares and distinguishes future versions', () => {
    for (const text of [
      '',
      'hello world!',
      'forza://share?d=%zz',
      'A',
      'qq',
      wireToken({ v: 1, k: 'r', r: { name: 'Bad', exercises: null } }),
    ]) {
      expect(decodeShareInput(text)).toMatchObject({ ok: false, failure: 'notAShare' });
    }
    expect(decodeShareInput(wireToken({ v: 2 }))).toMatchObject({ ok: false, failure: 'needsNewerApp' });
    expect(decodeShareInput('A'.repeat(MAX_SHARE_TOKEN_CHARS + 1))).toMatchObject({ ok: false, failure: 'tooLarge' });
    const bomb = wireToken({
      v: 1,
      k: 'r',
      r: { name: 'Huge', notes: 'a'.repeat(MAX_INFLATED_SHARE_BYTES * 16), exercises: [] },
    });
    expect(bomb.length).toBeLessThan(MAX_SHARE_TOKEN_CHARS);
    expect(decodeShareInput(bomb)).toMatchObject({ ok: false, failure: 'tooLarge' });
  });

  it('accepts exactly the inflated size limit', () => {
    const wire = { v: 1, k: 'r', r: { name: 'Big', notes: '', exercises: [] } };
    wire.r.notes = 'a'.repeat(MAX_INFLATED_SHARE_BYTES - JSON.stringify(wire).length);
    expect(decodeShareInput(wireToken(wire))).toMatchObject({ ok: true });
    wire.r.notes += 'a';
    expect(decodeShareInput(wireToken(wire))).toMatchObject({ ok: false, failure: 'tooLarge' });
  });

  it('wraps a routine in a valid plan file with a safe name', () => {
    const routine = upperPower.with({ name: '../ Upper / Power!', id: 'sender-routine' });
    const file = toShareFile({ kind: 'routine', routine });
    expect(file.fileName).toBe('Upper_Power.forzaplan');
    expect(file.mimeType).toBe('application/json');
    const parsed = parseProgramBlueprintFile(file.bytes);
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.blueprint.name).toBe(routine.name);
    expect(parsed.blueprint.sessions[0]?.id).toBeUndefined();
    expect(parsed.blueprint.sessions.map(stripRoutineIds)).toEqual([stripRoutineIds(routine)]);
  });
});

function stripRoutineIds(routine: SessionBlueprint) {
  return stripIds(routine.toJSON());
}
