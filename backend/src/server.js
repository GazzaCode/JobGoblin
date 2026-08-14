import 'dotenv/config';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseExternalHttpUrl } from './advertLinks.js';
import { loadConfig } from './config.js';
import { createStore } from './db.js';
import { RemotiveProvider } from './providers/remotive.js';
import { JobicyProvider } from './providers/jobicy.js';
import { AdzunaProvider } from './providers/adzuna.js';
import { RemoteOkProvider } from './providers/remoteOk.js';
import { MultiSourceProvider } from './providers/multiSource.js';
import { classifyAdvertLink, createJobService } from './jobService.js';
import { discussedJobs } from './discussedJobs.js';
import { createApplicationDocuments } from './applicationDocuments.js';
import { createCandidateProfileProvider } from './candidateProfile/candidateProfileProvider.js';
import { createDeterministicAnalysisProvider } from './jobAnalysis/deterministicProvider.js';
import { createOpenAiAnalysisProvider } from './jobAnalysis/openAiProvider.js';
import { createJobAnalysisService } from './jobAnalysis/jobAnalysisService.js';
import { createResumeGenerationService } from './applicationGeneration/resumeGenerationService.js';
import { createCoverLetterGenerationService } from './applicationGeneration/coverLetterGenerationService.js';
import { createDocumentStorageService } from './applicationGeneration/documentStorageService.js';
import { createApplicationPackageService } from './applicationGeneration/applicationPackageService.js';
import { createCandidateApplicationProfileProvider } from './candidateProfile/candidateApplicationProfileProvider.js';
import { createApplicationTaskService } from './applicationTasks/applicationTaskService.js';
import { sendDownload } from './httpDownload.js';
import { createJobImportService } from './jobImport/jobImportService.js';
import { createOpenAiImportProvider } from './jobImport/openAiImportProvider.js';

const config = loadConfig();
const store = createStore(config.databasePath);
store.upsertJobs(discussedJobs, 'discussed');
store.importCommandCentreApplication();
const provider = new MultiSourceProvider([
  new RemotiveProvider(),
  new JobicyProvider(),
  new RemoteOkProvider(),
  new AdzunaProvider(config.adzuna)
]);
const service = createJobService(store, provider);
const documents = createApplicationDocuments({ dataDir: path.dirname(config.databasePath) });
const candidateProfileProvider = createCandidateProfileProvider(store);
const analysisProvider = config.analysis.provider === 'openai'
  ? createOpenAiAnalysisProvider({ apiKey: config.analysis.openAiApiKey, model: config.analysis.model })
  : createDeterministicAnalysisProvider();
const jobAnalysisService = createJobAnalysisService({ store, candidateProfileProvider, analysisProvider });
const resumeGenerationService = createResumeGenerationService(documents);
const coverLetterGenerationService = createCoverLetterGenerationService(documents);
const documentStorageService = createDocumentStorageService({ dataDir: path.dirname(config.databasePath), store });
const applicationPackageService = createApplicationPackageService({ store, candidateProfileProvider, resumeGenerationService, coverLetterGenerationService, documentStorageService });
const candidateApplicationProfileProvider = createCandidateApplicationProfileProvider({ store, candidateProfileProvider });
const applicationTaskService = createApplicationTaskService({ store, applicationPackageService });
const importAiProvider = config.import.useAiFallback ? createOpenAiImportProvider({ apiKey: config.import.openAiApiKey, model: config.import.model }) : null;
const jobImportService = createJobImportService({ store, aiProvider: importAiProvider });
let timer;

