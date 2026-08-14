import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

export function createBrowserProfileManager({ profilesRoot, headless = false }) {
  return {
    async launch(profileId = 'jobgoblin-default') {
      const safeId = String(profileId).replace(/[^a-z0-9_-]/gi, '-');
      const userDataDir = path.join(profilesRoot, safeId);
      fs.mkdirSync(userDataDir, { recursive: true });
      return chromium.launchPersistentContext(userDataDir, {
        headless, viewport: { width: 1280, height: 900 }, acceptDownloads: false,
        args: ['--disable-notifications'], locale: 'en-AU'
      });
    }
  };
}
