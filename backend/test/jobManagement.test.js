import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStore } from '../src/db.js';

test('application outcomes persist and permanent deletion removes dependent data and prevents reimport', t => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jobgoblin-management-'));
  const databasePath = path.join(folder, 'test.sqlite');
  let store = createStore(databasePath);
  t.after(() => { store.close(); fs.rmSync(folder, { recursive: true, force: true }); });

  const id = 'manual:delete-me';
  store.createManualJob({ id, externalId: 'delete-me', title: 'Test Developer', company: 'Test Company', status: 'applied' });
  assert.equal(store.getJob(id).outcome, 'none');
  assert.equal(store.updateOutcome(id, 'successful'), true);
  store.close();

  store = createStore(databasePath);
  assert.equal(store.getJob(id).outcome, 'successful');
  store.saveJobAnalysis({
    id: 'analysis-1', jobId: id, matchScore: 80, recommendation: 'Apply', summary: 'Test analysis',
    requiredSkills: [], preferredSkills: [], matchedSkills: [], missingSkills: [], responsibilities: [], risks: [], reasons: [],
    provider: 'test', model: 'test', promptVersion: '1', schemaVersion: '1', createdAt: '2026-08-12T00:00:00.000Z'
  });
  store.replaceApplicationDocuments(id, [{ id: 'document-1', kind: 'resume', filename: 'resume.pdf', filePath: path.join(folder, 'resume.pdf'), mimeType: 'application/pdf', analysisId: 'analysis-1', createdAt: '2026-08-12T00:00:00.000Z' }]);
  store.createApplicationTask({ id: 'task-1', jobId: id, analysisId: 'analysis-1', status: 'QUEUED', applicationUrl: 'https://example.test/apply', resumeDocumentId: 'document-1', browserProfileId: 'profile-1', createdAt: '2026-08-12T00:00:00.000Z' });
  store.addApplicationTaskEvent({ id: 'event-1', taskId: 'task-1', type: 'TEST', message: 'Test event', createdAt: '2026-08-12T00:00:00.000Z' });
  store.saveApplicationTaskAnswer({ id: 'answer-1', taskId: 'task-1', fieldKey: 'test', question: 'Test?', answer: 'Yes', confidence: 'HIGH', source: 'user', createdAt: '2026-08-12T00:00:00.000Z' });

  const deleted = store.deleteJob(id, '2026-08-12T01:00:00.000Z');
  assert.deepEqual(deleted.documentPaths, [path.join(folder, 'resume.pdf')]);
  assert.equal(store.getJob(id), null);
  for (const table of ['job_analyses', 'application_documents', 'application_tasks', 'application_task_events', 'application_task_answers']) {
    assert.equal(store.db.prepare(`SELECT COUNT(*) count FROM ${table}`).get().count, 0, table);
  }
  assert.equal(store.db.prepare('SELECT COUNT(*) count FROM deleted_jobs WHERE id=?').get(id).count, 1);

  const restored = store.upsertJobs([{ externalId: 'delete-me', title: 'Test Developer', company: 'Test Company', url: '', description: '' }], 'manual');
  assert.equal(restored, 0);
  assert.equal(store.getJob(id), null);
});
