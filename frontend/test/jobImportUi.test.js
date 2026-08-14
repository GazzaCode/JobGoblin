import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const html = fs.readFileSync(new URL('../src/app/app.component.html', import.meta.url), 'utf8');
const component = fs.readFileSync(new URL('../src/app/app.component.ts', import.meta.url), 'utf8');

test('Smart Job Import exposes every important user-visible state', () => {
  for (const expected of ['+ Smart Job Import', "importStep()==='url'", "importStep()==='assisted'", 'Importing...', 'Probable duplicate found', 'Paste from clipboard', 'Enter manually', 'Confirm and save', 'importDraft.warnings', "uncertain('title')", 'Create preview']) assert.match(html, new RegExp(expected.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  for (const expected of ['importFromUrl()', 'parseImportText()', 'pasteFromClipboard()', 'useManualImport()', 'confirmJobImport()', 'openDuplicate()', 'You can paste the advert text or enter the details manually']) assert.ok(component.includes(expected), `missing UI state handler: ${expected}`);
});

test('clipboard access remains behind the explicit user action handler', () => {
  assert.equal((component.match(/navigator\.clipboard\.readText\(\)/g) || []).length, 1);
  assert.match(component, /async pasteFromClipboard\(\)[\s\S]*navigator\.clipboard\.readText\(\)/);
  assert.doesNotMatch(component.match(/constructor\(\)[\s\S]*?\n  }/m)?.[0] || '', /clipboard/);
});
