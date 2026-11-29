/*
 * QR Code Model 2 encoder. ECC tables adapted from the QR Code generator library.
 *
 * Copyright (c) Project Nayuki. (MIT License)
 * https://www.nayuki.io/page/qr-code-generator-library
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy of
 * this software and associated documentation files (the "Software"), to deal in
 * the Software without restriction, including without limitation the rights to
 * use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
 * the Software, and to permit persons to whom the Software is furnished to do so,
 * subject to the following conditions:
 * - The above copyright notice and this permission notice shall be included in
 *   all copies or substantial portions of the Software.
 * - The Software is provided "as is", without warranty of any kind, express or
 *   implied, including but not limited to the warranties of merchantability,
 *   fitness for a particular purpose and noninfringement. In no event shall the
 *   authors or copyright holders be liable for any claim, damages or other
 *   liability, whether in an action of contract, tort or otherwise, arising from,
 *   out of or in connection with the Software or the use or other dealings in the
 *   Software.
 */

const ECC_CODEWORDS_PER_BLOCK = [
  [
    0, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30,
    30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30,
  ],
  [
    0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28,
    28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28,
  ],
  [
    0, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30,
    30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30,
  ],
  [
    0, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30,
    30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30,
  ],
];

const NUM_ERROR_CORRECTION_BLOCKS = [
  [
    0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19,
    19, 20, 21, 22, 24, 25,
  ],
  [
    0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33,
    35, 37, 38, 40, 43, 45, 47, 49,
  ],
  [
    0, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43,
    45, 48, 51, 53, 56, 59, 62, 65, 68,
  ],
  [
    0, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51,
    54, 57, 60, 63, 66, 70, 74, 77, 81,
  ],
];

export interface QrMatrix {
  version: number;
  size: number;
  /** Row-major, with 1 for dark modules. */
  modules: Uint8Array;
}

type Ecc = 'L' | 'M' | 'Q' | 'H';
const ECC = {
  L: { index: 0, format: 1 },
  M: { index: 1, format: 0 },
  Q: { index: 2, format: 3 },
  H: { index: 3, format: 2 },
};

function layout(version: number, ecc: Ecc) {
  const alignmentCount = Math.floor(version / 7) + 2;
  // Subtract function patterns from the square, including the version fields from v7.
  let dataModules = (16 * version + 128) * version + 64;
  if (version >= 2) {
    dataModules -= (25 * alignmentCount - 10) * alignmentCount - 55;
  }
  if (version >= 7) {
    dataModules -= 36;
  }
  const total = Math.floor(dataModules / 8);
  const blocks = NUM_ERROR_CORRECTION_BLOCKS[ECC[ecc].index]![version]!;
  const parityBytes = ECC_CODEWORDS_PER_BLOCK[ECC[ecc].index]![version]!;
  return { total, blocks, parityBytes, capacity: total - blocks * parityBytes };
}

function encodeData(bytes: Uint8Array, countBits: number, capacity: number, utf8Eci: boolean): Uint8Array {
  const data = new Uint8Array(capacity);
  let offset = 0;
  const append = (value: number, length: number) => {
    for (let bit = length - 1; bit >= 0; bit--, offset++) {
      data[offset >>> 3] = data[offset >>> 3]! | (((value >>> bit) & 1) << (7 - (offset & 7)));
    }
  };
  if (utf8Eci) {
    append(0b0111, 4);
    append(26, 8);
  }
  append(0b0100, 4);
  append(bytes.length, countBits);
  for (const byte of bytes) {
    append(byte, 8);
  }
  // Zero-filled storage supplies the terminator (up to four bits) and byte alignment.
  offset += Math.min(4, data.length * 8 - offset);
  let pad = 0xec;
  for (let i = Math.ceil(offset / 8); i < data.length; i++) {
    data[i] = pad;
    pad ^= 0xec ^ 0x11;
  }
  return data;
}

function gfMultiply(a: number, b: number): number {
  let product = 0;
  while (b !== 0) {
    if (b & 1) {
      product ^= a;
    }
    b >>>= 1;
    a <<= 1;
    if (a & 0x100) {
      a ^= 0x11d;
    }
  }
  return product;
}

function parityGenerator(degree: number): Uint8Array {
  const coefficients = new Uint8Array(degree);
  coefficients[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      coefficients[j] = gfMultiply(coefficients[j]!, root) ^ (coefficients[j + 1] ?? 0);
    }
    root = gfMultiply(root, 2);
  }
  return coefficients;
}

