import OpenAI from 'openai';
import { validateAiImport } from './schema.js';

export function createOpenAiImportProvider({ apiKey, model }) {
  if (!apiKey) return null;
  const client = new OpenAI({ apiKey });
  return {
    async extract({ content, url, draft }) {
      const response = await client.responses.create({
        model,
        input: `Extract only facts explicitly present in this job advert. Return one JSON object with only these keys: title, company, location, salaryText, employmentType, closingDate, url, description, source, warnings, confidence. confidence values must be high, medium, or low. Do not infer missing facts.\nURL: ${url}\nExisting deterministic extraction: ${JSON.stringify(draft)}\nAdvert:\n${String(content).slice(0, 120000)}`
      });
      let payload;
      try { payload = JSON.parse(response.output_text); } catch { throw new Error('AI extraction did not return valid JSON.'); }
      return validateAiImport({ ...payload, url: payload.url || url });
    }
  };
}
