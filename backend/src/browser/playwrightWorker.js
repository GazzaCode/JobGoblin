import { createGenericApplicationAdapter } from './genericApplicationAdapter.js';

export function createPlaywrightWorker({ store, taskService, candidateApplicationProfileProvider, questionService, browserProfileManager }) {
  return {
    async runTask(taskId) {
      const task = taskService.claim(taskId);
      if (!task) return taskService.get(taskId);
      const candidateValues = await candidateApplicationProfileProvider.getValues();
      let context; let page;
      try {
        context = await browserProfileManager.launch(task.browserProfileId);
        taskService.recordEvent(task.id, 'BROWSER_STARTED', 'Isolated Chromium browser started.', { browserProfileId: task.browserProfileId });
        page = context.pages()[0] || await context.newPage();
        await page.goto(task.applicationUrl, { waitUntil: 'domcontentloaded' });
        taskService.recordEvent(task.id, 'PAGE_OPENED', 'Application page opened.', { origin: new URL(page.url()).origin });
        const adapter = createGenericApplicationAdapter({ page, task, store, taskService, candidateValues, questionService });
        return await adapter.run();
      } catch (error) {
        if (store.getApplicationTask(task.id)?.status === 'CANCELLED') return taskService.get(task.id);
        return taskService.fail(task.id, error, page?.url() || null);
      } finally {
        await context?.close().catch(() => {});
      }
    }
  };
}
