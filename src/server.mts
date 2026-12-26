import { createMemberAuthenticator, parseMemberCredentials } from './auth.mts';
import type { MemberCredential } from './auth.mts';
import type { Booking, BookingStore, GymClass, RouteHandler, RouteSpec, HttpFailure } from './contracts.ts';
import type { IncomingMessage } from 'node:http';
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';

// Adapted from the MIT-licensed Express route-map example; see notices.
export function mapRoutes(spec: RouteSpec, prefix = '', routes = new Map<string, RouteHandler>()) {
  for (const [key, value] of Object.entries(spec)) {
    if (typeof value === 'function') routes.set(`${key.toUpperCase()} ${prefix}`, value);
    else if (value && typeof value === 'object') mapRoutes(value, prefix + key, routes);
  }
  return routes;
}

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

async function body(req: IncomingMessage): Promise<unknown> {
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) {
    throw new HttpError(415, 'Content-Type must be application/json');
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 16384) throw new HttpError(413, 'Request body too large');
    chunks.push(chunk);
  }
  try {
    // Decode the bounded body once: code points may span HTTP chunks.
    const value = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(Buffer.concat(chunks));
    return JSON.parse(value);
  }
  catch { throw new HttpError(400, 'Invalid JSON'); }
}

export function createServer({ store, members, credentialClock }: { store?: BookingStore; members?: readonly MemberCredential[]; credentialClock?: () => number } = {}) {
  const authenticate = members === undefined ? undefined : createMemberAuthenticator(members, { now: credentialClock });
  const classes: GymClass[] = [{ id: 'strength-101', title: 'Strength basics', capacity: 2 }];
  const bookings = new Map<string, Booking>();
  const routes = mapRoutes({
    '/health': { get: async () => [200, { status: 'ok', mode: 'synthetic-demo' }] },
    '/classes': { get: async () => [200, store ? store.listClasses() : classes.map(c => ({ ...c,
      remaining: c.capacity - [...bookings.values()].filter(b => b.classId === c.id).length }))] },
    '/bookings': {
      post: async (req, _url, memberId) => {
        const parsed = await body(req);
        // Recheck current expiry/revocation after a slow body upload, before mutation.
        if (authenticate) authenticate(req.headers.authorization);
        const data = parsed && typeof parsed === 'object' && !Array.isArray(parsed)
          ? parsed as Record<string, unknown> : null;
        if (!data || typeof data !== 'object' || Array.isArray(data) ||
            typeof data.memberId !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(data.memberId) ||
            typeof data.classId !== 'string') throw new HttpError(400, 'Invalid memberId or classId');
        if (memberId && data.memberId !== memberId) throw new HttpError(403, 'Member mismatch');
        if (store) return [201, store.book(data.classId, data.memberId)];
        const cls = classes.find(c => c.id === data.classId);
        if (!cls) throw new HttpError(404, 'Class not found');
        const active = [...bookings.values()].filter(b => b.classId === cls.id);
        if (active.some(b => b.memberId === data.memberId)) throw new HttpError(409, 'Already booked');
        if (active.length >= cls.capacity) throw new HttpError(409, 'Class full');
        // No await between the capacity check and insert: atomic in one event loop.
        const booking = { id: randomUUID(), classId: cls.id, memberId: data.memberId };
        bookings.set(booking.id, booking);
        return [201, booking];
      },
      delete: async (req, url, memberId) => {
        const id = url.searchParams.get('id');
        if (!id || !(store ? store.cancel(id, memberId)
          : (!memberId || bookings.get(id)?.memberId === memberId) && bookings.delete(id))) throw new HttpError(404, 'Booking not found');
        return [200, { cancelled: id }];
      }
    }
  });
  const server = http.createServer(async (req, res) => {
    try {
      let url: URL;
      try { url = new URL(req.url || '/', 'http://localhost'); }
      catch (error) {
        if (error instanceof TypeError) throw new HttpError(400, 'Invalid request target');
        throw error;
      }
      const handler = routes.get(`${req.method} ${url.pathname}`);
      if (!handler) throw new HttpError(404, 'Route not found');
      const memberId = authenticate && url.pathname === '/bookings' && ['POST', 'DELETE'].includes(req.method || '')
        ? authenticate(req.headers.authorization) : undefined;
      const [status, payload] = await handler(req, url, memberId);
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(payload));
    } catch (caught) {
      const error: HttpFailure = caught instanceof Error ? caught : new Error('Unknown failure');
      res.writeHead(error.status || 500, { 'content-type': 'application/json',
        ...(error.retryAfter ? { 'retry-after': String(error.retryAfter) } : {}),
        ...(error.challenge ? { 'www-authenticate': error.challenge } : {}) });
      res.end(JSON.stringify({ error: error.status ? error.message : 'Internal error' }));
    }
  });
  // No public administrative route. A trusted caller holding this server can revoke or replace a credential locally.
  return Object.assign(server, {
    revokeMemberCredential: (token: string): boolean => authenticate?.revoke(token) ?? false,
    rotateMemberCredential: (oldToken: string, newToken: string, expiresAt?: number): boolean =>
      authenticate?.rotate(oldToken, newToken, expiresAt) ?? false
  });
}

export async function startServer() {
  const members = process.env.GYMFLEX_MEMBERS === undefined ? undefined : parseMemberCredentials(process.env.GYMFLEX_MEMBERS);
  if (members !== undefined) createMemberAuthenticator(members);
  const store = process.env.GYMFLEX_DB
    ? (await import('./sqlite-store.mts')).createSqliteStore(process.env.GYMFLEX_DB) : undefined;
  const port = Number(process.env.PORT || 3000);
  const server = createServer({ store, members });
  server.on('close', () => store?.close());
  server.listen(port, '127.0.0.1', () => {
    const address = server.address();
    if (address && typeof address !== 'string') console.log(`Demo API: http://127.0.0.1:${address.port}`);
  });
  for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => server.close());
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await startServer();
