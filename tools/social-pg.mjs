// A real Postgres on this PC standing in for the friends' server (4.12.0, D76): a Docker container of its own from the image
// postgres:17-alpine (it must be there already: nothing is downloaded), with the few things Supabase brings along: the
// roles anon, authenticated and service_role with Supabase's default rights, auth.users (with the user metadata), auth.identities,
// auth.uid() and the storage tables.
// Only for tests (tests/social-server.test.mjs, tests/consent-server.test.mjs) and for trying the app (tools/social-server.mjs).
// Never the live project.

import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const IMAGE = 'postgres:17-alpine';
const ROOT = new URL('../', import.meta.url);
export const SQL_FILES = ['supabase/social-1.sql', 'supabase/social-2-files.sql'];
export const sqlFile = (name) => readFileSync(new URL(name, ROOT), 'utf8');

/** A value as a literal: the function's own parameter types decide what it becomes, as with PostgREST. */
export const lit = (v) => (v === null || v === undefined ? 'null'
  : `'${String(typeof v === 'object' ? JSON.stringify(v) : v).replace(/'/g, "''")}'`);

const SUPABASE = `
create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;
create role supabase_storage_admin nologin;
-- the dashboard's SQL Editor runs as a role that owns "public" but is no superuser
create role editor nologin createrole bypassrls;
grant anon, authenticated, service_role, supabase_storage_admin to editor;
create schema auth;
create schema storage authorization supabase_storage_admin;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb);
create table auth.identities (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users (id) on delete cascade,
  provider text not null, provider_id text not null);
create function auth.uid() returns uuid language sql stable as $$
  select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid $$;
grant usage on schema auth to anon, authenticated, service_role, editor;
grant select, delete, references on auth.users to editor;
grant select on auth.identities to editor;
alter schema public owner to editor;
grant create on database postgres to editor;
grant usage on schema public, storage to anon, authenticated, service_role, editor;
alter default privileges for role editor in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges for role editor in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges for role editor in schema public grant all on sequences to anon, authenticated, service_role;
set role supabase_storage_admin;
create table storage.buckets (id text primary key, name text not null, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets, name text,
  owner_id text, metadata jsonb, created_at timestamptz default now(), unique (bucket_id, name));
alter table storage.objects enable row level security;
alter table storage.buckets enable row level security;
grant all on storage.objects, storage.buckets to anon, authenticated, service_role, editor;
reset role;
`;

/** Whether the rule tests can run here: Docker answers and the image is there. */
export function canRun() {
  const r = spawnSync('docker', ['image', 'inspect', IMAGE, '--format', '{{.Id}}'], { encoding: 'utf8', windowsHide: true });
  return r.status === 0;
}

