export function createCandidateProfileProvider(store) {
  return {
    async getProfile() {
      const master = store.getMasterResume();
      if (!master?.content_text?.trim()) throw new Error('Candidate profile is missing. Add a master resume in Settings.');
      return {
        sourceId: 'master-resume:1', filename: master.filename, contentText: master.content_text,
        updatedAt: master.updated_at, sourceRecord: master
      };
    }
  };
}
