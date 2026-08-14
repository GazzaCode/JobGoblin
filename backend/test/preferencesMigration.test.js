import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStore } from '../src/db.js';

test('mobile skill migration appends requested skills while preserving persisted preferences', t => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jobgoblin-preferences-'));
  const databasePath = path.join(folder, 'test.sqlite');
  const store = createStore(databasePath);
  const legacyPreferences = {
    ...store.getPreferences(),
    keywords: ['C#', 'bespoke existing skill'],
    selectedFields: ['dotnet-development'],
    locations: ['Perth', 'Custom location'],
    dailyShortlistSize: 17,
    preferencesVersion: 5
  };
  store.db.prepare("UPDATE settings SET value=? WHERE key='preferences'").run(JSON.stringify(legacyPreferences));
  store.close();

  const migrated = createStore(databasePath);
  t.after(() => { migrated.close(); fs.rmSync(folder, { recursive: true, force: true }); });
  const preferences = migrated.getPreferences();
  assert.deepEqual(preferences.keywords, ['C#', 'bespoke existing skill', 'Android', 'mobile development', 'cross-platform mobile development']);
  assert.deepEqual(preferences.selectedFields, ['dotnet-development', 'mobile-development']);
  assert.deepEqual(preferences.locations, ['Perth', 'Custom location']);
  assert.equal(preferences.dailyShortlistSize, 17);
  assert.equal(preferences.preferencesVersion, 6);
});
