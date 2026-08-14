import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStore } from '../src/db.js';
import { classifyAdvertLink, createJobService } from '../src/jobService.js';

test('distinguishes direct adverts from intentional search fallbacks', () => {
  assert.deepEqual(classifyAdvertLink({ url: 'https://au.seek.com/job/93771270?type=standard' }), {
    advertUrl: 'https://au.seek.com/job/93771270?type=standard', advertFallbackUrl: null, advertLinkType: 'direct', listingSearchUrl: false
  });
  assert.deepEqual(classifyAdvertLink({ url: 'https://www.seek.com.au/.net-maui-developer-jobs/in-All-Perth-WA', raw_json: JSON.stringify({ listingSearchUrl: true }) }), {
    advertUrl: null, advertFallbackUrl: 'https://www.seek.com.au/.net-maui-developer-jobs/in-All-Perth-WA', advertLinkType: 'search', listingSearchUrl: true
  });
  assert.equal(classifyAdvertLink({ url: 'https://www.google.com/search?q=example+engineering' }).advertLinkType, 'search');
  assert.equal(classifyAdvertLink({ url: 'https://www.linkedin.com/jobs/search/?keywords=developer' }).advertLinkType, 'search');
  assert.equal(classifyAdvertLink({ url: 'not a url' }).advertLinkType, 'unavailable');
});

test('never exposes local or relative advert links and offers an intentional external search', () => {
  for (const url of ['http://127.0.0.1:4400', 'http://localhost:4400', 'http://192.168.1.20/job/1', 'http://[::1]/job/1', 'https://example..com/job/1', '/jobs/123']) {
    const result = classifyAdvertLink({ title: 'Senior .NET Angular Developer', company: 'Example Engineering', location: 'Perth', url });
    assert.equal(result.advertUrl, null);
    assert.equal(result.advertLinkType, 'unavailable');
    assert.match(result.advertFallbackUrl, /^https:\/\/www\.google\.com\/search\?q=/);
    assert.equal(result.listingSearchUrl, false);
  }
});

test('concurrent first-load refreshes share one provider request', async () => {
  let calls = 0, jobs = [];
  const store = { countJobs: () => jobs.length, startRun: () => 1, finishRun: () => {}, getPreferences: () => ({ keywords: [] }), upsertJobs: value => { jobs = value.map(j => ({ ...j, id: j.externalId, provider: 'test', external_id: j.externalId, status: 'new', remote: 1, published_at: j.publishedAt, role_type: null })); return jobs.length; }, listJobs: () => jobs, latestRun: () => null };
  const provider = { name: 'test', label: 'Test', search: async () => { calls++; await new Promise(r => setTimeout(r, 20)); return [{ externalId: '1', title: 'Developer', company: 'A', publishedAt: new Date().toISOString() }]; } };
  const service = createJobService(store, provider); await Promise.all([service.dashboard(), service.dashboard()]); assert.equal(calls, 1);
});

test('returns ranked jobs in stable server-side pages', async () => {
  const jobs = Array.from({ length: 30 }, (_, index) => ({
    id: `test:${index}`, external_id: String(index), provider: 'test', title: `Software Engineer ${index}`,
    company: 'Example', location: 'Perth, WA', remote: 0, role_type: 'full_time', status: 'new',
    published_at: `2026-08-${String((index % 28) + 1).padStart(2, '0')}T00:00:00Z`
  }));
  const store = {
    countJobs: () => jobs.length, listJobs: () => jobs, latestRun: () => null,
    getPreferences: () => ({ keywords: ['software'], selectedFields: [], locations: ['Perth'], favourLocations: true, strictRelevance: true, includeContract: true, includeFreelance: true }),
    getMasterResume: () => null
  };
  const provider = { name: 'test', label: 'Test', search: async () => [] };
  const service = createJobService(store, provider);
  const first = await service.listJobs({ limit: 12 });
  const second = await service.listJobs({ offset: 12, limit: 12 });
  assert.equal(first.items.length, 12);
  assert.equal(first.pagination.total, 30);
  assert.equal(first.pagination.hasMore, true);
  assert.equal(second.items.length, 12);
  assert.notEqual(first.items[0].id, second.items[0].id);
});

test('deduplicates cross-source listings while preserving saved state and builds a daily shortlist', async () => {
  const jobs = [
    { id: 'one:1', provider: 'one', title: 'Senior Software Engineer', company: 'Acme Pty Ltd', location: 'Perth, WA', remote: 0, role_type: 'full_time', status: 'new', published_at: '2026-08-09' },
    { id: 'two:9', provider: 'two', title: 'Senior Software Engineer', company: 'Acme', location: 'Perth, WA', remote: 0, role_type: 'full_time', status: 'saved', published_at: '2026-08-10' },
    { id: 'two:10', provider: 'two', title: 'Backend Developer', company: 'Other', location: 'Australia', remote: 1, role_type: 'contract', status: 'new', published_at: '2026-08-10' }
  ];
  const store = {
    countJobs: () => jobs.length, listJobs: () => jobs, latestRun: () => null, getMasterResume: () => null,
    getPreferences: () => ({ keywords: ['software', 'developer'], selectedFields: [], locations: ['Perth', 'Australia'], favourLocations: true, strictRelevance: true, includeContract: true, includeFreelance: true, dailyShortlistSize: 5 })
  };
  const service = createJobService(store, { name: 'test', label: 'Test', search: async () => [] });
  const page = await service.listJobs({ shortlistOnly: true });
  assert.equal(page.pagination.total, 2);
  const duplicate = page.items.find(job => job.title === 'Senior Software Engineer');
  assert.equal(duplicate.status, 'saved');
  assert.equal(duplicate.duplicateCount, 2);
  assert.deepEqual(duplicate.duplicateSources.sort(), ['one', 'two']);
  assert.ok(page.items.every(job => job.dailyShortlist));
});

