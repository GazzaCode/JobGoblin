import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createStore } from '../src/db.js';
import { createApplicationTaskService } from '../src/applicationTasks/applicationTaskService.js';

function analysis(jobId) {
  return { id: 'analysis-1', jobId, matchScore: 80, recommendation: 'Apply', summary: 'Verified fit.', requiredSkills: [], preferredSkills: [], matchedSkills: ['C#'], missingSkills: [], responsibilities: [], risks: [], reasons: ['Verified C# experience.'], provider: 'test', model: 'test-v1', promptVersion: 'prompt-v1', schemaVersion: 'schema-v1', createdAt: '2026-08-07T00:00:00.000Z' };
}

function setup() {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'application-task-'));
  const store = createStore(path.join(folder, 'test.sqlite'));
  const jobId = 'manual:task-test';
  store.createManualJob({ id: jobId, externalId: 'task-test', title: 'Engineer', company: 'Example', url: 'https://jobs.example.com/roles/engineer', description: 'Build C# software.', status: 'saved' });
  store.saveJobAnalysis(analysis(jobId));
  const resumePath = path.join(folder, 'resume.pdf'); const coverPath = path.join(folder, 'cover.docx');
  fs.writeFileSync(resumePath, 'resume'); fs.writeFileSync(coverPath, 'cover');
  const documents = [
    { id: 'resume-1', kind: 'resume', filename: 'resume.pdf', filePath: resumePath, mimeType: 'application/pdf', analysisId: 'analysis-1', createdAt: '2026-08-07T00:00:01.000Z' },
    { id: 'cover-1', kind: 'cover_letter', filename: 'cover.docx', filePath: coverPath, mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', analysisId: 'analysis-1', createdAt: '2026-08-07T00:00:01.000Z' }
  ];
  const applicationPackageService = { async prepareForJob(id) { assert.equal(id, jobId); store.replaceApplicationDocuments(jobId, documents); return { jobId, analysis: analysis(jobId), documents }; } };
  return { folder, store, jobId, applicationPackageService };
}

test('creates and persists a prepared task with structured history', async t => {
  const context = setup(); t.after(() => { context.store.close(); fs.rmSync(context.folder, { recursive: true, force: true }); });
  const service = createApplicationTaskService(context);
  const task = await service.createForJob(context.jobId, { run: false });
  assert.equal(task.status, 'QUEUED');
  assert.equal(task.analysisId, 'analysis-1');
  assert.equal(task.resumeDocumentId, 'resume-1');
  assert.equal(task.events[0].type, 'TASK_CREATED');
  assert.equal(service.get(task.id).id, task.id);
});

test('rejects a local application URL before preparing files or creating a task', async t => {
  const context = setup(); t.after(() => { context.store.close(); fs.rmSync(context.folder, { recursive: true, force: true }); });
  const service = createApplicationTaskService(context);
  await assert.rejects(() => service.createForJob(context.jobId, { applicationUrl: 'http://127.0.0.1:4400' }), /safe, direct external HTTP or HTTPS/);
  await assert.rejects(() => service.createForJob(context.jobId, { applicationUrl: 'https://www.google.com/search?q=developer' }), /not a search or results page/);
  assert.equal(context.store.listApplicationTasks(context.jobId).length, 0);
});

test('prevents duplicate active tasks and validates cancellation/resume transitions', async t => {
  const context = setup(); t.after(() => { context.store.close(); fs.rmSync(context.folder, { recursive: true, force: true }); });
  const service = createApplicationTaskService(context);
  const task = await service.createForJob(context.jobId);
  await assert.rejects(() => service.createForJob(context.jobId), /active browser application/);
  const claimed = service.claim(task.id); assert.equal(claimed.status, 'RUNNING');
  const paused = service.pause(task.id, 'NEEDS_INPUT', 'UNSUPPORTED_QUESTION', { fieldKey: 'clearance', question: 'Clearance?' }, 'INPUT_REQUIRED', 'Input required.');
  assert.equal(paused.status, 'NEEDS_INPUT');
  assert.equal(paused.requiredAction.kind, 'PROVIDE_ANSWER');
  assert.match(paused.requiredAction.explanation, /cannot be answered safely/i);
  service.provideAnswer(task.id, { answer: 'None' });
  assert.equal(service.resume(task.id).status, 'READY');
  assert.equal(service.cancel(task.id).status, 'CANCELLED');
  assert.throws(() => service.resume(task.id), /cannot be resumed/);
});

test('explains a page-navigation pause without asking for a candidate value', async t => {
  const context = setup(); t.after(() => { context.store.close(); fs.rmSync(context.folder, { recursive: true, force: true }); });
  const service = createApplicationTaskService(context);
  const task = await service.createForJob(context.jobId);
  service.claim(task.id);
  const paused = service.pause(task.id, 'NEEDS_INPUT', 'APPLICATION_PATH_NOT_FOUND', null, 'INPUT_REQUIRED', 'No safe application continuation action was found.', { currentUrl: 'https://example.test/job' });

  assert.equal(paused.pendingQuestion, null);
  assert.equal(paused.requiredAction.kind, 'RETRY_OR_CANCEL');
  assert.equal(paused.requiredAction.canRetry, true);
  assert.match(paused.requiredAction.explanation, /No candidate value is missing/);
  assert.equal(service.get(task.id).requiredAction.retryLabel, 'Try page again');
});

test('task state survives closing and reopening SQLite', async t => {
  const context = setup();
  const service = createApplicationTaskService(context); const task = await service.createForJob(context.jobId);
  context.store.close();
  const reopened = createStore(path.join(context.folder, 'test.sqlite'));
  t.after(() => { reopened.close(); fs.rmSync(context.folder, { recursive: true, force: true }); });
  assert.equal(reopened.getApplicationTask(task.id).status, 'QUEUED');
  assert.equal(reopened.listApplicationTaskEvents(task.id).length, 1);
  assert.equal(reopened.db.prepare('PRAGMA foreign_key_list(application_tasks)').all().some(key => key.table === 'application_documents'), false);
});
