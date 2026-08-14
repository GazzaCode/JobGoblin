import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const port = () => new Promise((resolve, reject) => { const server = net.createServer(); server.once('error', reject); server.listen(0, '127.0.0.1', () => { const value = server.address().port; server.close(error => error ? reject(error) : resolve(value)); }); });
async function ready(baseUrl, child) { for (let i = 0; i < 50; i++) { if (child.exitCode !== null) throw new Error(`API exited with ${child.exitCode}`); try { if ((await fetch(`${baseUrl}/api/health`)).ok) return; } catch {} await new Promise(resolve => setTimeout(resolve, 100)); } throw new Error('API did not start.'); }

test('disposable Smart Job Import API flows from restricted URL through preview, explicit confirmation and duplicate handling', async t => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jobgoblin-import-api-')); const apiPort = await port();
  const child = spawn(process.execPath, ['src/server.js'], { cwd: path.resolve(import.meta.dirname, '..'), env: { ...process.env, PORT: String(apiPort), DATABASE_PATH: path.join(folder, 'test.sqlite'), JOB_IMPORT_AI_FALLBACK: 'false' }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let stderr = ''; child.stderr.on('data', chunk => { stderr += chunk; });
  t.after(async () => { if (child.exitCode === null) child.kill('SIGTERM'); await new Promise(resolve => child.exitCode === null ? child.once('exit', resolve) : resolve()); fs.rmSync(folder, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${apiPort}`; await ready(base, child);
  const request = (route, payload) => fetch(`${base}${route}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
  const restricted = await (await request('/api/job-imports/preview-url', { url: 'https://www.seek.com.au/job/98765432' })).json();
  assert.equal(restricted.policy.status, 'user-assisted-import-required');
  const previewResponse = await request('/api/job-imports/preview-text', { url: 'https://www.seek.com.au/job/98765432', text: 'Job title: Disposable Smart Import Engineer\nCompany: JobGoblin Fixture Co\nLocation: Perth\nEmployment type: Contract\n\nBuild and verify the disposable import fixture.' });
  assert.equal(previewResponse.status, 200, stderr); const preview = await previewResponse.json(); assert.equal(preview.draft.extractionMethod, 'clipboard'); assert.equal(preview.duplicate, null);
  const savedResponse = await request('/api/job-imports/confirm', preview.draft); assert.equal(savedResponse.status, 201, stderr); const saved = await savedResponse.json(); assert.equal(saved.status, 'saved');
  const dashboard = await (await fetch(`${base}/api/dashboard`)).json(); assert.ok(dashboard.jobs.some(job => job.id === saved.id));
  const duplicateResponse = await request('/api/job-imports/confirm', preview.draft); assert.equal(duplicateResponse.status, 409); assert.equal((await duplicateResponse.json()).existingJob.id, saved.id);
});
