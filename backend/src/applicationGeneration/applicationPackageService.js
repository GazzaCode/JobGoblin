export function createApplicationPackageService({ store, candidateProfileProvider, resumeGenerationService, coverLetterGenerationService, documentStorageService, logger = console }) {
  return {
    async prepareForJob(jobId, options = {}) {
      const job = store.getJob(jobId);
      if (!job) throw Object.assign(new Error('Job not found.'), { statusCode: 404 });
      const candidate = await candidateProfileProvider.getProfile();
      const analysis = store.getLatestJobAnalysis(jobId);
      const target = documentStorageService.createGenerationTarget(job);
      const request = { job, candidate, analysis, ...target };
      logger.info?.('Application package generation started', { jobId, analysisId: analysis?.id || null });
      const files = [await resumeGenerationService.generate(request)];
      if (options.includeCoverLetter !== false) files.push(await coverLetterGenerationService.generate(request));
      for (const file of files) file.analysisId = analysis?.id || null;
      documentStorageService.replace(jobId, files);
      logger.info?.('Application package generation completed', { jobId, analysisId: analysis?.id || null, documents: files.map(file => file.kind) });
      return { jobId, analysis, documents: files };
    }
  };
}
