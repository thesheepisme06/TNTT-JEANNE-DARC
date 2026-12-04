import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const serverPath = fileURLToPath(new URL('../backend/server.mjs', import.meta.url));

export async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), 'tntt-academic-test-'));
  const child = spawn(process.execPath, [serverPath, '--academic-demo', '--next-port'], {
    cwd: dir, env: { ...process.env, PORT: '0', APP_ORIGIN: '', GOOGLE_CLIENT_ID: '', GOOGLE_CLIENT_SECRET: '' }, stdio: ['ignore','pipe','pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (chunk) => { stderr += chunk; });
  const close = async () => {
    if (child.exitCode === null && child.signalCode === null) { const stopped = once(child, 'exit'); child.kill(); await stopped; }
    assert(resolve(dir).startsWith(resolve(tmpdir(), 'tntt-academic-test-')));
    await rm(dir, { recursive: true, force: true });
  };
  let address;
  try {
    address = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out starting fixture: '+stderr)), 12000);
      child.once('error', (error) => { clearTimeout(timer); reject(error); });
      child.once('exit', (code) => { clearTimeout(timer); reject(new Error(`Fixture exited ${code}: ${stderr}`)); });
      let output = '';
      child.stdout.on('data', (chunk) => {
        output += chunk;
        const match = /http:\/\/localhost:\d+/.exec(output);
        if (match) { clearTimeout(timer); resolve(match[0]); }
      });
    });
  } catch (error) { await close(); throw error; }
  function send(path, { method = 'GET', data, cookie } = {}) {
    return fetch(`${address}/api/${path}`, { method, headers: { ...(cookie ? { Cookie: cookie } : {}),
      ...(method !== 'GET' ? { Origin: address, 'Content-Type': 'application/json' } : {}) },
      ...(data !== undefined ? { body: JSON.stringify(data) } : {}) });
  }
  async function login(email) {
    const response = await send('academic-demo/login', { method:'POST', data:{ email } });
    if (response.status !== 200) throw new Error(`Fixture login failed (${response.status})`);
    const cookie = response.headers.get('set-cookie').split(';')[0];
    return (path, method = 'GET', data) => send(path, { method, data, cookie });
  }
  return { send, login, close, dir, address };
}
