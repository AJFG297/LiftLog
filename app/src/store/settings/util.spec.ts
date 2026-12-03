import { describe, it, expect, vi } from 'vitest';
import { drizzle } from 'drizzle-orm/expo-sqlite';
import { deserializeDatabaseAsync, openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';
import { gunzipSync } from 'zlib';
import { DatabaseMigrationService } from '@/services/database-migration-service';
import { KeyValueStore } from '@/services/key-value-store';
import { PreferenceService } from '@/services/preference-service';
import { backendAssignmentsSchema, backendHeadersSchema, backendsSchema } from '@/db/schema';
import { BACKUP_PREFERENCE_TABLE } from '@/store/settings/backup-preferences';
import { getBackupBytes } from '@/store/settings/util';
import 'compression-streams-polyfill';

async function createSeededDb(): Promise<SQLiteDatabase> {
  const expoDb = await openDatabaseAsync(':memory:');
  const db = drizzle(expoDb);
  await new DatabaseMigrationService(db, { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() } as never, {
    importOldData: async () => {},
  }).migrate();

  await db
    .insert(backendsSchema)
    .values({ id: 'self', name: 'Home server', url: 'https://liftlog.example.com', kind: 'liftlog' });
  await db.insert(backendHeadersSchema).values({ backendId: 'self', name: 'X-Api-Key', value: 'super-secret' });
  await db.insert(backendAssignmentsSchema).values({ feature: 'backup', backendId: 'self' });

  return expoDb;
}

describe('getBackupBytes', () => {
  // The backup blob is plaintext gzip that lands on the very server whose credentials it would
  // otherwise carry.
  it('strips backend configuration and its secrets from tables and raw SQLite pages', async () => {
    const expoDb = await createSeededDb();
    await expoDb.execAsync('PRAGMA secure_delete = OFF;');

    const gzipped = await getBackupBytes({ includeFeed: true, expoDb });
    const rawSqlite = gunzipSync(gzipped);
    expect(rawSqlite.includes('super-secret')).toBe(false);
    const snapshot = await deserializeDatabaseAsync(rawSqlite);
    const restored = drizzle(snapshot);

    expect(await restored.select().from(backendsSchema)).toEqual([]);
    expect(await restored.select().from(backendHeadersSchema)).toEqual([]);
    expect(await restored.select().from(backendAssignmentsSchema)).toEqual([]);
    await snapshot.closeAsync();
    await expoDb.closeAsync();
  });

  it('leaves the source database untouched', async () => {
    const expoDb = await createSeededDb();

    const preferenceService = new PreferenceService(new KeyValueStore());
    await getBackupBytes({ includeFeed: true, expoDb, preferenceService });

    expect(await drizzle(expoDb).select().from(backendsSchema)).toHaveLength(1);
    expect(await expoDb.getAllAsync(`PRAGMA table_info("${BACKUP_PREFERENCE_TABLE}")`)).toEqual([]);
    await expoDb.closeAsync();
  });

  it('scrubs every feed table and produces identical bytes for unchanged preferences', async () => {
    const expoDb = await createSeededDb();
    try {
      await expoDb.execAsync(`
        PRAGMA secure_delete = OFF;
        INSERT INTO feed_identity VALUES (0, '"private-feed-identity"');
        INSERT INTO feed_followed_user VALUES ('private-followed-user', '{}');
        INSERT INTO feed_pending_user VALUES ('private-pending-user', '{}');
        INSERT INTO feed_items VALUES ('private-feed-item', '{}');
        INSERT INTO feed_follower_user VALUES ('private-follower-user', '{}');
        INSERT INTO feed_follow_request VALUES ('private-follow-request', '{}');
        INSERT INTO feed_reaction VALUES ('private-feed-reaction', '{}');
        INSERT INTO feed_sent_reaction VALUES ('private-sent-reaction', '{}');
        INSERT INTO feed_revoked_follow_secrets VALUES ('private-revoked-secret');
        INSERT INTO feed_unpublished_sessions VALUES ('private-unpublished-session');
      `);
      const preferenceService = new PreferenceService(new KeyValueStore());
      const options = { expoDb, includeFeed: false, preferenceService };
      const first = await getBackupBytes(options);
      expect(await getBackupBytes(options)).toEqual(first);
      const sqliteBytes = gunzipSync(first);
      const snapshot = await deserializeDatabaseAsync(sqliteBytes);
      try {
        const tables = await snapshot.getAllAsync<{ name: string }>(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name GLOB 'feed_*'",
        );
        expect(tables).toHaveLength(10);
        for (const { name } of tables) {
          expect(await snapshot.getAllAsync(`SELECT * FROM "${name}"`)).toEqual([]);
          expect(await expoDb.getAllAsync(`SELECT * FROM "${name}"`)).toHaveLength(1);
        }
        expect(sqliteBytes.includes('private-')).toBe(false);
      } finally {
        await snapshot.closeAsync();
      }

      await preferenceService.setPreference('themeMode', 'dark');
      expect(await getBackupBytes(options)).not.toEqual(first);
    } finally {
      await expoDb.closeAsync();
    }
  });
});
