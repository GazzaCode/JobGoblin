import test from 'node:test';
import assert from 'node:assert/strict';
import { AdzunaProvider } from '../src/providers/adzuna.js';

test('mobile preferences add Android and mobile searches without adding Java searches', async () => {
  const provider = new AdzunaProvider({ appId: 'test', appKey: 'test' });
  const queries = [];
  provider.fetchPage = async query => { queries.push(query); return []; };
  await provider.search({ keywords: ['Android', 'mobile development', 'cross-platform mobile development'], selectedFields: ['mobile-development'] });
  assert.ok(queries.includes('Android developer'));
  assert.ok(queries.includes('mobile developer'));
  assert.equal(queries.some(query => /java/i.test(query)), false);
});
