import type { SessionBlueprint } from '@/models/blueprint-models';
import { BuiltInPrograms } from '@/models/built-in-programs';
import { decodeShareInput, encodeShareLink, type SharePayload } from '@/models/routine-share';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { encodeQrMatrix } from './qr-code';

// Model 2 byte-mode reference matrices generated with Project Nayuki's Python encoder,
// with ECC boosting disabled. Whole-matrix hashes cover padding, block interleaving,
// both BCH fields, masking, remainder bits and the selected mask.
const fixtures = [
  [1, 'L', 1, 'f2cc09ed9c5532935a95186b27b1b785f94370728f384755c838252d98103cf6'],
  [18, 'L', 2, 'aed875903537846478c90db3eab737f025fd777c0e2c462712387517d2baaee4'],
  [140, 'L', 7, 'e4c60d4643e41e0cf2abff060b3f9947355e12bde37266a52fc5c0aeb409bc74'],
  [410, 'L', 13, 'ef519ac99fd5eb5d121651775356cd6de3786a465e4fc7bb08cfdda4fc5e6f09'],
  [640, 'L', 17, '91049e4e42c0f2a5afb947c2333af65cfa90616330f8c251c75e8d0a10097ae2'],
  [1200, 'L', 25, '0a74c0062d7c01cc3b3dd676f408cbfdf0c93223d202c925f56843bc9dd608c5'],
  [2953, 'L', 40, 'e7ed77c607aab9469d3a02d7ccf875ae91c3fc8508e75241762f52de42d3c06e'],
  [60, 'M', 4, 'f420c8441cbfb44bf1dfb809d1620b396b5de41e8e177d10972135811cc68d0e'],
  [60, 'Q', 5, '049de21347989a6ed6e7adab487ad187311f2e196db9744b07dbdf045b184533'],
  [60, 'H', 7, 'e08eb4ce969765a518262b5bf2960706cecda51fd5b1dd2b3499e905ded1f2e0'],
] as const;

describe('QR Model 2 byte mode', () => {
  it.each(fixtures)('matches the reference matrix for %i bytes at ECC %s (v%i)', (length, ecc, version, hash) => {
    const text = Array.from({ length }, (_, i) => String.fromCharCode(33 + ((i * 23) % 90))).join('');
    const qr = encodeQrMatrix(text, ecc);
    expect(qr.version).toBe(version);
    expect(qr.size).toBe(4 * version + 17);
    expect(createHash('sha256').update(qr.modules).digest('hex')).toBe(hash);
  });

  it('places finder, alignment, timing, format, version and dark modules at their specified coordinates', () => {
    const { size, modules } = encodeQrMatrix('x'.repeat(140));
    const at = (row: number, col: number) => modules[row * size + col]!;
    const square = (row: number, col: number, width: number) =>
      Array.from({ length: width }, (_, y) => Array.from({ length: width }, (_, x) => at(row + y, col + x)).join(''));
    const finder = ['1111111', '1000001', '1011101', '1011101', '1011101', '1000001', '1111111'];
    expect(square(0, 0, 7)).toEqual(finder);
    expect(square(0, size - 7, 7)).toEqual(finder);
    expect(square(size - 7, 0, 7)).toEqual(finder);
    expect(square(20, 20, 5)).toEqual(['11111', '10001', '10101', '10001', '11111']);
    expect(Array.from({ length: 9 }, (_, i) => at(6, i + 8)).join('')).toBe('101010101');
    expect(at(size - 8, 8)).toBe(1);
    const versionBits = Array.from({ length: 18 }, (_, i) => at(Math.floor(i / 3), size - 11 + (i % 3)));
    expect(versionBits.reduce((value, bit, i) => value | (bit << i), 0)).toBe(0x07c94);
    const formatBits = Array.from({ length: 8 }, (_, i) => at(8, size - 1 - i)).concat(
      Array.from({ length: 7 }, (_, i) => at(size - 7 + i, 8)),
    );
    expect([0x77c4, 0x72f3, 0x7daa, 0x789d, 0x662f, 0x6318, 0x6c41, 0x6976]).toContain(
      formatBits.reduce((value, bit, i) => value | (bit << i), 0),
    );
  });

  it('fits Upper Power and PHUL in QR codes and round-trips their training plans', () => {
    const program = Object.values(BuiltInPrograms).find(({ name }) => name === 'PHUL')!;
    const routine = program.sessions.find(({ name }) => name === 'Upper Power')!;
    const examples: { payload: SharePayload; maxVersion: number }[] = [
      { payload: { kind: 'routine', routine }, maxVersion: 15 },
      { payload: { kind: 'program', program }, maxVersion: 19 },
    ];
    for (const { payload, maxVersion } of examples) {
      const { url, qrSupported } = encodeShareLink(payload);
      expect(qrSupported).toBe(true);
      const qr = encodeQrMatrix(url);
      expect(qr.version).toBeGreaterThanOrEqual(1);
      expect(qr.version).toBeLessThanOrEqual(maxVersion);
      expect(qr.size).toBe(4 * qr.version + 17);

      const decoded = decodeShareInput(url);
      expect(decoded.ok).toBe(true);
      if (!decoded.ok) throw new Error(decoded.error);
      if (payload.kind === 'routine' && decoded.payload.kind === 'routine') {
        expect(withoutLocalIds(decoded.payload.routine)).toEqual(withoutLocalIds(payload.routine));
      } else if (payload.kind === 'program' && decoded.payload.kind === 'program') {
        expect(decoded.payload.program.name).toBe(payload.program.name);
        expect(decoded.payload.program.sessions.map(withoutLocalIds)).toEqual(
          payload.program.sessions.map(withoutLocalIds),
        );
      } else {
        throw new Error('Expected the decoded share to match the input kind');
      }
    }
  });

  it('throws above the largest available symbol', () => {
    expect(() => encodeQrMatrix('x'.repeat(2954))).toThrow(RangeError);
  });
});

function withoutLocalIds(routine: SessionBlueprint) {
  const { id: _id, exercises, ...session } = routine.toJSON();
  return { ...session, exercises: exercises.map(({ exerciseId: _exerciseId, ...exercise }) => exercise) };
}
