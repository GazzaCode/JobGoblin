import crypto from 'node:crypto';
import { validateAnalysisPayload } from './schema.js';

export function createJobAnalysisService({ store, candidateProfileProvider, analysisProvider, logger = console }) {
  return {
    async analyseJob(jobId) {
      const job = store.getJob(jobId);
      if (!job) throw Object.assign(new Error('Job not found.'), { statusCode: 404 });
      if (!String(job.description || '').trim()) throw Object.assign(new Error('Add the job description before analysing this role.'), { statusCode: 400 });
      const candidate = await candidateProfileProvider.getProfile();
      logger.info?.('Job analysis started', { jobId, provider: analysisProvider.metadata.provider, model: analysisProvider.metadata.model });
      try {
        const raw = await analysisProvider.analyse({ job, candidate });
        const valid = validateAnalysisPayload(raw, candidate.contentText);
        const analysis = store.saveJobAnalysis({ id: crypto.randomUUID(), jobId, ...valid, ...analysisProvider.metadata, createdAt: new Date().toISOString() });
        logger.info?.('Job analysis completed', { jobId, analysisId: analysis.id, score: analysis.matchScore, provider: analysis.provider, model: analysis.model });
        return analysis;
      } catch (error) {
        logger.error?.('Job analysis failed', { jobId, provider: analysisProvider.metadata.provider, model: analysisProvider.metadata.model, error: error.message });
        throw error;
      }
    },
    latest(jobId) { return store.getLatestJobAnalysis(jobId); },
    history(jobId) { return store.listJobAnalyses(jobId); }
  };
}
