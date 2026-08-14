import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createDocumentStorageService } from '../src/applicationGeneration/documentStorageService.js';

test('regeneration never deletes a newly written document that reuses the previous path', t => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'document-storage-'));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const filePath = path.join(folder, 'resume.pdf'); fs.writeFileSync(filePath, 'new resume');
  const store = { replaceApplicationDocuments() { return [{ file_path: filePath }]; } };
  const service = createDocumentStorageService({ dataDir: folder, store });
  service.replace('job-1', [{ filePath }]);
  assert.equal(fs.readFileSync(filePath, 'utf8'), 'new resume');
});
