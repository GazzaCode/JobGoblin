import { ANALYSIS_PROMPT_VERSION, ANALYSIS_SCHEMA_VERSION } from './schema.js';

const terms = ['.NET MAUI', 'ASP.NET Core', 'C#', '.NET', 'TypeScript', 'JavaScript', 'Angular', 'React', 'Node.js', 'Azure', 'AWS', 'DevOps', 'CI/CD', 'REST API', 'API integration', 'SQL', 'Oracle', 'Docker', 'Kubernetes', 'Git', 'Agile', 'mobile', 'frontend', 'backend', 'full stack'];
function contains(text, term) { return text.toLowerCase().includes(term.toLowerCase()); }
function recommendation(score) { return score >= 90 ? 'StrongApply' : score >= 75 ? 'Apply' : score >= 60 ? 'Consider' : 'Skip'; }

export function createDeterministicAnalysisProvider() {
  return {
    metadata: { provider: 'deterministic', model: 'verified-term-matcher-v1', promptVersion: ANALYSIS_PROMPT_VERSION, schemaVersion: ANALYSIS_SCHEMA_VERSION },
    async analyse({ job, candidate }) {
      const jobText = `${job.title} ${job.description}`; const candidateText = candidate.contentText;
      const requiredSkills = terms.filter(term => contains(jobText, term));
      const matchedSkills = requiredSkills.filter(term => contains(candidateText, term));
      const missingSkills = requiredSkills.filter(term => !contains(candidateText, term));
      const coverage = requiredSkills.length ? matchedSkills.length / requiredSkills.length : 0;
      const score = Math.max(0, Math.min(100, Math.round(35 + coverage * 55 + (contains(candidateText, job.title) ? 10 : 0))));
      return {
        matchScore: score, recommendation: recommendation(score),
        summary: requiredSkills.length ? `${matchedSkills.length} of ${requiredSkills.length} identified role skills are supported by the master resume.` : 'The advertisement contains too little structured skill information for a confident match.',
        requiredSkills, preferredSkills: [], matchedSkills, missingSkills, responsibilities: [],
        risks: missingSkills.map(skill => `${skill} is requested but not supported by the master resume.`),
        reasons: [`Verified skill coverage is ${Math.round(coverage * 100)}%.`, 'Only terms present in the master resume are counted as matches.']
      };
    }
  };
}