test('deduplication retains the best direct original advert URL', async () => {
  const jobs = [
    { id: 'history:1', provider: 'history', title: 'Mobile Developer', company: 'Example Pty Ltd', location: 'Perth, WA', remote: 0, role_type: 'contract', status: 'applied', url: 'https://www.seek.com.au/mobile-developer-jobs/in-All-Perth-WA', raw_json: JSON.stringify({ listingSearchUrl: true }) },
    { id: 'feed:2', provider: 'feed', title: 'Mobile Developer', company: 'Example', location: 'Perth, WA', remote: 0, role_type: 'contract', status: 'new', url: 'https://au.seek.com/job/93771270', raw_json: '{}' }
  ];
  const store = {
    countJobs: () => jobs.length, listJobs: () => jobs, latestRun: () => null, getMasterResume: () => null,
    getPreferences: () => ({ keywords: ['developer'], selectedFields: [], locations: ['Perth'], favourLocations: true, strictRelevance: true, includeContract: true, includeFreelance: true, dailyShortlistSize: 5 })
  };
  const service = createJobService(store, { name: 'test', label: 'Test', search: async () => [] });
  const page = await service.listJobs({ status: 'applied' });
  assert.equal(page.items[0].status, 'applied');
  assert.equal(page.items[0].advertUrl, 'https://au.seek.com/job/93771270');
  assert.equal(page.items[0].advertFallbackUrl, 'https://www.seek.com.au/mobile-developer-jobs/in-All-Perth-WA');
  assert.equal(page.items[0].listingSearchUrl, false);
});

test('deduplication retains the safe generated fallback for duplicate local URLs', async () => {
  const jobs = [
    { id: 'manual:1', provider: 'manual', title: 'Senior .NET Angular Developer', company: 'Example Engineering', location: 'Perth', remote: 0, status: 'saved', url: 'http://127.0.0.1:4400' },
    { id: 'manual:2', provider: 'manual', title: 'Senior .NET Angular Developer', company: 'Example Engineering', location: 'Perth', remote: 0, status: 'saved', url: 'http://127.0.0.1:4400' }
  ];
  const store = {
    countJobs: () => jobs.length, listJobs: () => jobs, latestRun: () => null, getMasterResume: () => null,
    getPreferences: () => ({ keywords: ['developer'], selectedFields: [], locations: ['Perth'], favourLocations: true, strictRelevance: true, includeContract: true, includeFreelance: true })
  };
  const service = createJobService(store, { name: 'test', label: 'Test', search: async () => [] });
  const page = await service.listJobs({ status: 'saved' });
  assert.equal(page.items[0].advertUrl, null);
  assert.match(page.items[0].advertFallbackUrl, /^https:\/\/www\.google\.com\/search\?q=/);
  assert.equal(page.items[0].advertLinkType, 'unavailable');
});

test('a manually created application remains visible after the database is reopened', async t => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jobgoblin-manual-job-'));
  const databasePath = path.join(folder, 'test.sqlite');
  const externalId = '93771270';
  const url = 'https://au.seek.com/job/93771270?ref=search-standalone&type=standard&origin=jobTitle';
  const createdStore = createStore(databasePath);

  createdStore.createManualJob({
    id: `manual:${externalId}`,
    externalId,
    title: 'Software Developer',
    company: 'PhotoSKU',
    location: '',
    url,
    description: 'Develop software that supports asset health and performance.',
    status: 'saved'
  });
  createdStore.close();

  const reopenedStore = createStore(databasePath);
  t.after(() => { reopenedStore.close(); fs.rmSync(folder, { recursive: true, force: true }); });
  const service = createJobService(reopenedStore, { name: 'test', label: 'Test', search: async () => [] });

  const dashboard = await service.dashboard();
  const application = dashboard.jobs.find(job => job.id === `manual:${externalId}`);
  assert.ok(application);
  assert.equal(application.status, 'saved');
  assert.equal(application.url, url);

  const page = await service.listJobs({ status: 'saved' });
  assert.ok(page.items.some(job => job.id === application.id));
});

test('a manually supplied advert URL survives provider refresh and reopening SQLite', async t => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jobgoblin-advert-url-'));
  const databasePath = path.join(folder, 'test.sqlite');
  const sourceJob = { externalId: 'previous-role', title: 'Backend Developer', company: 'Example', location: 'Perth', remote: false, roleType: 'contract', salaryMin: null, salaryMax: null, salaryText: '', publishedAt: null, url: 'https://www.google.com/search?q=backend+developer', description: 'Backend role', raw: { listingSearchUrl: true } };
  const directUrl = 'https://jobs.example.com/backend-developer-123';
  const store = createStore(databasePath);
  store.upsertJobs([sourceJob], 'discussed');
  const id = 'discussed:previous-role';
  store.updateJobAdvertUrl(id, directUrl);
  store.upsertJobs([sourceJob], 'discussed');
  assert.equal(store.getJob(id).url, directUrl);
  store.close();

  const reopened = createStore(databasePath);
  t.after(() => { reopened.close(); fs.rmSync(folder, { recursive: true, force: true }); });
  const saved = reopened.getJob(id);
  assert.equal(saved.url, directUrl);
  assert.equal(classifyAdvertLink(saved).advertUrl, directUrl);
});
