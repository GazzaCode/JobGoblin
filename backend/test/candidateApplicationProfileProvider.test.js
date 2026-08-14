import assert from 'node:assert/strict';
import test from 'node:test';
import { createCandidateApplicationProfileProvider } from '../src/candidateProfile/candidateApplicationProfileProvider.js';

test('infers only safe basic values and rejects incomplete phone numbers', async () => {
  const store = { getApplicationProfile() { return {}; } };
  const candidateProfileProvider = { async getProfile() { return { sourceId: 'master:1', contentText: 'ALEX JORDAN MORGAN\nalex@example.com\n04 401 995\nPerth WA' }; } };
  const profile = await createCandidateApplicationProfileProvider({ store, candidateProfileProvider }).getValues();
  assert.equal(profile.firstName, 'ALEX'); assert.equal(profile.lastName, 'JORDAN MORGAN');
  assert.equal(profile.email, 'alex@example.com'); assert.equal(profile.phone, '');
  assert.equal(profile.city, 'Perth'); assert.equal(profile.state, 'Western Australia'); assert.equal(profile.country, 'Australia');
});

test('explicit verified application values override inferred resume values', async () => {
  const store = { getApplicationProfile() { return { firstName: 'Alex', phone: '0400000000', workRights: 'Yes' }; } };
  const candidateProfileProvider = { async getProfile() { return { sourceId: 'master:1', contentText: 'OTHER NAME\nother@example.com' }; } };
  const profile = await createCandidateApplicationProfileProvider({ store, candidateProfileProvider }).getValues();
  assert.equal(profile.firstName, 'Alex'); assert.equal(profile.phone, '0400000000'); assert.equal(profile.workRights, 'Yes');
});
