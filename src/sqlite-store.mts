import type { BookingStore, ClassSummary } from './contracts.ts';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';

const failure = (status: number, message: string) => Object.assign(new Error(message), { status });

// Managed schema-1 DDL. Existing files must match this layout; no implicit repair.
const schema = [
  { name: 'classes', sql: `CREATE TABLE classes (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, capacity INTEGER NOT NULL CHECK(capacity > 0)
    )` },
  { name: 'bookings', sql: `CREATE TABLE bookings (
      id TEXT PRIMARY KEY,
      classId TEXT NOT NULL REFERENCES classes(id),
      memberId TEXT NOT NULL,
      UNIQUE(classId, memberId)
    )` }
];
const normalizedDdl = (sql: string) => sql.replace(/\s+/g, ' ').trim();

// New portfolio implementation. Uses Node's bundled SQLite; no upstream code copied.
export function createSqliteStore(path: string, { busyTimeoutMs = 5000 }: { busyTimeoutMs?: number } = {}): BookingStore {
  if (!Number.isInteger(busyTimeoutMs) || busyTimeoutMs < 0 || busyTimeoutMs > 60000) {
    throw new RangeError('busyTimeoutMs must be an integer between 0 and 60000');
  }
  const available = <T,>(operation: () => T): T => {
    try { return operation(); }
    catch (error) {
      // SQLite extended result codes retain the primary code in the low byte.
      if (error instanceof Error && 'code' in error && error.code === 'ERR_SQLITE_ERROR'
          && 'errcode' in error && typeof error.errcode === 'number' && (error.errcode & 255) === 5) {
        throw Object.assign(failure(503, 'Database temporarily unavailable'), { retryAfter: 1 });
      }
      throw error;
    }
  };
  const db = new DatabaseSync(path);
  try {
    db.exec(`PRAGMA busy_timeout = ${busyTimeoutMs};
    PRAGMA foreign_keys = ON;
    BEGIN IMMEDIATE;`);
    // Check under the same writer lock as initialization; never label another database.
    const version = Number(db.prepare('PRAGMA user_version').get()?.user_version);
    if (version < 0) throw new Error('Negative database schema version is not supported');
    if (version > 1) throw new Error('Database schema is newer than this demo supports');
    if (version === 0 && db.prepare("SELECT 1 FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*' LIMIT 1").get()) {
      throw new Error('Unversioned database is not empty; use a dedicated new demo database');
    }
    if (version === 0) {
      for (const table of schema) db.exec(table.sql);
      db.exec(`INSERT INTO classes VALUES ('strength-101', 'Strength basics', 2);
        PRAGMA user_version = 1;`);
    } else {
      const objects = db.prepare("SELECT type, name, tbl_name, sql FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*'").all();
      if (objects.length !== schema.length || schema.some(table => {
        const object = objects.find(row => row.name === table.name);
        return !object || object.type !== 'table' || object.tbl_name !== table.name
          || typeof object.sql !== 'string' || normalizedDdl(object.sql) !== normalizedDdl(table.sql);
      })) throw new Error('Database schema 1 does not match this demo; keep the file and use a dedicated compatible database');
    }
    db.exec('COMMIT');
  } catch (error) {
    db.close();
    throw error;
  }
  return {
    listClasses() {
      return available(() => db.prepare(`SELECT c.*, c.capacity - COUNT(b.id) AS remaining
        FROM classes c LEFT JOIN bookings b ON b.classId = c.id
        GROUP BY c.id ORDER BY c.id`).all() as unknown as ClassSummary[]);
    },
    book(classId, memberId) {
      // Lock before reading capacity: another connection cannot pass the same check.
      return available(() => {
        db.exec('BEGIN IMMEDIATE');
        try {
          const cls = db.prepare('SELECT * FROM classes WHERE id = ?').get(classId);
          if (!cls) throw failure(404, 'Class not found');
          if (db.prepare('SELECT 1 FROM bookings WHERE classId = ? AND memberId = ?').get(classId, memberId)) {
            throw failure(409, 'Already booked');
          }
          const count = Number(db.prepare('SELECT COUNT(*) AS count FROM bookings WHERE classId = ?').get(classId)?.count);
          if (count >= Number(cls.capacity)) throw failure(409, 'Class full');
          const booking = { id: randomUUID(), classId, memberId };
          db.prepare('INSERT INTO bookings VALUES (?, ?, ?)').run(booking.id, classId, memberId);
          db.exec('COMMIT');
          return booking;
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
      });
    },
    cancel(id, memberId) {
      return available(() => !!(memberId
        ? db.prepare('DELETE FROM bookings WHERE id = ? AND memberId = ?').run(id, memberId)
        : db.prepare('DELETE FROM bookings WHERE id = ?').run(id)).changes);
    },
    close() { db.close(); }
  };
}
