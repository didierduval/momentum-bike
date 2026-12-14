// The project's own small server for the scripts here: starts it on a free port, stops it again.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export async function serve(port = 5214) {
  const url = `http://localhost:${port}/`;
  const up = () => fetch(`${url}index.html`, { method: 'HEAD' }).then((r) => r.ok, () => false);
  if (await up()) return { url, stop() {} };
  const proc = spawn(process.execPath, [fileURLToPath(new URL('../serve.mjs', import.meta.url)), String(port)], { stdio: 'ignore' });
  for (let i = 0; i < 100 && !(await up()); i += 1) await new Promise((done) => setTimeout(done, 50));
  return { url, stop() { proc.kill(); } };
}
