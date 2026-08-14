import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createLocalApplicationSite } from '../../local-application-site/server.js';
import { createStore } from '../src/db.js';
import { createApplicationTaskService } from '../src/applicationTasks/applicationTaskService.js';
import { createCandidateProfileProvider } from '../src/candidateProfile/candidateProfileProvider.js';
import { createCandidateApplicationProfileProvider } from '../src/candidateProfile/candidateApplicationProfileProvider.js';
import { createApplicationQuestionService } from '../src/applicationQuestions/applicationQuestionService.js';
import { createBrowserProfileManager } from '../src/browser/browserProfileManager.js';
import { createPlaywrightWorker } from '../src/browser/playwrightWorker.js';

async function runScenario(t, scenario, profileOverrides = {}) {
  const fixture = createLocalApplicationSite();
  await new Promise(resolve => fixture.server.listen(0, '127.0.0.1', resolve));
  const port = fixture.server.address().port;
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), `jobgoblin-worker-${scenario}-`));
  const store = createStore(path.join(folder, 'test.sqlite'));
  t.after(async () => { store.close(); await new Promise(resolve => fixture.server.close(resolve)); fs.rmSync(folder, { recursive: true, force: true }); });
  const jobId = `manual:${scenario}`; const applicationUrl = `http://127.0.0.1:${port}/${scenario === 'happy' ? '' : `?scenario=${scenario}`}`;
  store.createManualJob({ id: jobId, externalId: scenario, title: 'Senior .NET Angular Developer', company: 'Example Engineering', location: 'Perth', url: applicationUrl, description: 'Build C# and Angular software with REST APIs.', status: 'saved' });
  store.saveJobAnalysis({ id: `analysis-${scenario}`, jobId, matchScore: 88, recommendation: 'Apply', summary: 'The verified resume supports C#, Angular and REST API experience.', requiredSkills: ['C#', 'Angular'], preferredSkills: [], matchedSkills: ['C#', 'Angular', 'REST API'], missingSkills: [], responsibilities: [], risks: [], reasons: ['Verified resume evidence.'], provider: 'test', model: 'test-v1', promptVersion: 'prompt-v1', schemaVersion: 'schema-v1', createdAt: new Date().toISOString() });
  const sourcePath = path.join(folder, 'master.txt'); fs.writeFileSync(sourcePath, 'Alex Morgan\ntest@example.com\n0400000000\nPerth, Western Australia, Australia\nC# Angular REST API');
  store.saveMasterResume({ filename: 'master.txt', mimeType: 'text/plain', sourcePath, contentText: fs.readFileSync(sourcePath, 'utf8'), updatedAt: new Date().toISOString() });
  store.saveApplicationProfile({ firstName: 'Alex', lastName: 'Morgan', email: 'test@example.com', phone: '0400000000', city: 'Perth', state: 'Western Australia', postcode: '6000', country: 'Australia', workRights: 'Yes', noticePeriod: '2 weeks', salaryExpectation: '140000', employmentStatus: 'Employed', hybridAgreement: true, ...profileOverrides });
  const resumePath = path.join(folder, 'resume.pdf'); const coverPath = path.join(folder, 'cover.docx'); fs.writeFileSync(resumePath, 'resume'); fs.writeFileSync(coverPath, 'cover');
  const documents = [{ id: `resume-${scenario}`, kind: 'resume', filename: 'resume.pdf', filePath: resumePath, mimeType: 'application/pdf', analysisId: `analysis-${scenario}`, createdAt: new Date().toISOString() }, { id: `cover-${scenario}`, kind: 'cover_letter', filename: 'cover.docx', filePath: coverPath, mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', analysisId: `analysis-${scenario}`, createdAt: new Date().toISOString() }];
  const applicationPackageService = { async prepareForJob() { store.replaceApplicationDocuments(jobId, documents); return { jobId, analysis: store.getLatestJobAnalysis(jobId), documents }; } };
  const taskService = createApplicationTaskService({ store, applicationPackageService, isAllowedApplicationUrl: () => true });
  const task = await taskService.createForJob(jobId, { browserProfileId: `test-${scenario}` });
  const candidateProfileProvider = createCandidateProfileProvider(store);
  const worker = createPlaywrightWorker({ store, taskService, candidateApplicationProfileProvider: createCandidateApplicationProfileProvider({ store, candidateProfileProvider }), questionService: createApplicationQuestionService({ store, candidateProfileProvider }), browserProfileManager: createBrowserProfileManager({ profilesRoot: path.join(folder, 'profiles'), headless: true }) });
  const result = await worker.runTask(task.id);
  assert.equal(fixture.state.submissions.length, 0, `${scenario} scenario must never submit`);
  return { result, events: store.listApplicationTaskEvents(task.id), answers: store.listApplicationTaskAnswers(task.id), store, taskService, worker, task, fixture };
}

test('happy path reaches review with uploads and zero submissions', { timeout: 60_000 }, async t => {
  const { result, events, answers } = await runScenario(t, 'happy');
  assert.equal(result.status, 'READY_FOR_REVIEW', JSON.stringify(result.pendingQuestion));
  assert.ok(events.some(event => event.type === 'RESUME_UPLOADED'));
  assert.ok(events.some(event => event.type === 'COVER_LETTER_UPLOADED'));
  assert.ok(events.some(event => event.type === 'FINAL_SUBMISSION_READY'));
  assert.equal(answers.filter(answer => answer.source === 'deterministic:verified-question-template-v1').length, 2);
});

test('unknown question persists NEEDS_INPUT, accepts a user answer, and resumes without submitting', { timeout: 60_000 }, async t => {
  const { result, taskService, worker, task, fixture } = await runScenario(t, 'unknown');
  assert.equal(result.status, 'NEEDS_INPUT'); assert.equal(result.pauseReason, 'UNSUPPORTED_QUESTION', JSON.stringify(result.pendingQuestion));
  assert.match(result.pendingQuestion.question, /security clearance/i);
  taskService.provideAnswer(task.id, { answer: 'No current security clearance' });
  taskService.resume(task.id);
  const resumed = await worker.runTask(task.id);
  assert.equal(resumed.status, 'READY_FOR_REVIEW');
  assert.equal(fixture.state.submissions.length, 0);
});

test('login requirement pauses for input without submitting', { timeout: 60_000 }, async t => {
  const { result } = await runScenario(t, 'login');
  assert.equal(result.status, 'NEEDS_INPUT'); assert.equal(result.pauseReason, 'LOGIN_REQUIRED');
});

test('CAPTCHA pauses without bypass or submission', { timeout: 60_000 }, async t => {
  const { result } = await runScenario(t, 'captcha');
  assert.equal(result.status, 'PAUSED'); assert.equal(result.pauseReason, 'CAPTCHA_REQUIRED');
});

test('missing required work-rights value pauses immediately instead of looping on Continue', { timeout: 60_000 }, async t => {
  const { result, fixture } = await runScenario(t, 'happy', { workRights: '' });
  assert.equal(result.status, 'NEEDS_INPUT'); assert.equal(result.pauseReason, 'MISSING_CANDIDATE_VALUE');
  assert.match(result.pendingQuestion.question, /working rights/i);
  assert.equal(fixture.state.submissions.length, 0);
});
