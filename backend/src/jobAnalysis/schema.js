export const ANALYSIS_SCHEMA_VERSION = 'job-analysis-schema-v1';
export const ANALYSIS_PROMPT_VERSION = 'job-analysis-prompt-v1';
export const recommendations = ['StrongApply', 'Apply', 'Consider', 'Skip'];

const stringArray = { type: 'array', items: { type: 'string' } };
export const jobAnalysisJsonSchema = {
  type: 'object', additionalProperties: false,
  properties: {
    matchScore: { type: 'integer', minimum: 0, maximum: 100 },
    recommendation: { type: 'string', enum: recommendations },
    summary: { type: 'string' }, requiredSkills: stringArray, preferredSkills: stringArray,
    matchedSkills: stringArray, missingSkills: stringArray, responsibilities: stringArray,
    risks: stringArray, reasons: stringArray
  },
  required: ['matchScore', 'recommendation', 'summary', 'requiredSkills', 'preferredSkills', 'matchedSkills', 'missingSkills', 'responsibilities', 'risks', 'reasons']
};

function cleanList(value) {
  if (!Array.isArray(value)) throw new Error('Analysis contains an invalid list.');
  return [...new Set(value.map(item => String(item).trim()).filter(Boolean))].slice(0, 30);
}
function supported(candidateText, claim) {
  const normalized = String(claim).toLowerCase().replace(/[^a-z0-9+#.]+/g, ' ').trim();
  if (!normalized) return false;
  const source = candidateText.toLowerCase().replace(/[^a-z0-9+#.]+/g, ' ');
  return source.includes(normalized) || normalized.split(' ').filter(token => token.length > 2).every(token => source.includes(token));
}

export function validateAnalysisPayload(payload, candidateText) {
  if (!payload || typeof payload !== 'object') throw new Error('Analysis response is malformed.');
  const score = Number(payload.matchScore);
  if (!Number.isInteger(score) || score < 0 || score > 100) throw new Error('Analysis match score must be an integer from 0 to 100.');
  if (!recommendations.includes(payload.recommendation)) throw new Error('Analysis recommendation is invalid.');
  const summary = String(payload.summary || '').trim();
  if (!summary) throw new Error('Analysis summary is required.');
  const requiredSkills = cleanList(payload.requiredSkills); const preferredSkills = cleanList(payload.preferredSkills);
  const proposedMatches = cleanList(payload.matchedSkills);
  const matchedSkills = proposedMatches.filter(skill => supported(candidateText, skill));
  const unsupportedMatches = proposedMatches.filter(skill => !matchedSkills.includes(skill));
  const missingSkills = [...new Set([...cleanList(payload.missingSkills), ...unsupportedMatches])];
  const reasons = cleanList(payload.reasons);
  if (!reasons.length) throw new Error('Analysis must explain its score.');
  return {
    matchScore: score, recommendation: payload.recommendation, summary,
    requiredSkills, preferredSkills, matchedSkills, missingSkills,
    responsibilities: cleanList(payload.responsibilities), risks: cleanList(payload.risks), reasons
  };
}
