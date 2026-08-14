import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

async function availablePort() {
  return new Promise((resolve, reject) => {
    const listener = net.createServer();
    listener.once('error', reject);
    listener.listen(0, '127.0.0.1', () => {
      const port = listener.address().port;
      listener.close(error => error ? reject(error) : resolve(port));
    });
  });
}

async function waitForApi(baseUrl, child) {
  for (let attempt = 0; attempt < 50; attempt++) {
    if (child.exitCode !== null) throw new Error(`Disposable API exited with code ${child.exitCode}.`);
    try { if ((await fetch(`${baseUrl}/api/health`)).ok) return; } catch { /* Server is still starting. */ }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Disposable API did not start in time.');
}

test('HTTP API updates an outcome and deletes a job regardless of application status', async t => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jobgoblin-management-api-'));
  const port = await availablePort();
  const child = spawn(process.execPath, ['src/server.js'], {
    cwd: path.resolve(import.meta.dirname, '..'),
    env: { ...process.env, PORT: String(port), DATABASE_PATH: path.join(folder, 'test.sqlite') },
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true
  });
  let stderr = '';
  child.stderr.on('data', chunk => { stderr += chunk; });
  t.after(async () => {
    if (child.exitCode === null) child.kill('SIGTERM');
    await new Promise(resolve => child.exitCode === null ? child.once('exit', resolve) : resolve());
    fs.rmSync(folder, { recursive: true, force: true });
  });

  const baseUrl = `http://127.0.0.1:${port}`;
  await waitForApi(baseUrl, child);
  const unsafeResponse = await fetch(`${baseUrl}/api/jobs`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: 'Unsafe URL Test', company: 'JobGoblin Test', url: 'http://127.0.0.1:4400' }) });
  assert.equal(unsafeResponse.status, 400);
  assert.match((await unsafeResponse.json()).error, /valid external HTTP or HTTPS/);
  const createdResponse = await fetch(`${baseUrl}/api/jobs`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: 'Disposable API Test', company: 'JobGoblin Test' }) });
  assert.equal(createdResponse.status, 201, stderr);
  const created = await createdResponse.json();
  const jobUrl = `${baseUrl}/api/jobs/${encodeURIComponent(created.id)}`;

  for (const unsafeUrl of ['http://localhost:4400/job/1', 'http://192.168.1.20/job/1', '/job/1', 'not a url']) {
    const response = await fetch(`${jobUrl}/advert-url`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url: unsafeUrl }) });
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /safe public HTTP or HTTPS/);
  }
  const searchResponse = await fetch(`${jobUrl}/advert-url`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url: 'https://www.google.com/search?q=disposable+api+test' }) });
  assert.equal(searchResponse.status, 400);
  assert.match((await searchResponse.json()).error, /direct job advert URL/);
  const directAdvertUrl = 'https://jobs.example.com/roles/software-developer-123';
  const advertResponse = await fetch(`${jobUrl}/advert-url`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url: directAdvertUrl }) });
  assert.equal(advertResponse.status, 200);
  const updatedAdvert = await advertResponse.json();
  assert.equal(updatedAdvert.advertUrl, directAdvertUrl);
  assert.equal(updatedAdvert.advertLinkType, 'direct');
  assert.equal((await (await fetch(jobUrl)).json()).url, directAdvertUrl);

  assert.equal((await fetch(`${jobUrl}/outcome`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ outcome: 'unsuccessful' }) })).status, 200);
  const dashboard = await (await fetch(`${baseUrl}/api/dashboard`)).json();
  assert.equal(dashboard.jobs.find(job => job.id === created.id).outcome, 'unsuccessful');
  assert.equal(dashboard.jobs.find(job => job.id === created.id).advertUrl, directAdvertUrl);
  const savedJobs = await (await fetch(`${baseUrl}/api/jobs?status=saved`)).json();
  assert.equal(savedJobs.items.find(job => job.id === created.id).outcome, 'unsuccessful', 'setting an outcome must not hide a saved job from Job Search');

  assert.equal((await fetch(`${jobUrl}/status`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: 'new' }) })).status, 200);
  assert.equal((await fetch(jobUrl, { method: 'DELETE' })).status, 200);
  assert.equal((await fetch(jobUrl)).status, 404);
});
