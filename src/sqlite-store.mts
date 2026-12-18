import type { BookingStore, ClassSummary } from './contracts.ts';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';

const failure = (status: number, message: string) => Object.assign(new Error(message), { status });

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
    db.exec(`
    CREATE TABLE IF NOT EXISTS classes (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, capacity INTEGER NOT NULL CHECK(capacity > 0)
    );
    CREATE TABLE IF NOT EXISTS bookings (
      id TEXT PRIMARY KEY,
      classId TEXT NOT NULL REFERENCES classes(id),
      memberId TEXT NOT NULL,
      UNIQUE(classId, memberId)
    );
    INSERT OR IGNORE INTO classes VALUES ('strength-101', 'Strength basics', 2);
    PRAGMA user_version = 1;
    COMMIT;`);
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
