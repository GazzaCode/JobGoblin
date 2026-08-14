import test from 'node:test';
import assert from 'node:assert/strict';
import { MultiSourceProvider } from '../src/providers/multiSource.js';

test('keeps healthy sources when another provider fails', async () => {
  const provider = new MultiSourceProvider([
    { name: 'healthy', label: 'Healthy', description: 'Works', website: '#', configured: true, search: async () => [{ externalId: '1' }] },
    { name: 'broken', label: 'Broken', description: 'Fails', website: '#', configured: true, search: async () => { throw new Error('offline'); } },
    { name: 'optional', label: 'Optional', description: 'Needs setup', website: '#', configured: false, search: async () => [] }
  ]);
  const batches = await provider.search({});
  assert.equal(batches.length, 1);
  assert.equal(batches[0].provider, 'healthy');
  const statuses = provider.status();
  assert.equal(statuses.find(source => source.name === 'broken').status, 'error');
  assert.equal(statuses.find(source => source.name === 'optional').status, 'setup-required');
});
