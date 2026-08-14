import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import mammoth from 'mammoth';
import { PDFParse } from 'pdf-parse';
import PDFDocument from 'pdfkit';
import { AlignmentType, Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';

const skillTerms = ['.NET MAUI', 'C#', '.NET', 'Java', 'JavaScript', 'TypeScript', 'Angular', 'React', 'Node.js', 'Azure', 'AWS', 'DevOps', 'CI/CD', 'REST API', 'API integration', 'SQL', 'Docker', 'Kubernetes', 'Git', 'Agile', 'mobile', 'frontend', 'backend', 'full stack'];

function safeName(value) { return String(value || 'document').replace(/[^a-z0-9._ -]/gi, '').trim().replace(/\s+/g, '-') || 'document'; }
function plainText(value) { return String(value || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/\s+/g, ' ').trim(); }
function documentText(value) { return String(value || '').replace(/[–—]/g, '-').replace(/[“”]/g, '"').replace(/[‘’]/g, "'"); }
function lines(value) { return String(value || '').split(/\r?\n/).map(line => line.trim()).filter(Boolean); }
const sectionHeadingPattern = /^(PROFESSIONAL SUMMARY|CORE SKILLS|PROFESSIONAL EXPERIENCE|EDUCATION|CERTIFICATIONS|SKILLS|QUALIFICATIONS|PROJECTS)$/i;
const pageMarkerPattern = /^--\s*\d+\s+of\s+\d+\s*--$/i;
const bulletPattern = /^[\u2022\u2023\u2043\u2219\u25cf\u25e6\uf0b7]\s*/;

export function resumeBlocks(value) {
  const blocks = [];
  let inExperience = false;
  for (const sourceLine of lines(value)) {
    if (pageMarkerPattern.test(sourceLine)) continue;
    const line = documentText(sourceLine);
    if (sectionHeadingPattern.test(line)) {
      inExperience = /^PROFESSIONAL EXPERIENCE$/i.test(line);
      blocks.push({ type: 'section', text: line });
      continue;
    }
    if (bulletPattern.test(line)) {
      blocks.push({ type: 'bullet', text: line.replace(bulletPattern, '').trim() });
      continue;
    }
    const roleHeading = inExperience && /\|/.test(line) && /\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{4}\b/i.test(line);
    if (roleHeading) {
      blocks.push({ type: 'role', text: line });
      continue;
    }
    const previous = blocks.at(-1);
    if (inExperience && previous?.type === 'bullet') previous.text += ` ${line}`;
    else blocks.push({ type: 'body', text: line });
  }
  return blocks;
}
function matchedSkills(job, resume) {
  const haystack = `${job.title} ${plainText(job.description)}`.toLowerCase();
  const source = resume.toLowerCase();
  return skillTerms.filter(term => haystack.includes(term.toLowerCase()) && source.includes(term.toLowerCase())).slice(0, 8);
}

export function createApplicationDocuments({ dataDir }) {
  const masterDir = path.join(dataDir, 'documents', 'master');
  const applicationsDir = path.join(dataDir, 'documents', 'applications');
  fs.mkdirSync(masterDir, { recursive: true });
  fs.mkdirSync(applicationsDir, { recursive: true });

  async function extract(buffer, filename) {
    const ext = path.extname(filename).toLowerCase();
    if (ext === '.docx') return (await mammoth.extractRawText({ buffer })).value.trim();
    if (ext === '.pdf') { const parser = new PDFParse({ data: buffer }); try { return (await parser.getText()).text.trim(); } finally { await parser.destroy(); } }
    if (['.txt', '.md', '.rtf'].includes(ext)) return buffer.toString('utf8').replace(/\\[a-z]+\d* ?|[{}]/gi, '').trim();
    throw new Error('Use a DOCX, PDF, TXT, MD or RTF resume.');
  }

  async function saveMaster(input) {
    const filename = safeName(input.filename || 'Master-resume.txt');
    const buffer = input.dataBase64 ? Buffer.from(input.dataBase64, 'base64') : Buffer.from(String(input.content || ''), 'utf8');
    if (!buffer.length) throw new Error('The master resume is empty.');
    if (buffer.length > 10 * 1024 * 1024) throw new Error('The master resume must be smaller than 10 MB.');
    const contentText = input.content ? String(input.content).trim() : await extract(buffer, filename);
    if (contentText.length < 40) throw new Error('The master resume does not contain enough readable text.');
    const sourcePath = path.join(masterDir, filename);
    fs.writeFileSync(sourcePath, buffer);
    return { filename, mimeType: input.mimeType || 'application/octet-stream', sourcePath, contentText, updatedAt: new Date().toISOString() };
  }

  function writeResumePdf(filePath, job, master, analysis) {
    const sourceLines = lines(master.content_text);
    const candidate = sourceLines[0] || 'Candidate';
    const blocks = resumeBlocks(sourceLines.slice(1).join('\n'));
    const skills = analysis?.matchedSkills?.length ? analysis.matchedSkills : matchedSkills(job, master.content_text); const role = documentText(job.title); const company = documentText(job.company);
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({ size: 'LETTER', margins: { top: 54, right: 58, bottom: 54, left: 58 }, info: { Title: `${candidate} - Resume`, Author: candidate } });
      const out = fs.createWriteStream(filePath); out.on('finish', resolve); out.on('error', reject); doc.pipe(out);
      doc.fillColor('#123c2f').font('Helvetica-Bold').fontSize(22).text(candidate);
      doc.moveDown(.7).strokeColor('#bce85b').lineWidth(2).moveTo(58, doc.y).lineTo(554, doc.y).stroke(); doc.moveDown(.8);
      doc.fillColor('#123c2f').font('Helvetica-Bold').fontSize(12).text('PROFESSIONAL PROFILE');
      const profile = analysis?.summary || `Professional with experience${skills.length ? ` across ${skills.join(', ')}` : ' relevant to this opportunity'}, supported by the career history and qualifications below.`;
      doc.moveDown(.35).fillColor('#263c34').font('Helvetica').fontSize(10.5).text(documentText(profile), { lineGap: 3 });
      if (skills.length) { doc.moveDown(.7).fillColor('#123c2f').font('Helvetica-Bold').fontSize(12).text('RELEVANT EXPERTISE'); doc.moveDown(.3).fillColor('#263c34').font('Helvetica').fontSize(10.5).text(skills.join('  |  '), { lineGap: 3 }); }
      doc.moveDown(.8).fillColor('#123c2f').font('Helvetica-Bold').fontSize(12).text('CAREER HISTORY & QUALIFICATIONS'); doc.moveDown(.4);
      for (const block of blocks) {
        if (block.type === 'section') {
          doc.moveDown(.35).fillColor('#187a55').font('Helvetica-Bold').fontSize(10.5).text(block.text, { paragraphGap: 4, lineGap: 2 });
        } else if (block.type === 'role') {
          doc.moveDown(.15).fillColor('#123c2f').font('Helvetica-Bold').fontSize(9.9).text(block.text, { paragraphGap: 3, lineGap: 2 });
        } else if (block.type === 'bullet') {
          doc.fillColor('#263c34').font('Helvetica').fontSize(9.7).list([block.text], { bulletRadius: 1.8, bulletIndent: 7, textIndent: 17, paragraphGap: 2, lineGap: 2 });
        } else {
          doc.fillColor('#263c34').font('Helvetica').fontSize(9.7).text(block.text, { paragraphGap: 2, lineGap: 2 });
        }
      }
      doc.end();
    });
  }

  async function writeResumeDocx(filePath, job, master, analysis) {
    const sourceLines = lines(master.content_text);
    const candidate = sourceLines[0] || 'Candidate';
    const skills = analysis?.matchedSkills?.length ? analysis.matchedSkills : matchedSkills(job, master.content_text);
    const profile = analysis?.summary || `Professional with experience${skills.length ? ` across ${skills.join(', ')}` : ' relevant to this opportunity'}, supported by the career history and qualifications below.`;
    const children = [
      new Paragraph({ spacing: { after: 180 }, children: [new TextRun({ text: candidate, bold: true, size: 34, color: '123C2F', font: 'Arial' })] }),
      new Paragraph({ heading: HeadingLevel.HEADING_1, spacing: { before: 120, after: 80 }, children: [new TextRun({ text: 'PROFESSIONAL PROFILE', bold: true, size: 22, color: '123C2F', font: 'Arial' })] }),
      new Paragraph({ spacing: { after: 120, line: 276 }, children: [new TextRun({ text: profile, size: 20, color: '263C34', font: 'Arial' })] })
    ];
    for (const block of resumeBlocks(sourceLines.slice(1).join('\n'))) {
      if (block.type === 'section') children.push(new Paragraph({ heading: HeadingLevel.HEADING_2, spacing: { before: 150, after: 60 }, keepNext: true, children: [new TextRun({ text: block.text, bold: true, size: 21, color: '187A55', font: 'Arial' })] }));
      else if (block.type === 'role') children.push(new Paragraph({ spacing: { before: 100, after: 40 }, keepNext: true, children: [new TextRun({ text: block.text, bold: true, size: 20, color: '123C2F', font: 'Arial' })] }));
      else if (block.type === 'bullet') children.push(new Paragraph({ bullet: { level: 0 }, indent: { left: 540, hanging: 260 }, spacing: { after: 35, line: 264 }, children: [new TextRun({ text: block.text, size: 19, color: '263C34', font: 'Arial' })] }));
      else children.push(new Paragraph({ spacing: { after: 35, line: 264 }, children: [new TextRun({ text: block.text, size: 19, color: '263C34', font: 'Arial' })] }));
    }
    const doc = new Document({ sections: [{ properties: { page: { margin: { top: 900, right: 900, bottom: 900, left: 900 } } }, children }] });
    fs.writeFileSync(filePath, await Packer.toBuffer(doc));
  }

  async function writeCoverLetter(filePath, job, master, analysis) {
    const sourceLines = lines(master.content_text); const candidate = sourceLines[0] || 'Candidate';
    const contact = sourceLines.slice(1, 4).find(line => /@|\+?\d[\d ()-]{7,}/.test(line)) || '';
    const skills = analysis?.matchedSkills?.length ? analysis.matchedSkills : matchedSkills(job, master.content_text); const role = documentText(job.title); const company = documentText(job.company);
    const paragraphs = [
      `${new Intl.DateTimeFormat('en-AU', { dateStyle: 'long' }).format(new Date())}`,
      `Hiring Manager\n${company}\n${documentText(job.location || '')}`,
      `Dear Hiring Manager,`,
      `I am writing to apply for the ${role} position at ${company}. The opportunity strongly aligns with the experience and capabilities documented in my attached resume.`,
      skills.length ? `My background includes hands-on experience with ${skills.join(', ')}. I would bring this relevant foundation to the role while adapting it to ${company}'s priorities and ways of working.` : `My background provides a relevant foundation for this opportunity, as detailed in the attached resume. I would bring that experience to the role while adapting it to ${company}'s priorities and ways of working.`,
      `I would welcome the opportunity to discuss how my experience could contribute to your team. Thank you for considering my application.`,
      `Yours sincerely,\n${candidate}${contact ? `\n${contact}` : ''}`
    ];
    const doc = new Document({ sections: [{ properties: { page: { margin: { top: 1440, right: 1440, bottom: 1440, left: 1440 } } }, children: paragraphs.flatMap((text, index) => text.split('\n').map((line, lineIndex) => new Paragraph({ alignment: index === 0 ? AlignmentType.RIGHT : AlignmentType.LEFT, spacing: { after: lineIndex === text.split('\n').length - 1 ? 240 : 40, line: 264 }, children: [new TextRun({ text: line, font: 'Arial', size: index === 6 && lineIndex === 1 ? 22 : 22, bold: index === 1 && lineIndex === 1 })] }))) }] });
    fs.writeFileSync(filePath, await Packer.toBuffer(doc));
  }

  async function generateResume(job, master, analysis, folder, _base, createdAt = new Date().toISOString()) {
    const filename = 'Candidate Resume.pdf';
    const resume = { id: crypto.randomUUID(), kind: 'resume', filename, filePath: path.join(folder, filename), mimeType: 'application/pdf', createdAt };
    await writeResumePdf(resume.filePath, job, master, analysis);
    return resume;
  }

  async function generateCoverLetter(job, master, analysis, folder, _base, createdAt = new Date().toISOString()) {
    const filename = 'Candidate Cover Letter.docx';
    const cover = { id: crypto.randomUUID(), kind: 'cover_letter', filename, filePath: path.join(folder, filename), mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', createdAt };
    await writeCoverLetter(cover.filePath, job, master, analysis);
    return cover;
  }

  async function generate(job, master, analysis, options = {}) {
    const folder = path.join(applicationsDir, safeName(job.id)); fs.mkdirSync(folder, { recursive: true });
    const base = `${safeName(job.company)}-${safeName(job.title)}`;
    const createdAt = new Date().toISOString();
    const files = [await generateResume(job, master, analysis, folder, base, createdAt)];
    if (options.includeCoverLetter !== false) files.push(await generateCoverLetter(job, master, analysis, folder, base, createdAt));
    return files;
  }

  return { saveMaster, generate, generateResume, generateCoverLetter, writeResumeDocx };
}
