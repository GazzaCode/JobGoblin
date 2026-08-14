import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStore } from '../src/db.js';
import { extractFromHtml, extractFromText } from '../src/jobImport/extract.js';
import { fetchJobPage, isPrivateAddress, validatePublicUrl } from '../src/jobImport/safeFetch.js';
import { classifyJobSource } from '../src/jobImport/sourcePolicy.js';
import { validateAiImport } from '../src/jobImport/schema.js';
import { createJobImportService } from '../src/jobImport/jobImportService.js';

const publicLookup = async () => [{ address: '93.184.216.34', family: 4 }];
const response = (body, options = {}) => new Response(body, { status: options.status || 200, headers: { 'content-type': options.contentType || 'text/html; charset=utf-8', ...(options.headers || {}) } });

test('extracts a strict JobPosting preview from JSON-LD', () => {
  const html = `<html><body><script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'JobPosting', title: 'Senior Engineer', hiringOrganization: { name: 'Example Pty Ltd' }, jobLocation: { address: { addressLocality: 'Perth', addressRegion: 'WA', addressCountry: 'AU' } }, baseSalary: { currency: 'AUD', value: { minValue: 120000, maxValue: 140000, unitText: 'YEAR' } }, employmentType: 'FULL_TIME', validThrough: '2026-09-01', description: '<p>Build reliable software.</p>' })}</script></body></html>`;
  const draft = extractFromHtml(html, { url: 'https://jobs.example.com/1', source: 'jobs.example.com' });
  assert.equal(draft.extractionMethod, 'json-ld'); assert.equal(draft.title, 'Senior Engineer'); assert.equal(draft.company, 'Example Pty Ltd');
  assert.match(draft.location, /Perth/); assert.match(draft.salaryText, /120000/); assert.equal(draft.description, 'Build reliable software.'); assert.deepEqual(draft.warnings, []);
});

test('finds JobPosting among multiple JSON-LD blocks and safely falls back from malformed JSON-LD', () => {
  const multiple = `<script type="application/ld+json">{"@type":"Organization","name":"Other"}</script><script type="application/ld+json">{"@graph":[{"@type":"JobPosting","title":"Developer","hiringOrganization":{"name":"Acme"},"description":"Write code"}]}</script>`;
  assert.equal(extractFromHtml(multiple).title, 'Developer');
  const malformed = `<html><head><script type="application/ld+json">{broken</script><meta property="og:title" content="Platform Engineer at Example Co"><meta name="description" content="Short summary"></head><body><main><h1>Platform Engineer</h1><p>Complete visible advert content.</p></main></body></html>`;
  const draft = extractFromHtml(malformed);
  assert.equal(draft.extractionMethod, 'open-graph'); assert.equal(draft.title, 'Platform Engineer'); assert.equal(draft.company, 'Example Co'); assert.match(draft.description, /Complete visible advert/);
});

test('extracts basic public HTML and clipboard text while warning about missing core fields', () => {
  const html = extractFromHtml('<html><body><main><h1>Backend Developer</h1><p>Build APIs for customers.</p></main></body></html>');
  assert.equal(html.extractionMethod, 'visible-content'); assert.equal(html.title, 'Backend Developer'); assert.ok(html.warnings.some(item => /Company/.test(item)));
  const clipboard = extractFromText('Job title: Mobile Developer\nCompany: Acme\nLocation: Perth\nSalary: $900/day\nEmployment type: Contract\n\nBuild mobile products.');
  assert.equal(clipboard.title, 'Mobile Developer'); assert.equal(clipboard.company, 'Acme'); assert.equal(clipboard.salaryText, '$900/day'); assert.equal(clipboard.extractionMethod, 'clipboard');
});

test('classifies SEEK and LinkedIn as user-assisted without calling the fetcher', async () => {
  for (const url of ['https://www.seek.com.au/job/123', 'https://au.linkedin.com/jobs/view/123']) {
    assert.equal(classifyJobSource(url).status, 'user-assisted-import-required');
    let fetched = false;
    const service = createJobImportService({ store: { findImportDuplicate: () => null }, fetchPage: async () => { fetched = true; } });
    const preview = await service.previewUrl(url);
    assert.equal(preview.policy.status, 'user-assisted-import-required'); assert.equal(fetched, false);
  }
});

test('permitted public URL produces an unsaved editable preview through the staged service', async () => {
  const service = createJobImportService({
    store: { findImportDuplicate: () => null },
    fetchPage: async url => ({ url, contentType: 'text/html', html: '<script type="application/ld+json">{"@type":"JobPosting","title":"Public Fixture Engineer","hiringOrganization":{"name":"Fixture Co"},"description":"Build public fixture software."}</script>' })
  });
  const result = await service.previewUrl('https://careers.fixture.example/jobs/123');
  assert.equal(result.policy.status, 'automatic-import-supported'); assert.equal(result.draft.extractionMethod, 'json-ld'); assert.equal(result.draft.title, 'Public Fixture Engineer'); assert.equal(result.duplicate, null);
});

