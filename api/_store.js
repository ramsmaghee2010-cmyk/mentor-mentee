// Private Vercel Blob storage. Files starting with _ are not public API routes.
import { get, put, del } from '@vercel/blob';

export async function read(path) {
  const r = await get(path, { access: 'private', useCache: false });
  return r ? JSON.parse(await new Response(r.stream).text()) : null;
}
export const write = (path, value) =>
  put(path, JSON.stringify(value), { access: 'private', allowOverwrite: true, contentType: 'application/json' });
export const remove = paths => del(paths);
