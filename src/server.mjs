// Compatibility entry point; implementation is strict-checked TypeScript.
import { pathToFileURL } from 'node:url';
import { startServer } from './server.mts';
export { createServer, mapRoutes } from './server.mts';
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await startServer();
