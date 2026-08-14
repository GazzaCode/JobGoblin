export function createDeterministicQuestionProvider() {
  return {
    metadata: { provider: 'deterministic', model: 'verified-question-template-v1' },
    async answer({ fieldKey, job, analysis }) {
      if (fieldKey === 'roleInterest') return { answer: `I am interested in the ${job.title} opportunity at ${job.company} because it aligns with the verified experience and capabilities outlined in my resume${analysis.matchedSkills.length ? `, particularly ${analysis.matchedSkills.slice(0, 4).join(', ')}` : ''}.`, confidence: 'HIGH', requiresReview: true, sourceSummary: ['master resume', 'job analysis'], reason: null };
      if (fieldKey === 'relevantExperience') return { answer: `${analysis.summary}${analysis.matchedSkills.length ? ` My documented relevant capabilities include ${analysis.matchedSkills.slice(0, 6).join(', ')}.` : ''}`, confidence: 'HIGH', requiresReview: true, sourceSummary: ['master resume', 'job analysis'], reason: null };
      return { answer: null, confidence: 'LOW', requiresReview: true, sourceSummary: [], reason: 'No verified candidate information supports this answer.' };
    }
  };
}
