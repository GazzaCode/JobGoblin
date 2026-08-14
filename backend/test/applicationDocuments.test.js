import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import mammoth from 'mammoth';
import JSZip from 'jszip';
import { PDFParse } from 'pdf-parse';
import { createApplicationDocuments } from '../src/applicationDocuments.js';

test('creates a persistent PDF resume and DOCX cover letter from the master resume', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'job-radar-documents-'));
  try {
    const service = createApplicationDocuments({ dataDir });
    const master = await service.saveMaster({
      filename: 'Master resume.txt', mimeType: 'text/plain',
      content: 'Alex Example\nalex@example.com | Perth, WA\n\nSKILLS\n.NET MAUI, C#, Angular, REST API\n\nEXPERIENCE\nBuilt mobile applications and API integrations.\n-- 7 of 9 --'
    });
    const files = await service.generate({ id: 'job:1', title: 'Senior .NET MAUI Developer', company: 'Example Co', location: 'Perth', description: '.NET MAUI and REST API delivery' }, { content_text: master.contentText });
    const resume = files.find(file => file.kind === 'resume');
    const cover = files.find(file => file.kind === 'cover_letter');
    assert.equal(fs.readFileSync(resume.filePath).subarray(0, 4).toString(), '%PDF');
    assert.equal(resume.filename, 'Candidate Resume.pdf');
    assert.equal(cover.filename, 'Candidate Cover Letter.docx');
    const resumeParser = new PDFParse({ data: fs.readFileSync(resume.filePath) });
    const resumeText = (await resumeParser.getText()).text;
    await resumeParser.destroy();
    assert.match(resumeText, /PROFESSIONAL PROFILE/);
    assert.match(resumeText, /\.NET MAUI/);
    assert.doesNotMatch(resumeText, /TARGETED FOR|TARGETED PROFILE|Application-focused resume/i);
    assert.doesNotMatch(resumeText, /--\s*7\s+of\s+9\s*--/);
    assert.equal(fs.readFileSync(cover.filePath).subarray(0, 2).toString(), 'PK');
    const extracted = await mammoth.extractRawText({ path: cover.filePath });
    assert.match(extracted.value, /Senior \.NET MAUI Developer/);
    assert.match(extracted.value, /Example Co/);
    assert.doesNotMatch(extracted.value, /tailored resume/i);

    const secondFiles = await service.generate({ id: 'job:2', title: 'Backend Developer', company: 'Another Co', location: 'Perth', description: 'C# and REST API delivery' }, { content_text: master.contentText });
    const secondResume = secondFiles.find(file => file.kind === 'resume');
    assert.equal(secondResume.filename, resume.filename);
    assert.notEqual(secondResume.filePath, resume.filePath);
    assert.equal(fs.existsSync(resume.filePath), true);
    assert.equal(fs.existsSync(secondResume.filePath), true);
  } finally { fs.rmSync(dataDir, { recursive: true, force: true }); }
});

test('resume structure preserves role headings and real achievement bullets while removing page markers', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'job-radar-resume-format-'));
  try {
    const service = createApplicationDocuments({ dataDir });
    const master = { content_text: 'Alex Morgan\nPROFESSIONAL EXPERIENCE\nSenior Developer | Example Co Apr 2024 - Present\n\uf0b7 Delivered a critical integration.\n\uf0b7 Improved reliability across production systems.\n-- 1 of 2 --\nEDUCATION\nBachelor of Science (2021)' };
    const previewPath = path.join(dataDir, 'representative-resume.docx');
    await service.writeResumeDocx(previewPath, { title: 'Senior Developer', company: 'Example Co' }, master, { matchedSkills: [], summary: 'Verified professional experience.' });
    const extracted = await mammoth.extractRawText({ path: previewPath });
    assert.match(extracted.value, /Senior Developer \| Example Co Apr 2024 - Present/);
    assert.match(extracted.value, /Delivered a critical integration/);
    assert.doesNotMatch(extracted.value, /-- 1 of 2 --/);
    const archive = await JSZip.loadAsync(fs.readFileSync(previewPath));
    const documentXml = await archive.file('word/document.xml').async('string');
    assert.ok((documentXml.match(/<w:numPr>/g) || []).length >= 2, 'achievement items should use Word list numbering');
    assert.match(documentXml, /<w:b\/>[^]*Senior Developer \| Example Co Apr 2024 - Present/);
    assert.doesNotMatch(documentXml, /<w:instrText[^>]*>[^<]*PAGE/i);
  } finally { fs.rmSync(dataDir, { recursive: true, force: true }); }
});
