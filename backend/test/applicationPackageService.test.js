import assert from 'node:assert/strict';
import test from 'node:test';
import { createApplicationPackageService } from '../src/applicationGeneration/applicationPackageService.js';

test('prepares a package from a job id without UI or HTTP context', async () => {
  const job = { id: 'job-123', company: 'Example', title: 'Engineer' };
  const candidate = { sourceId: 1, contentText: 'Verified resume' };
  const analysis = { id: 'analysis-456', matchedSkills: ['C#'] };
  let persisted;
  const store = { getJob(id) { assert.equal(id, 'job-123'); return job; }, getLatestJobAnalysis(id) { assert.equal(id, 'job-123'); return analysis; } };
  const candidateProfileProvider = { async getProfile() { return candidate; } };
  const documentStorageService = {
    createGenerationTarget(value) { assert.equal(value, job); return { folder: 'target', baseName: 'Example-Engineer', createdAt: 'now' }; },
    replace(jobId, files) { persisted = { jobId, files }; }
  };
  const generated = [];
  const resumeGenerationService = { async generate(request) { generated.push(request); return { id: 'resume', kind: 'resume' }; } };
  const coverLetterGenerationService = { async generate(request) { generated.push(request); return { id: 'cover', kind: 'cover_letter' }; } };
  const service = createApplicationPackageService({ store, candidateProfileProvider, resumeGenerationService, coverLetterGenerationService, documentStorageService, logger: {} });

  const result = await service.prepareForJob('job-123');

  assert.equal(generated.length, 2);
  assert.deepEqual(generated[0], { job, candidate, analysis, folder: 'target', baseName: 'Example-Engineer', createdAt: 'now' });
  assert.equal(persisted.jobId, 'job-123');
  assert.deepEqual(persisted.files.map(file => file.analysisId), ['analysis-456', 'analysis-456']);
  assert.equal(result.analysis, analysis);
});