/** Start an empty server in a container of its own; a leftover one of the same name goes first. */
export async function startPg(name = 'momentum-social-test') {
  spawnSync('docker', ['rm', '-f', name], { windowsHide: true });
  const run = spawnSync('docker', ['run', '-d', '--rm', '--pull', 'never', '--name', name, '--network', 'none',
    '-e', 'POSTGRES_HOST_AUTH_METHOD=trust', '--tmpfs', '/var/lib/postgresql/data', IMAGE, '-c', 'fsync=off'],
  { encoding: 'utf8', windowsHide: true });
  if (run.status !== 0) throw new Error(run.stderr);
  // the first start of the image stops once after its set-up: ask over TCP, which only the real one answers
  for (let i = 0; ; i++) {
    const r = spawnSync('docker', ['exec', name, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres'], { windowsHide: true });
    if (r.status === 0) break;
    if (i > 120) throw new Error('Postgres did not start');
    await new Promise((ok) => setTimeout(ok, 250));
  }
  const child = spawn('docker', ['exec', '-i', name, 'psql', '-h', '127.0.0.1', '-U', 'postgres', '-qAtX', '-v', 'VERBOSITY=verbose'],
    { windowsHide: true });
  let out = '';
  let err = '';
  let wake = () => {};
  child.stdout.setEncoding('utf8').on('data', (d) => { out += d; wake(); });
  child.stderr.setEncoding('utf8').on('data', (d) => { err += d; wake(); });
  let last = Promise.resolve();
  let n = 0;

  /** Run SQL; its rows as text lines. An error of the server throws with its message and code. */
  const query = (sql) => {
    const job = last.then(async () => {
      out = ''; err = '';
      const mark = `--done-${++n}--`;
      child.stdin.write(`${sql}\n;\nrollback;\nreset role;\n\\echo ${mark}\n\\warn ${mark}\n`);
      while (!out.includes(mark) || !err.includes(mark)) await new Promise((ok) => { wake = ok; });
      const bad = /(?:ERROR|FATAL):\s+(\w{5}): (.*)/.exec(err);
      if (bad) throw Object.assign(new Error(bad[2]), { code: bad[1], detail: err });
      return out.slice(0, out.indexOf(mark)).trim();
    });
    last = job.catch(() => {});
    return job;
  };

  const claims = (uid, role) => `select set_config('request.jwt.claims', ${lit(uid ? { sub: uid, role } : { role })}, true) \\g /dev/null\n`;

  /** One statement as a signed-in person (uid) or a visitor (null), in a transaction, as PostgREST does it. */
  const as = (uid, sql) => {
    const role = uid ? 'authenticated' : 'anon';
    return query(`begin;\n${claims(uid, role)}set local role ${role};\n${sql}\n;\ncommit;`);
  };

  return {
    name,
    query,
    as,
    /** Call a function the way the app does: named arguments, JSON back. */
    async rpc(uid, fn, args = {}) {
      const list = Object.entries(args).map(([k, v]) => `${k} => ${lit(v)}`).join(', ');
      const text = await as(uid, `select to_json(public.${fn}(${list}))`);
      return text === '' || text === '""' ? null : JSON.parse(text);   // a function without a result: PostgREST says nothing
    },
    /** A connection of its own, for calls at the same moment: `begin()`, then `call()` in that transaction, then `commit()`.
        An error comes back as "!! <message>". */
    side(uid) {
      const c = spawn('docker', ['exec', '-i', name, 'psql', '-h', '127.0.0.1', '-U', 'postgres', '-qAtX', '-v', 'VERBOSITY=verbose'],
        { windowsHide: true });
      let so = '';
      let se = '';
      let ping = () => {};
      let k = 0;
      c.stdout.setEncoding('utf8').on('data', (d) => { so += d; ping(); });
      c.stderr.setEncoding('utf8').on('data', (d) => { se += d; ping(); });
      const run = async (sql) => {
        so = ''; se = '';
        const mark = `--side-${++k}--`;
        c.stdin.write(`${sql}\n;\n\\echo ${mark}\n\\warn ${mark}\n`);
        while (!so.includes(mark) || !se.includes(mark)) await new Promise((ok) => { ping = ok; });
        const bad = /(?:ERROR|FATAL):\s+\w{5}: (.*)/.exec(se);
        return bad ? `!! ${bad[1]}` : so.slice(0, so.indexOf(mark)).trim();
      };
      const role = uid ? 'authenticated' : 'anon';
      return {
        begin: () => run(`begin;\n${claims(uid, role)}set local role ${role}`),
        call: (fn, args = {}) => run(`select to_json(public.${fn}(${Object.entries(args).map(([a, v]) => `${a} => ${lit(v)}`).join(', ')}))`),
        commit: () => run('commit'),
        end: () => c.stdin.end(),
      };
    },
    /** Run a file as the dashboard's SQL Editor does. */
    file: (file) => query(`set role editor;\n${sqlFile(file)}\n;\nreset role;`),
    /** Supabase's own part, and the sync's table (supabase/schema.sql). */
    async base() {
      await query(SUPABASE);
      await query(`set role editor;\n${sqlFile('supabase/schema.sql')}\n;\nreset role;`);
    },
    /** The whole structure as text, to compare before and after. */
    dump: () => spawnSync('docker', ['exec', name, 'pg_dump', '-h', '127.0.0.1', '-U', 'postgres', '-s'],
      { encoding: 'utf8', windowsHide: true, maxBuffer: 1 << 26 }).stdout.replace(/^\\(un)?restrict .*$/gm, ''),
    stop() {
      child.stdin.end();
      spawnSync('docker', ['rm', '-f', name], { windowsHide: true });
    },
  };
}
