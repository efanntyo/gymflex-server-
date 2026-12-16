// Compile-only negative cases: unused @ts-expect-error directives fail typecheck.
import type { BookingStore } from '../src/contracts.ts';
import { createServer } from '../src/server.mts';
import { createSqliteStore } from '../src/sqlite-store.mts';
function contract(store: BookingStore) {
  const remaining: number = store.listClasses()[0].remaining;
  const id: string = store.book('strength-101', 'synthetic-member').id;
  const removed: boolean = store.cancel(id);
  // @ts-expect-error member IDs are strings, not numbers
  store.book('strength-101', 42);
  // @ts-expect-error cancellation result is boolean
  const invalid: string = store.cancel(id);
  // @ts-expect-error store adapter must implement the complete contract
  createServer({ store: { book: store.book } });
  // @ts-expect-error timeout configuration is numeric
  createSqliteStore(':memory:', { busyTimeoutMs: '10' });
  return { remaining, removed, invalid };
}
void contract;

import { createMemberAuthenticator } from '../src/auth.mts';
function authContract() {
  createMemberAuthenticator([{ memberId: 'synthetic', token: 'synthetic-token-0000000000000000000000', expiresAt: 123 }]);
  // @ts-expect-error expiry is numeric Unix milliseconds
  createMemberAuthenticator([{ memberId: 'synthetic', token: 'synthetic-token-0000000000000000000000', expiresAt: 'tomorrow' }]);
  // @ts-expect-error the trusted clock returns numeric Unix milliseconds
  createServer({ credentialClock: () => 'now' });
}
void authContract;

function revocationContract() {
  const server = createServer();
  const changed: boolean = server.revokeMemberCredential('synthetic-token-0000000000000000000000');
  // @ts-expect-error revocation tokens must be strings
  server.revokeMemberCredential(42);
  // @ts-expect-error revocation returns boolean, not an identity
  const member: string = server.revokeMemberCredential('synthetic-token-0000000000000000000000');
  return changed;
}
