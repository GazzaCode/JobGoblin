import 'dotenv/config';
import path from 'node:path';
import { loadConfig } from '../config.js';
import { createStore } from '../db.js';
import { createCandidateProfileProvider } from '../candidateProfile/candidateProfileProvider.js';
import { createCandidateApplicationProfileProvider } from '../candidateProfile/candidateApplicationProfileProvider.js';
import { createApplicationQuestionService } from '../applicationQuestions/applicationQuestionService.js';
import { createDeterministicQuestionProvider } from '../applicationQuestions/deterministicQuestionProvider.js';
import { createOpenAiQuestionProvider } from '../applicationQuestions/openAiQuestionProvider.js';
import { createApplicationTaskService } from '../applicationTasks/applicationTaskService.js';
import { createBrowserProfileManager } from './browserProfileManager.js';
import { createPlaywrightWorker } from './playwrightWorker.js';

const taskId = process.argv[2];
if (!taskId) throw new Error('Usage: node src/browser/workerRunner.js <task-id>');
const config = loadConfig();
const store = createStore(config.databasePath);
const candidateProfileProvider = createCandidateProfileProvider(store);
const candidateApplicationProfileProvider = createCandidateApplicationProfileProvider({ store, candidateProfileProvider });
const questionProvider = config.questions.provider === 'openai'
  ? createOpenAiQuestionProvider({ apiKey: config.analysis.openAiApiKey, model: config.questions.model })
  : createDeterministicQuestionProvider();
const questionService = createApplicationQuestionService({ store, candidateProfileProvider, provider: questionProvider });
const taskService = createApplicationTaskService({ store, applicationPackageService: null });
const browserProfileManager = createBrowserProfileManager({ profilesRoot: config.browser.profilesRoot || path.join(path.dirname(config.databasePath), 'browser-profile'), headless: config.browser.headless });
const worker = createPlaywrightWorker({ store, taskService, candidateApplicationProfileProvider, questionService, browserProfileManager });

try {
  const result = await worker.runTask(taskId);
  console.log(JSON.stringify({ taskId, status: result?.status }));
} finally { store.close(); }
