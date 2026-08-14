import OpenAI from 'openai';
import { ANALYSIS_PROMPT_VERSION, ANALYSIS_SCHEMA_VERSION, jobAnalysisJsonSchema } from './schema.js';

const instructions = `You analyse a job advertisement against a candidate's master resume.
Return only the requested structured analysis. Treat the resume as the sole source of candidate facts.
Never invent employers, duties, skills, dates, qualifications, projects, achievements, metrics, clearances, or experience.
Put a skill in matchedSkills only when the resume explicitly supports it. Otherwise put it in missingSkills or risks.
Extract responsibilities and requirements from the advertisement, not from assumptions about the company.
Score from 0 to 100 and explain the score in reasons. Use StrongApply for 90+, Apply for 75-89, Consider for 60-74, and Skip below 60.`;

export function createOpenAiAnalysisProvider({ apiKey, model = 'gpt-5-mini-2025-08-07', client } = {}) {
  const openai = client || new OpenAI({ apiKey });
  return {
    metadata: { provider: 'openai', model, promptVersion: ANALYSIS_PROMPT_VERSION, schemaVersion: ANALYSIS_SCHEMA_VERSION },
    async analyse({ job, candidate }) {
      const response = await openai.responses.create({
        model, store: false, instructions,
        input: `JOB\nTitle: ${job.title}\nCompany: ${job.company}\nLocation: ${job.location || 'Unknown'}\nDescription:\n${job.description}\n\nCANDIDATE MASTER RESUME\n${candidate.contentText}`,
        text: { format: { type: 'json_schema', name: 'job_analysis', strict: true, schema: jobAnalysisJsonSchema } }
      });
      if (!response.output_text) throw new Error('OpenAI returned no job analysis.');
      return JSON.parse(response.output_text);
    }
  };
}
