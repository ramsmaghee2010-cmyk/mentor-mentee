// The college platform's single API. The demo's /api/agent and /api/updates are unchanged.
import { put, get, del } from '@vercel/blob';
import { handler } from './_p/router.js';

const handle = handler({ files: {
  put: (path, data, contentType) => put(path, data, { access: 'private', contentType }),
  get: async path => (await get(path, { access: 'private', useCache: false })).stream,
  remove: path => del(path),
} });
export const GET = handle;
export const POST = handle;
