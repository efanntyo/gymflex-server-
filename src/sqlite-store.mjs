import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';

const failure = (status, message) => Object.assign(new Error(message), { status });

// New portfolio implementation. Uses Node's bundled SQLite; no upstream code copied.
export function createSqliteStore(path, { busyTimeoutMs = 5000 } = {}) {
  if (!Number.isInteger(busyTimeoutMs) || busyTimeoutMs < 0 || busyTimeoutMs > 60000) {
    throw new RangeError('busyTimeoutMs must be an integer between 0 and 60000');
  }
  const available = operation => {
    try { return operation(); }
    catch (error) {
      // SQLite extended result codes retain the primary code in the low byte.
      if (error.code === 'ERR_SQLITE_ERROR' && (error.errcode & 255) === 5) {
        throw Object.assign(failure(503, 'Database temporarily unavailable'), { retryAfter: 1 });
      }
      throw error;
    }
  };
  const db = new DatabaseSync(path);
  if (db.prepare('PRAGMA user_version').get().user_version > 1) {
    db.close();
    throw new Error('Database schema is newer than this demo supports');
  }
  try {
    db.exec(`PRAGMA busy_timeout = ${busyTimeoutMs};
    PRAGMA foreign_keys = ON;
    BEGIN IMMEDIATE;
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
        GROUP BY c.id ORDER BY c.id`).all());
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
          const { count } = db.prepare('SELECT COUNT(*) AS count FROM bookings WHERE classId = ?').get(classId);
          if (count >= cls.capacity) throw failure(409, 'Class full');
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
    cancel(id) {
      return available(() => !!db.prepare('DELETE FROM bookings WHERE id = ?').run(id).changes);
    },
    close() { db.close(); }
  };
}
