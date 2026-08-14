import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Writable } from 'node:stream';
import test from 'node:test';
import { sendDownload } from '../src/httpDownload.js';

test('serves generated documents as named attachments', async t => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jobgoblin-download-'));
  const filePath = path.join(folder, 'stored-document.pdf');
  fs.writeFileSync(filePath, 'document bytes');
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));

  let status; let headers;
  const chunks = [];
  const response = new Writable({ write(chunk, _encoding, callback) { chunks.push(Buffer.from(chunk)); callback(); } });
  response.writeHead = (value, fields) => { status = value; headers = fields; };
  const finished = new Promise((resolve, reject) => { response.on('finish', resolve); response.on('error', reject); });

  sendDownload(response, filePath, 'Candidate Resume.pdf', 'application/pdf');
  await finished;

  assert.equal(status, 200);
  assert.equal(headers['Content-Disposition'], 'attachment; filename="Candidate Resume.pdf"');
  assert.equal(headers['Cache-Control'], 'private, no-store');
  assert.equal(Buffer.concat(chunks).toString(), 'document bytes');
});
