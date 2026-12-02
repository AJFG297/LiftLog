const SQLITE_HEADER = [0x53, 0x51, 0x4c, 0x69, 0x74, 0x65, 0x20, 0x66, 0x6f, 0x72, 0x6d, 0x61, 0x74, 0x20, 0x33, 0x00];

export function isGzip(bytes: Uint8Array): boolean {
  return bytes[0] === 0x1f && bytes[1] === 0x8b;
}

export function isSqlite(bytes: Uint8Array): boolean {
  return SQLITE_HEADER.every((byte, index) => bytes[index] === byte);
}

/**
 * Recognizes a Forza or LiftLog backup file by its binary header: either gzip-compressed
 * (`.sqlite.gz`, magic `1f 8b`) or an uncompressed SQLite 3 database (`SQLite format 3\0`).
 * Never collides with JSON plans, CSVs, or ZIP-based `.xlsx` spreadsheets (`50 4b`).
 */
export function isBackupBytes(bytes: Uint8Array): boolean {
  return isGzip(bytes) || isSqlite(bytes);
}
