import test from 'node:test';
import assert from 'node:assert/strict';
import { RemoteOkProvider } from '../src/providers/remoteOk.js';

test('Remote OK adapter ignores legal metadata and normalises listings', async t => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async () => ({ ok: true, json: async () => [
    { legal: 'metadata' },
    { id: 7, position: 'C# Developer', company: 'Example', location: 'Worldwide', tags: ['dev', 'contract'], date: '2026-08-10', url: 'https://remoteok.com/jobs/7', description: '<p>Build APIs</p>', salary_min: 100000, salary_max: 130000 }
  ] });
  const jobs = await new RemoteOkProvider().search();
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].title, 'C# Developer');
  assert.equal(jobs[0].roleType, 'contract');
  assert.equal(jobs[0].description, 'Build APIs');
});
