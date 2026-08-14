import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createStore } from '../src/db.js';
import { createJobAnalysisService } from '../src/jobAnalysis/jobAnalysisService.js';
import { ANALYSIS_PROMPT_VERSION, ANALYSIS_SCHEMA_VERSION } from '../src/jobAnalysis/schema.js';

function fixture(score = 82) {
  return {
    matchScore: score, recommendation: score >= 90 ? 'StrongApply' : 'Apply',
    summary: 'The verified resume evidence supports the core role requirements.',
    requiredSkills: ['C#', 'Angular'], preferredSkills: ['Azure'],
    matchedSkills: ['C#', 'Angular', 'Imaginary Platform'], missingSkills: ['Azure'],
    responsibilities: ['Build maintainable software'], risks: ['Azure is not evidenced'],
    reasons: ['C# and Angular are explicitly supported by the master resume.']
  };
}

function setup() {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'job-analysis-'));
  const store = createStore(path.join(folder, 'test.sqlite'));
  store.createManualJob({ id: 'manual:123', externalId: '123', title: 'Software Engineer', company: 'Example Co', description: 'Build C# and Angular software with Azure.', status: 'saved' });
  const candidateProfileProvider = { async getProfile() { return { contentText: 'Alex Developer\nExperienced with C# and Angular applications.' }; } };
  const metadata = { provider: 'test-provider', model: 'test-model-v1', promptVersion: ANALYSIS_PROMPT_VERSION, schemaVersion: ANALYSIS_SCHEMA_VERSION };
  return { folder, store, candidateProfileProvider, metadata };
}

test('preserves successful analysis history and identifies the latest result', async t => {
  const context = setup();
  t.after(() => { context.store.close(); fs.rmSync(context.folder, { recursive: true, force: true }); });
  let score = 82;
  const analysisProvider = { metadata: context.metadata, async analyse() { return fixture(score); } };
  const service = createJobAnalysisService({ ...context, analysisProvider, logger: {} });

  const first = await service.analyseJob('manual:123');
  score = 91;
  const second = await service.analyseJob('manual:123');
  const history = service.history('manual:123');

  assert.equal(history.length, 2);
  assert.equal(service.latest('manual:123').id, second.id);
  assert.equal(history[1].id, first.id);
  assert.deepEqual(second.matchedSkills, ['C#', 'Angular']);
  assert.ok(second.missingSkills.includes('Imaginary Platform'));
  assert.equal(second.provider, 'test-provider');
  assert.equal(second.model, 'test-model-v1');
  assert.equal(second.promptVersion, ANALYSIS_PROMPT_VERSION);
  assert.equal(second.schemaVersion, ANALYSIS_SCHEMA_VERSION);
  assert.ok(second.createdAt);
});

test('a failed regeneration never removes the previous successful analysis', async t => {
  const context = setup();
  t.after(() => { context.store.close(); fs.rmSync(context.folder, { recursive: true, force: true }); });
  let fail = false;
  const analysisProvider = { metadata: context.metadata, async analyse() { if (fail) throw new Error('provider unavailable'); return fixture(); } };
  const service = createJobAnalysisService({ ...context, analysisProvider, logger: {} });

  const successful = await service.analyseJob('manual:123');
  fail = true;
  await assert.rejects(() => service.analyseJob('manual:123'), /provider unavailable/);
  assert.equal(service.history('manual:123').length, 1);
  assert.equal(service.latest('manual:123').id, successful.id);
});
