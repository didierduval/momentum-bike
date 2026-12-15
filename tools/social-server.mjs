// A stand-in for the friends' server on this PC (4.12.0, ARCHITECTURE §10 D76): the real SQL of supabase/social-*.sql on a
// real Postgres (tools/social-pg.mjs, Docker), behind the few addresses of Supabase the page uses. For trying the real side
// of the app with made-up accounts; it listens on this computer only and never talks to the live project.
//
//   node tools/social-server.mjs 5313
//   http://localhost:5213/?db=mira&cloud=http://localhost:5313#/friends      the app of one made-up person per ?db
//   then, in that page's console, as any of the names below (and reload):
//     await __momentum.db.kv.set('account', await (await fetch('http://localhost:5313/session/mira')).json())
//
// Ctrl+C takes the container away.

import { createServer } from 'node:http';
import { SQL_FILES, canRun, lit, startPg } from './social-pg.mjs';

const PORT = Number(process.argv[2]) || 5313;
export const PEOPLE = Object.freeze({ mira: '00000000-0000-4000-8000-000000000001', jonas: '00000000-0000-4000-8000-000000000002',
  lena: '00000000-0000-4000-8000-000000000003', otto: '00000000-0000-4000-8000-000000000004' });

if (!canRun()) {
  console.error('Docker with the image postgres:17-alpine is needed.');
  process.exit(1);
}
const pg = await startPg('momentum-social-server');
await pg.base();
for (const [name, id] of Object.entries(PEOPLE)) {
  await pg.query(`insert into auth.users values (${lit(id)}, ${lit(`${name}@example.org`)}); insert into auth.identities (user_id, provider, provider_id) values (${lit(id)}, 'google', ${lit(`g-${name}`)})`);
}
for (const f of SQL_FILES) await pg.file(f);

const files = new Map();
const read = (req) => new Promise((ok) => { const all = []; req.on('data', (d) => all.push(d)); req.on('end', () => ok(Buffer.concat(all))); });
const who = (req) => /^Bearer at-([0-9a-f-]{36})$/.exec(req.headers.authorization ?? '')?.[1] ?? null;
const rows = (text) => (text ? text.split('\n') : []);

async function answer(req, url) {
  const me = who(req);
  const body = await read(req);
  const json = () => (body.length ? JSON.parse(body.toString()) : {});
  let m;
  if ((m = /^\/rest\/v1\/rpc\/(soc_\w+|delete_my_account)$/.exec(url.pathname))) return [200, await pg.rpc(me, m[1], json())];
  if ((m = /^\/session\/(\w+)$/.exec(url.pathname)) && PEOPLE[m[1]]) {   // what js/cloud/auth.js keeps of who is signed in
    const id = PEOPLE[m[1]];
    return [200, { access: `at-${id}`, refresh: `rt-${id}`, expiresAt: Math.floor(Date.now() / 1000) + 86400, user: { id, email: `${m[1]}@example.org` } }];
  }
  if (url.pathname === '/auth/v1/token') {   // a refresh: the same person again
    const id = String(json().refresh_token ?? '').slice(3);
    return [200, { access_token: `at-${id}`, refresh_token: `rt-${id}`, expires_in: 3600, user: { id, email: 'made-up@example.org' } }];
  }
  if ((m = /^\/storage\/v1\/object\/(?:authenticated\/)?social\/(.+)$/.exec(url.pathname))) {
    const name = m[1];
    if (req.method === 'POST') {
      await pg.as(me, `insert into storage.objects (bucket_id, name, owner_id, metadata) values ('social', ${lit(name)}, ${lit(me)}, ${lit({ size: body.length })})`);
      files.set(name, { body, type: req.headers['content-type'] });
      return [200, { Key: `social/${name}` }];
    }
    const seen = await pg.as(me, `select name from storage.objects where bucket_id = 'social' and name = ${lit(name)}`);
    return seen && files.has(name) ? [200, files.get(name)] : [400, { message: 'Object not found' }];
  }
  if (url.pathname === '/storage/v1/object/social' && req.method === 'DELETE') {
    const gone = rows(await pg.as(me, `delete from storage.objects where bucket_id = 'social' and name = any(${lit(`{${(json().prefixes ?? []).join(',')}}`)}::text[]) returning name`));
    for (const name of gone) files.delete(name);
    return [200, gone.map((name) => ({ name }))];
  }
  if (url.pathname === '/storage/v1/object/list/social') {
    const { prefix = '', limit = 100, offset = 0 } = json();
    return [200, rows(await pg.as(me, `select name from storage.objects where bucket_id = 'social' and name like ${lit(`${prefix}/%`)} order by name limit ${Math.min(1000, Number(limit) || 100)} offset ${Math.max(0, Number(offset) || 0)}`)).map((name) => ({ name: name.slice(prefix.length + 1) }))];
  }
  return [404, { message: 'not part of the stand-in' }];
}

const server = createServer(async (req, res) => {
  const cors = { 'Access-Control-Allow-Origin': req.headers.origin ?? '*', 'Access-Control-Allow-Headers': '*, authorization, apikey, content-type',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS' };
  if (req.method === 'OPTIONS') { res.writeHead(204, cors).end(); return; }
  let status;
  let out;
  try {
    [status, out] = await answer(req, new URL(req.url, 'http://localhost'));
  } catch (err) {
    [status, out] = [400, { code: err.code, message: err.message }];
  }
  if (status >= 400) console.log(req.method, req.url, status, out.message);
  if (Buffer.isBuffer(out?.body)) res.writeHead(status, { ...cors, 'Content-Type': out.type }).end(out.body);
  else res.writeHead(status, { ...cors, 'Content-Type': 'application/json' }).end(JSON.stringify(out));
});
server.listen(PORT, '127.0.0.1', () => console.log(`The friends' stand-in listens on http://localhost:${PORT}`));
const end = () => { pg.stop(); process.exit(0); };
process.on('SIGINT', end);
process.on('SIGTERM', end);
