import test from 'node:test';
import assert from 'node:assert/strict';
import { assessAustraliaEligibility, classifyJob, matchesEligibleLocation, matchesRelevance, scoreJob, shouldIncludeJob } from '../src/scoring.js';

test('scores transparent preference matches', () => {
  const result = scoreJob({ title: 'Senior Software Engineer', company: 'Acme', description: '', role_type: 'full_time', location: 'Remote', remote: 1, salary_max: 150000, published_at: '2026-08-03T00:00:00Z' }, { keywords: ['software'], roleTypes: ['full_time'], locations: [], remotePreference: 'prefer', minimumSalary: 120000 }, new Date('2026-08-04T00:00:00Z'));
  assert.equal(result.score, 77); assert.equal(result.reasons.length, 6);
});

test('preferred locations outweigh generic remote jobs', () => {
  const preferences = { keywords: ['software'], selectedFields: [], roleTypes: [], locations: ['Perth', 'Australia'], favourLocations: true, remotePreference: 'prefer', minimumSalary: 0 };
  const local = scoreJob({ title: 'Software Engineer', location: 'Perth, Australia', remote: 1, published_at: '2026-08-01' }, preferences, new Date('2026-08-20'));
  const overseas = scoreJob({ title: 'Software Engineer', location: 'USA only', remote: 1, published_at: '2026-08-01' }, preferences, new Date('2026-08-20'));
  assert.ok(local.score > overseas.score); assert.equal(local.locationMatch, true); assert.equal(overseas.locationMatch, false);
});

test('strict relevance uses the job title and selected fields', () => {
  const preferences = { keywords: ['software'], selectedFields: ['devops'], strictRelevance: true, includeContract: true, includeFreelance: true, remotePreference: 'prefer' };
  assert.equal(matchesRelevance({ title: 'Senior DevOps Engineer' }, preferences), true);
  assert.equal(shouldIncludeJob({ title: 'Office Assistant', description: 'Uses software', remote: true }, preferences), false);
});

test('contract and freelance work is classified and can be excluded', () => {
  assert.equal(classifyJob({ title: 'Java Developer', role_type: 'contract' }).categoryKey, 'contract');
  assert.equal(classifyJob({ title: 'Freelance .NET Engineer', role_type: '' }).categoryKey, 'freelance');
  assert.equal(shouldIncludeJob({ title: 'Java Developer', role_type: 'contract', remote: true }, { strictRelevance: false, includeContract: false, includeFreelance: true, remotePreference: 'prefer' }), false);
});

test('previously discussed jobs bypass feed filters and receive priority', () => {
  const job = { provider: 'discussed', title: 'Historical specialist role', location: 'Perth', role_type: 'contract', remote: false, published_at: null };
  const preferences = { strictRelevance: true, keywords: ['software'], selectedFields: [], includeContract: false, includeFreelance: false, remotePreference: 'only', locations: ['Perth'], favourLocations: true };
  assert.equal(shouldIncludeJob(job, preferences), true);
  const result = scoreJob(job, preferences, new Date('2026-08-05'));
  assert.equal(result.previouslyDiscussed, true); assert.ok(result.score >= 100);
});

test('target profile recognises MAUI, cloud integration, AI and spatial roles', () => {
  const preferences = { keywords: [], selectedFields: ['dotnet-mobile', 'cloud-integration', 'ai-engineering', 'spatial-software'] };
  for (const title of ['Senior .NET MAUI Developer', 'Backend Integration Developer', 'AI Software Engineer', 'Senior Spatial Modelling Engineer']) {
    assert.equal(matchesRelevance({ title }, preferences), true, title);
  }
});

test('Android and cross-platform mobile experience admits mobile roles without boosting Java-only roles', () => {
  const mobilePreferences = { keywords: ['Android', 'mobile development', 'cross-platform mobile development'], selectedFields: ['mobile-development'], strictRelevance: true, includeContract: true, includeFreelance: true, remotePreference: 'neutral' };
  const androidRole = { title: 'Android-focused Full Stack Mobile Developer', role_type: 'full_time', remote: false, published_at: null };
  assert.equal(shouldIncludeJob(androidRole, mobilePreferences), true);
  assert.ok(scoreJob(androidRole, mobilePreferences).score > 0);

  const javaOnlyRole = { title: 'Senior Java Developer', role_type: 'full_time', remote: false, published_at: null };
  assert.equal(shouldIncludeJob(javaOnlyRole, mobilePreferences), false);
  assert.equal(scoreJob(javaOnlyRole, mobilePreferences).score, scoreJob(javaOnlyRole, { ...mobilePreferences, keywords: [], selectedFields: [] }).score);
});

test('contract preference boosts matching contract jobs', () => {
  const base = { title: 'Backend Integration Developer', location: 'Perth', remote: false, published_at: null };
  const preferences = { keywords: ['integration'], selectedFields: [], locations: ['Perth'], favourLocations: true, remotePreference: 'neutral', preferContract: true };
  const contract = scoreJob({ ...base, role_type: 'contract' }, preferences);
  const permanent = scoreJob({ ...base, role_type: 'full_time' }, preferences);
  assert.equal(contract.score - permanent.score, 25);
});

test('location eligibility keeps Australian and worldwide roles but rejects overseas-only roles', () => {
  const preferences = { locations: ['Perth', 'Western Australia', 'Australia', 'New South Wales'] };
  assert.equal(matchesEligibleLocation({ location: 'Perth, WA' }, preferences), true);
  assert.equal(matchesEligibleLocation({ location: 'Worldwide' }, preferences), true);
  assert.equal(matchesEligibleLocation({ location: 'Americas, Europe, Asia, Africa, Oceania' }, preferences), true);
  assert.equal(matchesEligibleLocation({ location: 'Brazil' }, preferences), false);
  assert.equal(matchesEligibleLocation({ location: 'Europe only' }, preferences), false);
});

test('Australia eligibility is explicit and understandable', () => {
  const preferences = { locations: ['Perth', 'Western Australia', 'Australia'] };
  assert.deepEqual(assessAustraliaEligibility({ location: 'Perth, WA', remote: false }, preferences), { eligibility: 'eligible', eligibilityLabel: 'Perth / WA', workScope: 'perth' });
  assert.equal(assessAustraliaEligibility({ location: 'APAC', remote: true }, preferences).eligibilityLabel, 'Australia accepted');
  assert.equal(assessAustraliaEligibility({ location: 'Remote - location not stated', remote: true }, preferences).eligibility, 'unclear');
  assert.equal(assessAustraliaEligibility({ location: 'United States only', remote: true }, preferences).eligibility, 'ineligible');
  assert.equal(assessAustraliaEligibility({ location: 'EMEA', remote: true, description: 'Work from anywhere within the EMEA region' }, preferences).eligibility, 'ineligible');
});
