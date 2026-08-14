export function createResumeGenerationService(documents) {
  return {
    async generate(request) {
      return documents.generateResume(request.job, request.candidate.sourceRecord, request.analysis, request.folder, request.baseName, request.createdAt);
    }
  };
}
