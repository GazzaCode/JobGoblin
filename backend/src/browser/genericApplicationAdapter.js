import crypto from 'node:crypto';
import { classifyField } from './fieldClassifier.js';

function present(value) { return value !== undefined && value !== null && String(value).trim() !== ''; }

export function createGenericApplicationAdapter({ page, task, store, taskService, candidateValues, questionService }) {
  async function fieldDescriptors() {
    const controls = page.locator('fieldset:not([hidden]) input:not([type="hidden"]):visible, fieldset:not([hidden]) select:visible, fieldset:not([hidden]) textarea:visible');
    return controls.evaluateAll(elements => elements.map((element, index) => ({
      index, name: element.name || '', type: element.type || element.tagName.toLowerCase(), required: Boolean(element.required),
      label: `${[...(element.labels || [])].map(label => label.textContent || '').join(' ')} ${element.closest('.question')?.textContent || ''}`.trim(),
      placeholder: element.getAttribute('placeholder') || '', disabled: Boolean(element.disabled)
    })));
  }

  async function fillControl(control, descriptor, classification) {
    const value = candidateValues[classification.key];
    if (classification.category === 'OPEN_ENDED') {
      const generated = await questionService.answer({ task, fieldKey: classification.key, question: descriptor.label.trim() });
      if (!generated.answer || generated.confidence === 'LOW') return { blocked: true, reason: generated.reason, question: descriptor.label.trim(), fieldKey: classification.key };
      await control.fill(generated.answer);
      store.saveApplicationTaskAnswer({ id: crypto.randomUUID(), taskId: task.id, fieldKey: classification.key, question: descriptor.label.trim(), answer: generated.answer, confidence: generated.confidence, source: generated.source || 'application-question-service', requiresReview: generated.requiresReview, createdAt: new Date().toISOString() });
      taskService.recordEvent(task.id, 'QUESTION_GENERATED', 'Answered an application question from verified candidate and job data.', { fieldKey: classification.key, confidence: generated.confidence, requiresReview: generated.requiresReview });
      return { filled: true, event: 'QUESTION_GENERATED' };
    }
    if (classification.key === 'resume' || classification.key === 'coverLetter') {
      const documentId = classification.key === 'resume' ? task.resumeDocumentId : task.coverLetterDocumentId;
      if (!documentId) return descriptor.required ? { blocked: true, reason: 'Required prepared document is unavailable.', question: descriptor.label.trim(), fieldKey: classification.key } : {};
      const document = store.getDocument(documentId);
      if (!document?.file_path) return { blocked: true, reason: 'Prepared document file is unavailable.', question: descriptor.label.trim(), fieldKey: classification.key };
      await control.setInputFiles(document.file_path);
      const type = classification.key === 'resume' ? 'RESUME_UPLOADED' : 'COVER_LETTER_UPLOADED';
      taskService.recordEvent(task.id, type, `${classification.key === 'resume' ? 'Resume' : 'Cover letter'} uploaded.`, { documentId });
      return { filled: true, event: type };
    }
    if (classification.key === 'hybridAgreement') {
      if (value === true || String(value).toLowerCase() === 'yes') await control.check();
      return { filled: Boolean(value) };
    }
    if (descriptor.type === 'radio') {
      const desired = String(value || '').toLowerCase(); const option = descriptor.label.toLowerCase();
      if ((desired === 'yes' && /\byes\b/.test(option)) || (desired === 'no' && /\bno\b/.test(option))) { await control.check(); return { filled: true }; }
      return descriptor.required && !present(value) ? { blocked: true, reason: 'No verified candidate value is available.', question: descriptor.label.trim(), fieldKey: classification.key } : {};
    }
    if (!present(value)) return descriptor.required ? { blocked: true, reason: 'No verified candidate value is available.', question: descriptor.label.trim(), fieldKey: classification.key || descriptor.name } : {};
    if (descriptor.type === 'select-one') {
      const options = await control.locator('option').allTextContents();
      const match = options.find(option => option.trim().toLowerCase() === String(value).trim().toLowerCase());
      if (!match) return descriptor.required ? { blocked: true, reason: 'No supported option matches the verified candidate value.', question: descriptor.label.trim(), fieldKey: classification.key } : {};
      await control.selectOption({ label: match });
      taskService.recordEvent(task.id, 'OPTION_SELECTED', 'Selected a supported application option.', { fieldKey: classification.key });
      return { filled: true };
    }
    await control.fill(String(value));
    taskService.recordEvent(task.id, 'FIELD_FILLED', 'Filled a supported application field.', { fieldKey: classification.key });
    return { filled: true };
  }

  async function detectPauseState() {
    if (await page.locator('[data-test-login-required]').isVisible().catch(() => false)) return { status: 'NEEDS_INPUT', pauseReason: 'LOGIN_REQUIRED', eventType: 'LOGIN_REQUIRED', message: 'Manual login is required in the isolated browser.' };
    if (await page.locator('[data-test-captcha-required]').isVisible().catch(() => false)) return { status: 'PAUSED', pauseReason: 'CAPTCHA_REQUIRED', eventType: 'CAPTCHA_REQUIRED', message: 'A CAPTCHA or anti-bot challenge requires manual action.' };
    return null;
  }

  return {
    async run() {
      for (let navigation = 0; navigation < 12; navigation++) {
        const latest = store.getApplicationTask(task.id);
        if (latest.status === 'CANCELLED') return latest;
        const pause = await detectPauseState();
        if (pause) return taskService.pause(task.id, pause.status, pause.pauseReason, null, pause.eventType, pause.message, { currentUrl: page.url() });
        const stepTitle = (await page.locator('#step-title').textContent().catch(() => ''))?.trim() || '';
        taskService.updateProgress(task.id, { currentUrl: page.url(), currentStep: stepTitle || `page-${navigation + 1}` });
        const finalAction = page.locator('[data-final-submit], button:has-text("Submit application"), input[type="submit"]');
        if (await finalAction.first().isVisible().catch(() => false)) return taskService.readyForReview(task.id, page.url(), stepTitle || 'Review');
        const descriptors = await fieldDescriptors();
        const controls = page.locator('fieldset:not([hidden]) input:not([type="hidden"]):visible, fieldset:not([hidden]) select:visible, fieldset:not([hidden]) textarea:visible');
        for (const descriptor of descriptors) {
          if (descriptor.disabled || ['submit', 'button'].includes(descriptor.type)) continue;
          const classification = classifyField(descriptor);
          if (classification.category === 'UNSUPPORTED') continue;
          const storedAnswer = store.getApplicationTaskAnswer(task.id, classification.key || descriptor.name);
          if (storedAnswer) candidateValues[classification.key || descriptor.name] = storedAnswer.answer;
          if (classification.category === 'SENSITIVE' || classification.category === 'UNKNOWN') {
            if (storedAnswer) { await controls.nth(descriptor.index).fill(storedAnswer.answer); continue; }
            const pending = { fieldKey: classification.key || descriptor.name, question: descriptor.label.trim(), category: classification.category, reason: 'No verified answer available.' };
            return taskService.pause(task.id, 'NEEDS_INPUT', 'UNSUPPORTED_QUESTION', pending, 'INPUT_REQUIRED', 'An application question requires user input.', { currentUrl: page.url(), fieldKey: pending.fieldKey });
          }
          const result = await fillControl(controls.nth(descriptor.index), descriptor, classification);
          if (result.blocked) {
            const pending = { fieldKey: result.fieldKey, question: result.question, category: classification.category, reason: result.reason };
            return taskService.pause(task.id, 'NEEDS_INPUT', 'MISSING_CANDIDATE_VALUE', pending, 'INPUT_REQUIRED', 'A required application field needs user input.', { currentUrl: page.url(), fieldKey: result.fieldKey });
          }
        }
        const advance = page.getByRole('button', { name: /^(continue|next|save and continue)$/i });
        if (!await advance.isVisible().catch(() => false)) {
          return taskService.pause(task.id, 'NEEDS_INPUT', 'APPLICATION_PATH_NOT_FOUND', null, 'INPUT_REQUIRED', 'No safe application continuation action was found.', { currentUrl: page.url() });
        }
        const stepBeforeAdvance = stepTitle;
        await advance.click();
        taskService.recordEvent(task.id, 'NEXT_PAGE', 'Advanced to the next application step.', { fromStep: stepTitle });
        await page.waitForTimeout(100);
        const stepAfterAdvance = (await page.locator('#step-title').textContent().catch(() => ''))?.trim() || '';
        if (stepBeforeAdvance && stepAfterAdvance === stepBeforeAdvance) {
          const invalid = page.locator('fieldset:not([hidden]) input:invalid:visible, fieldset:not([hidden]) select:invalid:visible, fieldset:not([hidden]) textarea:invalid:visible').first();
          const label = await invalid.evaluate(element => `${[...(element.labels || [])].map(item => item.textContent || '').join(' ')} ${element.closest('.question')?.textContent || ''}`.trim()).catch(() => 'Required application field');
          const name = await invalid.getAttribute('name').catch(() => null);
          const pending = { fieldKey: name || 'requiredField', question: label, category: 'UNKNOWN', reason: 'The form did not advance because a required value is missing or invalid.' };
          return taskService.pause(task.id, 'NEEDS_INPUT', 'FORM_VALIDATION_FAILED', pending, 'INPUT_REQUIRED', 'The application form requires a verified value before it can continue.', { currentUrl: page.url(), fieldKey: pending.fieldKey });
        }
      }
      throw new Error('Application exceeded the supported navigation limit.');
    }
  };
}
