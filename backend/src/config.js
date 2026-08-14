import path from 'node:path';

export function loadConfig(env = process.env) {
  return {
    port: Number(env.PORT || 4310),
    databasePath: path.resolve(env.DATABASE_PATH || './data/jobs.db'),
    adzuna: {
      appId: env.ADZUNA_APP_ID || '',
      appKey: env.ADZUNA_APP_KEY || ''
    },
    analysis: {
      provider: env.JOB_ANALYSIS_PROVIDER || (env.OPENAI_API_KEY ? 'openai' : 'deterministic'),
      openAiApiKey: env.OPENAI_API_KEY || '',
      model: env.OPENAI_ANALYSIS_MODEL || 'gpt-5-mini-2025-08-07'
    },
    import: {
      useAiFallback: String(env.JOB_IMPORT_AI_FALLBACK || '').toLowerCase() === 'true' && Boolean(env.OPENAI_API_KEY),
      openAiApiKey: env.OPENAI_API_KEY || '',
      model: env.OPENAI_IMPORT_MODEL || env.OPENAI_ANALYSIS_MODEL || 'gpt-5-mini-2025-08-07'
    },
    browser: {
      headless: String(env.JOBGOBLIN_BROWSER_HEADLESS || '').toLowerCase() === 'true',
      profilesRoot: env.JOBGOBLIN_BROWSER_PROFILE_ROOT ? path.resolve(env.JOBGOBLIN_BROWSER_PROFILE_ROOT) : ''
    },
    questions: {
      provider: env.APPLICATION_QUESTION_PROVIDER || (env.OPENAI_API_KEY ? 'openai' : 'deterministic'),
      model: env.OPENAI_QUESTION_MODEL || env.OPENAI_ANALYSIS_MODEL || 'gpt-5-mini-2025-08-07'
    }
  };
}