function parity(data: Uint8Array, generator: Uint8Array): Uint8Array {
  const remainder = new Uint8Array(generator.length);
  for (const byte of data) {
    const factor = byte ^ remainder[0]!;
    for (let j = 0; j < remainder.length; j++) {
      remainder[j] = (remainder[j + 1] ?? 0) ^ gfMultiply(generator[j]!, factor);
    }
  }
  return remainder;
}

function interleave(data: Uint8Array, { total, blocks, parityBytes }: ReturnType<typeof layout>): Uint8Array {
  const shortLength = Math.floor(data.length / blocks);
  const shortCount = blocks - (data.length % blocks);
  const generator = parityGenerator(parityBytes);
  const segments: Uint8Array[] = [];
  let start = 0;
  for (let block = 0; block < blocks; block++) {
    const end = start + shortLength + Number(block >= shortCount);
    segments.push(data.subarray(start, end));
    start = end;
  }
  const result = new Uint8Array(total);
  let next = 0;
  for (let i = 0; i <= shortLength; i++) {
    for (const segment of segments) {
      if (i < segment.length) {
        result[next++] = segment[i]!;
      }
    }
  }
  const checks = segments.map((segment) => parity(segment, generator));
  for (let i = 0; i < parityBytes; i++) {
    for (const check of checks) {
      result[next++] = check[i]!;
    }
  }
  return result;
}

function bitAt(value: number, bit: number): number {
  return (value >>> bit) & 1;
}

function bch(value: number, generator: number, degree: number): number {
  let remainder = value;
  for (let i = 0; i < degree; i++) {
    remainder = (remainder << 1) ^ ((remainder >>> (degree - 1)) * generator);
  }
  return (value << degree) | remainder;
}

type SetModule = (row: number, column: number, value: number) => void;

function drawFormat(size: number, ecc: Ecc, mask: number, set: SetModule) {
  const format = bch((ECC[ecc].format << 3) | mask, 0x537, 10) ^ 0x5412;
  for (let i = 0; i < 6; i++) {
    set(i, 8, bitAt(format, i));
  }
  set(7, 8, bitAt(format, 6));
  set(8, 8, bitAt(format, 7));
  set(8, 7, bitAt(format, 8));
  for (let i = 9; i < 15; i++) {
    set(8, 14 - i, bitAt(format, i));
  }
  for (let i = 0; i < 8; i++) {
    set(8, size - 1 - i, bitAt(format, i));
  }
  for (let i = 8; i < 15; i++) {
    set(size - 15 + i, 8, bitAt(format, i));
  }
  set(size - 8, 8, 1);
}

function drawPatterns(version: number, size: number, ecc: Ecc, set: SetModule) {
  const target = (row: number, column: number, radius: number, isDark: (distance: number) => boolean) => {
    for (let y = Math.max(0, row - radius); y <= Math.min(size - 1, row + radius); y++) {
      for (let x = Math.max(0, column - radius); x <= Math.min(size - 1, column + radius); x++) {
        set(y, x, Number(isDark(Math.max(Math.abs(y - row), Math.abs(x - column)))));
      }
    }
  };
  for (let i = 0; i < size; i++) {
    set(6, i, 1 - (i % 2));
    set(i, 6, 1 - (i % 2));
  }
  for (const [row, col] of [
    [3, 3],
    [3, size - 4],
    [size - 4, 3],
  ] as const) {
    target(row, col, 4, (distance) => distance !== 2 && distance !== 4);
  }
  if (version >= 2) {
    const count = Math.floor(version / 7) + 2;
    const step = 2 * Math.floor((version * 8 + count * 3 + 5) / (count * 4 - 4));
    const last = size - 7;
    const centers = [6, ...Array.from({ length: count - 1 }, (_, i) => last - step * (count - 2 - i))];
    for (const row of centers) {
      for (const col of centers) {
        if ((row === 6 && (col === 6 || col === last)) || (row === last && col === 6)) {
          continue;
        }
        target(row, col, 2, (distance) => distance !== 1);
      }
    }
  }
  drawFormat(size, ecc, 0, set);
  if (version >= 7) {
    const encoded = bch(version, 0x1f25, 12);
    for (let i = 0; i < 18; i++) {
      const near = Math.floor(i / 3);
      const far = size - 11 + (i % 3);
      set(near, far, bitAt(encoded, i));
      set(far, near, bitAt(encoded, i));
    }
  }
}

