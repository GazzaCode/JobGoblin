import { createDeterministicQuestionProvider } from './deterministicQuestionProvider.js';

export function createApplicationQuestionService({ store, candidateProfileProvider, provider = createDeterministicQuestionProvider() }) {
  return {
    async answer({ task, fieldKey, question }) {
      const existing = store.getApplicationTaskAnswer(task.id, fieldKey);
      if (existing) return { answer: existing.answer, confidence: existing.confidence, requiresReview: existing.requiresReview, sourceSummary: [existing.source] };
      const job = store.getJob(task.jobId); const analysis = store.getJobAnalysis(task.analysisId);
      const candidate = await candidateProfileProvider.getProfile();
      const result = await provider.answer({ fieldKey, question, job, analysis, candidateText: candidate.contentText });
      return { ...result, requiresReview: result.requiresReview || provider.metadata.provider === 'openai', source: `${provider.metadata.provider}:${provider.metadata.model}` };
    }
  };
}
