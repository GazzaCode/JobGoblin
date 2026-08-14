import crypto from 'node:crypto';
import fs from 'node:fs';
import { activeApplicationTaskStatuses, assertTaskTransition } from './taskStates.js';
import { classifyAdvertLink } from '../jobService.js';

function requiredAction(task) {
  if (!task || !['NEEDS_INPUT', 'PAUSED'].includes(task.status)) return null;
  if (task.pendingQuestion) {
    return {
      kind: 'PROVIDE_ANSWER',
      title: 'A verified answer is required',
      explanation: task.pendingQuestion.reason || 'This application question cannot be answered safely from the candidate information on file.',
      canRetry: false,
      retryLabel: null
    };
  }
  const guidance = {
    APPLICATION_PATH_NOT_FOUND: {
      title: 'This page needs manual navigation',
      explanation: 'JobGoblin opened the application page, but could not find a safe Continue, Next, or Save and continue action. No candidate value is missing. The site may still be on the job advert, may require sign-in, or may use an unsupported application flow.'
    },
    LOGIN_REQUIRED: {
      title: 'The application site requires sign-in',
      explanation: 'No candidate value is missing. Sign-in must be completed manually in the saved browser profile before JobGoblin can continue.'
    },
    CAPTCHA_REQUIRED: {
      title: 'The application site requires a manual check',
      explanation: 'No candidate value is missing. A CAPTCHA or anti-bot check must be completed manually before JobGoblin can continue.'
    }
  }[task.pauseReason] || {
    title: 'The application cannot continue automatically',
    explanation: 'No question was captured for an answer. Review the latest activity, then retry the page or cancel this task.'
  };
  return { kind: 'RETRY_OR_CANCEL', ...guidance, canRetry: true, retryLabel: 'Try page again' };
}

