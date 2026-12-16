// Synthetic demo harness only: trusted parent IPC, never an administrative HTTP route.
import { createServer } from '../../src/server.mjs';
import { createSqliteStore } from '../../src/sqlite-store.mjs';
if (!process.send || !process.argv[2]) throw new Error('Demo child requires IPC and a temporary database');
const token = 'synthetic-restart-token-0000000000000000';
const store = createSqliteStore(process.argv[2]);
const app = createServer({ store, members: [{ memberId: 'synthetic-owner', token }] });
app.listen(0, '127.0.0.1', () => process.send({ type: 'ready', port: app.address().port }));
process.on('message', message => {
  if (message?.type === 'revoke') process.send({ type: 'revoked', changed: app.revokeMemberCredential(token) });
});
let closing = false;
function shutdown() {
  if (closing) return;
  closing = true;
  app.close(() => { store.close(); if (process.connected) process.disconnect(); });
}
process.once('SIGTERM', shutdown);
process.once('disconnect', shutdown);