function json(res, status, body) { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(body)); }
async function body(req) { let value = ''; for await (const chunk of req) { value += chunk; if (value.length > 15e6) throw new Error('Request too large'); } return value ? JSON.parse(value) : {}; }
function schedule() { clearInterval(timer); timer = setInterval(() => service.refresh().catch(error => console.error('Scheduled refresh failed:', error.message)), store.getPreferences().refreshIntervalMinutes * 60000); timer.unref(); }
function launchWorker(taskId) {
  const runner = path.join(path.dirname(fileURLToPath(import.meta.url)), 'browser', 'workerRunner.js');
  const child = spawn(process.execPath, [runner, taskId], { cwd: process.cwd(), env: process.env, detached: false, stdio: 'ignore', windowsHide: true });
  child.on('error', error => console.error('Browser worker could not start:', error.message));
  child.unref();
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (req.method === 'GET' && url.pathname === '/api/health') return json(res, 200, { status: 'ok', service: 'job-radar-api', timestamp: new Date().toISOString() });
    if (req.method === 'GET' && url.pathname === '/api/dashboard') return json(res, 200, await service.dashboard());
    if (req.method === 'GET' && url.pathname === '/api/jobs') return json(res, 200, await service.listJobs({
      offset: url.searchParams.get('offset'), limit: url.searchParams.get('limit'),
      query: url.searchParams.get('query'), status: url.searchParams.get('status'),
      shortlistOnly: url.searchParams.get('shortlist') === 'true',
      scope: url.searchParams.get('scope'), category: url.searchParams.get('category')
    }));
    if (req.method === 'POST' && url.pathname === '/api/job-imports/preview-url') {
      const value = await body(req);
      return json(res, 200, await jobImportService.previewUrl(value.url));
    }
    if (req.method === 'POST' && url.pathname === '/api/job-imports/preview-text') return json(res, 200, await jobImportService.previewText(await body(req)));
    if (req.method === 'POST' && url.pathname === '/api/job-imports/confirm') {
      const job = jobImportService.confirm(await body(req));
      console.info('Smart job import confirmed', { jobId: job.id });
      return json(res, 201, job);
    }
    if (req.method === 'POST' && url.pathname === '/api/jobs') {
      const value = await body(req);
      if (!String(value.title || '').trim() || !String(value.company || '').trim()) return json(res, 400, { error: 'Title and company are required.' });
      if (String(value.url || '').trim() && !parseExternalHttpUrl(value.url)) return json(res, 400, { error: 'Job advert URL must be a valid external HTTP or HTTPS address.' });
      const externalId = crypto.randomUUID();
      const job = store.createManualJob({
        id: `manual:${externalId}`, externalId, title: String(value.title).trim(), company: String(value.company).trim(),
        location: String(value.location || '').trim(), remote: Boolean(value.remote), roleType: String(value.roleType || '').trim(),
        salaryMin: value.salaryMin, salaryMax: value.salaryMax, salaryText: String(value.salaryText || '').trim(),
        url: String(value.url || '').trim(), description: String(value.description || '').trim(), status: 'saved'
      });
      console.info('Job created', { jobId: job.id, source: 'manual' });
      return json(res, 201, job);
    }
    const jobMatch = url.pathname.match(/^\/api\/jobs\/([^/]+)$/);
    const advertUrlMatch = url.pathname.match(/^\/api\/jobs\/([^/]+)\/advert-url$/);
    if (advertUrlMatch && req.method === 'PATCH') {
      const jobId = decodeURIComponent(advertUrlMatch[1]);
      const existing = store.getJob(jobId);
      if (!existing) return json(res, 404, { error: 'Job not found' });
      const value = await body(req);
      const advertUrl = String(value.url || '').trim();
      if (!parseExternalHttpUrl(advertUrl)) return json(res, 400, { error: 'Enter a safe public HTTP or HTTPS job advert URL. Localhost, private-network, relative, and malformed URLs are not allowed.' });
      const advert = classifyAdvertLink({ ...existing, url: advertUrl, raw_json: JSON.stringify({}) });
      if (advert.advertLinkType !== 'direct') return json(res, 400, { error: 'Enter the direct job advert URL, not a search or results page.' });
      const job = store.updateJobAdvertUrl(jobId, advertUrl);
      return json(res, 200, { ...job, ...classifyAdvertLink(job) });
    }
    if (jobMatch && req.method === 'GET') {
      const jobId = decodeURIComponent(jobMatch[1]); const job = store.getJob(jobId);
      return job ? json(res, 200, { ...job, latestAnalysis: store.getLatestJobAnalysis(jobId), analysisHistory: store.listJobAnalyses(jobId), applicationDocuments: store.getApplicationDocuments(jobId).map(item => ({ ...item, downloadUrl: `/api/documents/${item.id}/download` })) }) : json(res, 404, { error: 'Job not found' });
    }
    if (jobMatch && req.method === 'PUT') {
      const jobId = decodeURIComponent(jobMatch[1]); const existing = store.getJob(jobId);
      if (!existing) return json(res, 404, { error: 'Job not found' });
      const value = await body(req);
      if (Object.hasOwn(value, 'url') && String(value.url || '').trim() && !parseExternalHttpUrl(value.url)) return json(res, 400, { error: 'Job advert URL must be a valid external HTTP or HTTPS address.' });
      const job = store.updateManualJob(jobId, { ...existing, ...value });
      return json(res, 200, job);
    }
    if (jobMatch && req.method === 'DELETE') {
      const jobId = decodeURIComponent(jobMatch[1]);
      const deleted = store.deleteJob(jobId);
      if (!deleted) return json(res, 404, { error: 'Job not found' });
      for (const filePath of deleted.documentPaths) {
        try { if (fs.existsSync(filePath)) fs.unlinkSync(filePath); }
        catch (error) { console.warn('Deleted job record but could not remove an application document:', error.message); }
      }
      console.info('Job permanently deleted', { jobId });
      return json(res, 200, { ok: true });
    }
    if (req.method === 'POST' && url.pathname === '/api/refresh') return json(res, 200, await service.refresh());
    if (url.pathname === '/api/settings' && req.method === 'GET') return json(res, 200, store.getPreferences());
    if (url.pathname === '/api/settings' && req.method === 'PUT') { const settings = store.savePreferences(await body(req)); schedule(); return json(res, 200, settings); }
    if (url.pathname === '/api/application-profile' && req.method === 'GET') return json(res, 200, await candidateApplicationProfileProvider.getValues());
    if (url.pathname === '/api/application-profile' && req.method === 'PUT') return json(res, 200, store.saveApplicationProfile(await body(req)));
    if (url.pathname === '/api/master-resume' && req.method === 'PUT') {
      const saved = store.saveMasterResume(await documents.saveMaster(await body(req)));
      return json(res, 200, { filename: saved.filename, updatedAt: saved.updated_at, downloadUrl: '/api/master-resume/download' });
    }
    if (url.pathname === '/api/master-resume/download' && req.method === 'GET') {
      const master = store.getMasterResume();
      return master && fs.existsSync(master.source_path) ? sendDownload(res, master.source_path, master.filename, master.mime_type) : json(res, 404, { error: 'Master resume not found' });
    }
    const analyseMatch = url.pathname.match(/^\/api\/jobs\/(.+)\/analyse$/);
    if (req.method === 'POST' && analyseMatch) return json(res, 201, await jobAnalysisService.analyseJob(decodeURIComponent(analyseMatch[1])));
    const analysisMatch = url.pathname.match(/^\/api\/jobs\/(.+)\/analysis$/);
    if (req.method === 'GET' && analysisMatch) {
      const jobId = decodeURIComponent(analysisMatch[1]);
      if (!store.getJob(jobId)) return json(res, 404, { error: 'Job not found' });
      return json(res, 200, { latest: jobAnalysisService.latest(jobId), history: jobAnalysisService.history(jobId) });
    }
    const packageMatch = url.pathname.match(/^\/api\/jobs\/(.+)\/application-package$/);
    if (req.method === 'POST' && packageMatch) {
      const jobId = decodeURIComponent(packageMatch[1]);
      const options = await body(req); const result = await applicationPackageService.prepareForJob(jobId, { includeCoverLetter: options.includeCoverLetter !== false });
      return json(res, 200, { analysis: result.analysis, documents: result.documents.map(item => ({ id: item.id, kind: item.kind, filename: item.filename, mime_type: item.mimeType, analysis_id: item.analysisId, created_at: item.createdAt, downloadUrl: `/api/documents/${item.id}/download` })) });
    }
    const createTaskMatch = url.pathname.match(/^\/api\/jobs\/(.+)\/application-task$/);
    if (req.method === 'POST' && createTaskMatch) {
      const options = await body(req); const task = await applicationTaskService.createForJob(decodeURIComponent(createTaskMatch[1]), options);
      if (options.run !== false) launchWorker(task.id);
      return json(res, 201, task);
    }
    const jobTasksMatch = url.pathname.match(/^\/api\/jobs\/(.+)\/application-tasks$/);
    if (req.method === 'GET' && jobTasksMatch) return json(res, 200, applicationTaskService.listForJob(decodeURIComponent(jobTasksMatch[1])));
    const taskMatch = url.pathname.match(/^\/api\/application-tasks\/([^/]+)$/);
    if (req.method === 'GET' && taskMatch) {
      const task = applicationTaskService.get(taskMatch[1]); return task ? json(res, 200, task) : json(res, 404, { error: 'Application task not found' });
    }
    const taskAnswerMatch = url.pathname.match(/^\/api\/application-tasks\/([^/]+)\/answer$/);
    if (req.method === 'POST' && taskAnswerMatch) return json(res, 200, applicationTaskService.provideAnswer(taskAnswerMatch[1], await body(req)));
    const taskResumeMatch = url.pathname.match(/^\/api\/application-tasks\/([^/]+)\/resume$/);
    if (req.method === 'POST' && taskResumeMatch) {
      const task = applicationTaskService.resume(taskResumeMatch[1]); launchWorker(task.id); return json(res, 200, task);
    }
    const taskCancelMatch = url.pathname.match(/^\/api\/application-tasks\/([^/]+)\/cancel$/);
    if (req.method === 'POST' && taskCancelMatch) return json(res, 200, applicationTaskService.cancel(taskCancelMatch[1]));
    const documentMatch = url.pathname.match(/^\/api\/documents\/([^/]+)\/download$/);
    if (req.method === 'GET' && documentMatch) {
      const item = store.getDocument(documentMatch[1]);
      return item && fs.existsSync(item.file_path) ? sendDownload(res, item.file_path, item.filename, item.mime_type) : json(res, 404, { error: 'Document not found' });
    }
    const statusMatch = url.pathname.match(/^\/api\/jobs\/(.+)\/status$/);
    if (req.method === 'PATCH' && statusMatch) {
      const { status } = await body(req);
      if (!['new', 'saved', 'dismissed', 'applied'].includes(status)) return json(res, 400, { error: 'Invalid status' });
      return store.updateStatus(decodeURIComponent(statusMatch[1]), status) ? json(res, 200, { ok: true }) : json(res, 404, { error: 'Job not found' });
    }
    const outcomeMatch = url.pathname.match(/^\/api\/jobs\/(.+)\/outcome$/);
    if (req.method === 'PATCH' && outcomeMatch) {
      const { outcome } = await body(req);
      if (!['none', 'successful', 'unsuccessful'].includes(outcome)) return json(res, 400, { error: 'Invalid outcome' });
      return store.updateOutcome(decodeURIComponent(outcomeMatch[1]), outcome) ? json(res, 200, { ok: true }) : json(res, 404, { error: 'Job not found' });
    }
    return json(res, 404, { error: 'API endpoint not found' });
  } catch (error) { console.error(error); json(res, error.statusCode || 500, { error: error.message || 'Unexpected error', existingTaskId: error.existingTaskId, existingJob: error.existingJob }); }
});

schedule();
server.listen(config.port, () => console.log(`Job Radar API running at http://localhost:${config.port}`));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { clearInterval(timer); server.close(() => { store.close(); process.exit(0); }); });
