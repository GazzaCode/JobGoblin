import assert from 'node:assert/strict';
import test from 'node:test';
import { createApplicationQuestionService } from '../src/applicationQuestions/applicationQuestionService.js';
import { createDeterministicQuestionProvider } from '../src/applicationQuestions/deterministicQuestionProvider.js';

function setup() {
  const task = { id: 'task-1', jobId: 'job-1', analysisId: 'analysis-1' };
  const store = {
    getApplicationTaskAnswer() { return null; },
    getJob() { return { title: 'Engineer', company: 'Example', description: 'Build C# software.' }; },
    getJobAnalysis() { return { summary: 'Verified C# experience.', matchedSkills: ['C#'] }; }
  };
  const candidateProfileProvider = { async getProfile() { return { contentText: 'Candidate\nC# experience' }; } };
  return { task, store, candidateProfileProvider };
}

test('verified open-ended questions receive grounded reviewable answers', async () => {
  const context = setup(); const service = createApplicationQuestionService({ ...context, provider: createDeterministicQuestionProvider() });
  const result = await service.answer({ task: context.task, fieldKey: 'roleInterest', question: 'Why this role?' });
  assert.equal(result.confidence, 'HIGH'); assert.equal(result.requiresReview, true); assert.match(result.answer, /Engineer/);
  assert.equal(result.source, 'deterministic:verified-question-template-v1');
});

test('unsupported facts return LOW confidence and no answer', async () => {
  const context = setup(); const service = createApplicationQuestionService({ ...context, provider: createDeterministicQuestionProvider() });
  const result = await service.answer({ task: context.task, fieldKey: 'securityClearance', question: 'What is your clearance number?' });
  assert.equal(result.answer, null); assert.equal(result.confidence, 'LOW'); assert.equal(result.requiresReview, true);
});

test('persisted task answers are reused without regenerating', async () => {
  const context = setup(); let called = false;
  context.store.getApplicationTaskAnswer = () => ({ answer: 'User verified answer', confidence: 'HIGH', requiresReview: true, source: 'user' });
  const provider = { metadata: { provider: 'test', model: 'test' }, async answer() { called = true; } };
  const result = await createApplicationQuestionService({ ...context, provider }).answer({ task: context.task, fieldKey: 'question', question: 'Question?' });
  assert.equal(result.answer, 'User verified answer'); assert.equal(called, false);
});

test('AI-generated answers are always flagged for final review', async () => {
  const context = setup();
  const provider = { metadata: { provider: 'openai', model: 'test-model' }, async answer() { return { answer: 'Grounded answer', confidence: 'HIGH', requiresReview: false, sourceSummary: ['resume'], reason: null }; } };
  const result = await createApplicationQuestionService({ ...context, provider }).answer({ task: context.task, fieldKey: 'roleInterest', question: 'Why this role?' });
  assert.equal(result.requiresReview, true); assert.equal(result.source, 'openai:test-model');
});