export function createApplicationTaskService({ store, applicationPackageService, now = () => new Date().toISOString(), isAllowedApplicationUrl = (value, job) => classifyAdvertLink({ ...job, url: value }).advertLinkType === 'direct' }) {
  function event(taskId, type, message, metadata = {}) {
    return store.addApplicationTaskEvent({ id: crypto.randomUUID(), taskId, type, message, metadata, createdAt: now() });
  }
  function detail(task) {
    if (!task) return null;
    return { ...task, requiredAction: requiredAction(task), events: store.listApplicationTaskEvents(task.id), answers: store.listApplicationTaskAnswers(task.id) };
  }
  function transition(taskId, status, changes = {}) {
    const task = store.getApplicationTask(taskId);
    if (!task) throw Object.assign(new Error('Application task not found.'), { statusCode: 404 });
    assertTaskTransition(task.status, status);
    return store.updateApplicationTask(taskId, { ...changes, status, updatedAt: now() });
  }
  return {
    async createForJob(jobId, options = {}) {
      const job = store.getJob(jobId);
      if (!job) throw Object.assign(new Error('Job not found.'), { statusCode: 404 });
      const analysis = store.getLatestJobAnalysis(jobId);
      if (!analysis) throw Object.assign(new Error('Analyse this job before starting a browser application.'), { statusCode: 409 });
      const existing = store.findActiveApplicationTask(jobId);
      if (existing && activeApplicationTaskStatuses.has(existing.status)) throw Object.assign(new Error('An active browser application already exists for this job.'), { statusCode: 409, existingTaskId: existing.id });
      const applicationUrl = String(options.applicationUrl || job.url || '').trim();
      if (!applicationUrl) throw Object.assign(new Error('No application URL is available for this job.'), { statusCode: 409 });
      if (!isAllowedApplicationUrl(applicationUrl, job)) throw Object.assign(new Error('The application URL must be a safe, direct external HTTP or HTTPS job advert, not a search or results page.'), { statusCode: 400 });
      const packageResult = await applicationPackageService.prepareForJob(jobId);
      const resume = packageResult.documents.find(item => item.kind === 'resume');
      const cover = packageResult.documents.find(item => item.kind === 'cover_letter');
      if (!resume || !fs.existsSync(resume.filePath)) throw new Error('Prepared resume file is missing.');
      if (cover && !fs.existsSync(cover.filePath)) throw new Error('Prepared cover-letter file is missing.');
      const createdAt = now();
      const task = store.createApplicationTask({
        id: crypto.randomUUID(), jobId, analysisId: analysis.id, status: 'QUEUED', applicationUrl,
        resumeDocumentId: resume.id, coverLetterDocumentId: cover?.id || null,
        browserProfileId: options.browserProfileId || 'jobgoblin-default', createdAt, updatedAt: createdAt
      });
      event(task.id, 'TASK_CREATED', 'Browser application task created.', { jobId, hasCoverLetter: Boolean(cover) });
      return detail(task);
    },
    get(taskId) { return detail(store.getApplicationTask(taskId)); },
    listForJob(jobId) { return store.listApplicationTasks(jobId).map(detail); },
    claim(taskId) {
      const task = store.claimApplicationTask(taskId, now());
      if (!task) return null;
      event(taskId, 'TASK_CLAIMED', 'Browser worker claimed the task.');
      return task;
    },
    updateProgress(taskId, changes) { return store.updateApplicationTask(taskId, { ...changes, updatedAt: now() }); },
    pause(taskId, status, pauseReason, pendingQuestion, eventType, message, metadata = {}) {
      const task = transition(taskId, status, { pauseReason, pendingQuestion: pendingQuestion || null, currentUrl: metadata.currentUrl || null });
      event(taskId, eventType, message, metadata);
      return detail(task);
    },
    readyForReview(taskId, currentUrl, currentStep) {
      const completedAt = now();
      const task = transition(taskId, 'READY_FOR_REVIEW', { currentUrl, currentStep, completedAt, pauseReason: null, pendingQuestion: null });
      event(taskId, 'FINAL_SUBMISSION_READY', 'Application reached final review. Submission was not clicked.', { currentStep });
      return detail(task);
    },
    fail(taskId, error, currentUrl = null) {
      const task = transition(taskId, 'FAILED', { lastError: String(error?.message || error), currentUrl, completedAt: now() });
      event(taskId, 'TASK_FAILED', 'Browser application task failed.', { error: String(error?.message || error) });
      return detail(task);
    },
    cancel(taskId) {
      const task = transition(taskId, 'CANCELLED', { completedAt: now(), pauseReason: null });
      event(taskId, 'TASK_CANCELLED', 'Browser application task cancelled.');
      return detail(task);
    },
    resume(taskId) {
      const task = store.getApplicationTask(taskId);
      if (!task) throw Object.assign(new Error('Application task not found.'), { statusCode: 404 });
      if (!['PAUSED', 'NEEDS_INPUT', 'FAILED', 'READY_FOR_REVIEW'].includes(task.status)) throw Object.assign(new Error('This application task cannot be resumed from its current state.'), { statusCode: 409 });
      return detail(transition(taskId, 'READY', { lastError: null, pauseReason: null, pendingQuestion: null, completedAt: null }));
    },
    provideAnswer(taskId, value) {
      const task = store.getApplicationTask(taskId);
      if (!task) throw Object.assign(new Error('Application task not found.'), { statusCode: 404 });
      const fieldKey = String(value.fieldKey || task.pendingQuestion?.fieldKey || '').trim();
      const question = String(value.question || task.pendingQuestion?.question || '').trim();
      const answer = String(value.answer || '').trim();
      if (!fieldKey || !question || !answer) throw Object.assign(new Error('Field, question and answer are required.'), { statusCode: 400 });
      const saved = store.saveApplicationTaskAnswer({ id: crypto.randomUUID(), taskId, fieldKey, question, answer, confidence: 'HIGH', source: 'user', requiresReview: true, createdAt: now() });
      event(taskId, 'INPUT_PROVIDED', 'User supplied an answer for a paused application field.', { fieldKey });
      return saved;
    },
    recordEvent: event
  };
}
