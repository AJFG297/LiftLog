import { isBackupBytes } from '@/models/backup-file';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('isBackupBytes', () => {
  it('recognizes a gzipped backup fixture', async () => {
    const bytes = await readFile(resolve(__dirname, '../utils/__test__/backup.liftlogbackup.sqlite.gz'));
    expect(isBackupBytes(bytes)).toBe(true);
  });

  it('recognizes an uncompressed SQLite 3 database header', () => {
    const bytes = new TextEncoder().encode('SQLite format 3\0extra bytes');
    expect(isBackupBytes(bytes)).toBe(true);
  });

  it.each([
    ['JSON plan', new TextEncoder().encode('{"name":"PPL","sessions":[]}')],
    ['CSV spreadsheet', new TextEncoder().encode('Exercise,Sets,Reps\nSquat,3,5\n')],
    ['XLSX ZIP header', new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00])],
    ['empty buffer', new Uint8Array([])],
    ['single byte', new Uint8Array([0x1f])],
  ])('returns false for %s', (_, bytes) => {
    expect(isBackupBytes(bytes)).toBe(false);
  });
});
