export function createCoverLetterGenerationService(documents) {
  return {
    async generate(request) {
      return documents.generateCoverLetter(request.job, request.candidate.sourceRecord, request.analysis, request.folder, request.baseName, request.createdAt);
    }
  };
}