const MASKS = [
  (row: number, col: number) => (row + col) % 2 === 0,
  (row: number) => row % 2 === 0,
  (_row: number, col: number) => col % 3 === 0,
  (row: number, col: number) => (row + col) % 3 === 0,
  (row: number, col: number) => (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0,
  (row: number, col: number) => ((row * col) % 2) + ((row * col) % 3) === 0,
  (row: number, col: number) => (((row * col) % 2) + ((row * col) % 3)) % 2 === 0,
  (row: number, col: number) => (((row + col) % 2) + ((row * col) % 3)) % 2 === 0,
];

function placeCodewords(size: number, codewords: Uint8Array, reserved: Uint8Array, modules: Uint8Array) {
  let offset = 0;
  // Two columns at a time, alternating up and down. Column six is reserved for timing.
  for (let right = size - 1; right > 0; right -= 2) {
    if (right === 6) {
      right = 5;
    }
    const upward = ((right + 1) & 2) === 0;
    for (let i = 0; i < size; i++) {
      const row = upward ? size - 1 - i : i;
      for (let column = right; column >= right - 1; column--) {
        const index = row * size + column;
        if (!reserved[index] && offset < codewords.length * 8) {
          modules[index] = bitAt(codewords[offset >>> 3]!, 7 - (offset & 7));
          offset++;
        }
      }
    }
  }
  // Remainder modules stay zero until the mask is applied.
}

function linePenalty(modules: Uint8Array, size: number, start: number, step: number): number {
  let score = 0;
  let color = 0;
  let length = 0;
  const runs: number[] = [];
  for (let i = 0; i < size; i++) {
    const next = modules[start + i * step]!;
    if (next !== color) {
      runs.push(length);
      if (length >= 5) {
        score += length - 2;
      }
      color = next;
      length = 0;
    }
    length++;
  }
  if (length >= 5) {
    score += length - 2;
  }
  runs.push(length);
  if (color === 1) {
    runs.push(0);
  }
  // The exterior quiet zone extends the light runs at both ends.
  runs[0] = runs[0]! + size;
  runs[runs.length - 1] = runs[runs.length - 1]! + size;
  for (let i = 1; i + 5 < runs.length; i += 2) {
    const width = runs[i]!;
    if (runs[i + 1] === width && runs[i + 2] === 3 * width && runs[i + 3] === width && runs[i + 4] === width) {
      const before = runs[i - 1]!;
      const after = runs[i + 5]!;
      score += 40 * (Number(before >= 4 * width && after >= width) + Number(after >= 4 * width && before >= width));
    }
  }
  return score;
}

function penalty(modules: Uint8Array, size: number): number {
  let score = 0;
  for (let i = 0; i < size; i++) {
    score += linePenalty(modules, size, i * size, 1) + linePenalty(modules, size, i, size);
  }
  let dark = 0;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const index = y * size + x;
      const value = modules[index]!;
      dark += value;
      if (
        x > 0 &&
        y > 0 &&
        value === modules[index - 1] &&
        value === modules[index - size] &&
        value === modules[index - size - 1]
      ) {
        score += 3;
      }
    }
  }
  return score + 10 * (Math.ceil(Math.abs(dark * 20 - modules.length * 10) / modules.length) - 1);
}

export function encodeQrMatrix(text: string, ecc: Ecc = 'L'): QrMatrix {
  const bytes = new TextEncoder().encode(text);
  // ASCII already agrees with the default byte-mode character set; mark UTF-8 when needed.
  const utf8Eci = bytes.some((byte) => byte >= 128);
  for (let version = 1; version <= 40; version++) {
    const blockLayout = layout(version, ecc);
    const countBits = version < 10 ? 8 : 16;
    if (4 + countBits + bytes.length * 8 + (utf8Eci ? 12 : 0) > blockLayout.capacity * 8) {
      continue;
    }
    const codewords = interleave(encodeData(bytes, countBits, blockLayout.capacity, utf8Eci), blockLayout);
    const size = version * 4 + 17;
    const base = new Uint8Array(size * size);
    const reserved = new Uint8Array(base.length);
    drawPatterns(version, size, ecc, (row, col, value) => {
      base[row * size + col] = value;
      reserved[row * size + col] = 1;
    });
    placeCodewords(size, codewords, reserved, base);
    let bestScore = Infinity;
    let modules = base;
    for (const [mask, invert] of MASKS.entries()) {
      const candidate = base.slice();
      for (let index = 0; index < candidate.length; index++) {
        if (!reserved[index] && invert(Math.floor(index / size), index % size)) {
          candidate[index] = candidate[index]! ^ 1;
        }
      }
      drawFormat(size, ecc, mask, (row, col, value) => {
        candidate[row * size + col] = value;
      });
      const score = penalty(candidate, size);
      if (score < bestScore) {
        bestScore = score;
        modules = candidate;
      }
    }
    return { version, size, modules };
  }
  throw new RangeError('Text is too long for a QR Code at this error correction level.');
}