test('rejects local, IPv4, IPv6 and DNS-private destinations', async () => {
  for (const address of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.1.1', '::1', 'fc00::1', 'fe80::1']) assert.equal(isPrivateAddress(address), true);
  await assert.rejects(validatePublicUrl('http://localhost/job'), /private-network/);
  await assert.rejects(validatePublicUrl('http://127.0.0.1/job'), /private-network/);
  await assert.rejects(validatePublicUrl('http://[::1]/job'), /private-network/);
  await assert.rejects(validatePublicUrl('https://public.example/job', { lookup: async () => [{ address: '192.168.1.5', family: 4 }] }), /private-network/);
});

test('safe fetch enforces content type, size, timeout, redirects and redirect revalidation', async () => {
  await assert.rejects(fetchJobPage('https://public.example/job', { lookup: publicLookup, fetchImpl: async () => response('pdf', { contentType: 'application/pdf' }) }), error => error.code === 'UNSUPPORTED_CONTENT_TYPE');
  await assert.rejects(fetchJobPage('https://public.example/job', { lookup: publicLookup, maxBytes: 5, fetchImpl: async () => response('123456') }), error => error.code === 'RESPONSE_TOO_LARGE');
  await assert.rejects(fetchJobPage('https://public.example/job', { lookup: publicLookup, timeoutMs: 10, fetchImpl: async (_url, options) => new Promise((resolve, reject) => options.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))) }), error => error.code === 'TIMEOUT');
  await assert.rejects(fetchJobPage('https://public.example/job', { lookup: publicLookup, maxRedirects: 1, fetchImpl: async () => response('', { status: 302, headers: { location: 'https://public.example/again' } }) }), error => error.code === 'TOO_MANY_REDIRECTS');
  await assert.rejects(fetchJobPage('https://public.example/job', { lookup: async host => [{ address: host === 'private.example' ? '10.0.0.2' : '93.184.216.34', family: 4 }], fetchImpl: async () => response('', { status: 302, headers: { location: 'http://private.example/job' } }) }), /private-network/);
});

test('AI output is strictly validated', () => {
  assert.equal(validateAiImport({ title: 'Engineer', company: 'Acme', description: 'Build things' }).extractionMethod, 'ai');
  assert.throws(() => validateAiImport({ title: 'Engineer', company: 'Acme', description: 'Build things', injected: true }), /unsupported fields/);
  assert.throws(() => validateAiImport({ title: 'Engineer', company: 'Acme', description: 'Build things', url: 'file:///secret' }), /safe HTTP/);
});

test('confirmed imports persist after reopen and duplicate checks prefer URL then company-title', t => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jobgoblin-smart-import-')); const databasePath = path.join(folder, 'test.sqlite');
  let store = createStore(databasePath); const service = createJobImportService({ store });
  const saved = service.confirm({ title: 'Senior Engineer', company: 'Example Pty Ltd', location: 'Perth', salaryText: '$140k', employmentType: 'Full time', closingDate: '2026-09-01', url: 'https://jobs.example.com/role/1?utm_source=test', description: 'Build production software.', source: 'jobs.example.com', extractionMethod: 'json-ld', warnings: [] });
  assert.equal(saved.status, 'saved'); assert.equal(JSON.parse(saved.raw_json).smartImport, true); store.close();
  store = createStore(databasePath); t.after(() => { store.close(); fs.rmSync(folder, { recursive: true, force: true }); });
  assert.equal(store.getJob(saved.id).description, 'Build production software.');
  assert.equal(store.findImportDuplicate({ normalizedUrl: 'https://jobs.example.com/role/1', title: '', company: '' }).id, saved.id);
  assert.equal(store.findImportDuplicate({ normalizedUrl: '', title: 'senior engineer', company: 'example' }).id, saved.id);
  assert.throws(() => createJobImportService({ store }).confirm({ title: 'Senior Engineer', company: 'Example', description: 'Duplicate', url: 'https://other.example/job', source: 'Other', extractionMethod: 'manual' }), error => error.statusCode === 409 && error.existingJob.id === saved.id);
  assert.throws(() => createJobImportService({ store }).confirm({ title: 'Local Engineer', company: 'Local', description: 'Unsafe', url: 'http://127.0.0.1/job', source: 'Manual', extractionMethod: 'manual' }), error => error.statusCode === 400);
});
