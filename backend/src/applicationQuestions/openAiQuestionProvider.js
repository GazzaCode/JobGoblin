import OpenAI from 'openai';

const schema = {
  type: 'object', additionalProperties: false,
  properties: {
    answer: { type: ['string', 'null'] }, confidence: { type: 'string', enum: ['HIGH', 'MEDIUM', 'LOW'] },
    requiresReview: { type: 'boolean' }, sourceSummary: { type: 'array', items: { type: 'string' } },
    reason: { type: ['string', 'null'] }
  },
  required: ['answer', 'confidence', 'requiresReview', 'sourceSummary', 'reason']
};

export function createOpenAiQuestionProvider({ apiKey, model = 'gpt-5-mini-2025-08-07', client } = {}) {
  const openai = client || new OpenAI({ apiKey });
  return {
    metadata: { provider: 'openai', model },
    async answer({ question, job, analysis, candidateText }) {
      const response = await openai.responses.create({
        model, store: false,
        instructions: `Answer a job application question using only explicit facts in the supplied master resume and job analysis. Never invent skills, years, employers, projects, achievements, metrics, qualifications, work rights, clearances, dates, or personal facts. If the evidence cannot safely answer the question, return a null answer with LOW confidence. Keep supported answers concise and professional.`,
        input: `QUESTION\n${question}\n\nJOB\n${job.title} at ${job.company}\n${job.description || ''}\n\nJOB ANALYSIS\n${JSON.stringify(analysis)}\n\nMASTER RESUME\n${candidateText}`,
        text: { format: { type: 'json_schema', name: 'application_question_answer', strict: true, schema } }
      });
      if (!response.output_text) throw new Error('OpenAI returned no application-question answer.');
      return JSON.parse(response.output_text);
    }
  };
}
