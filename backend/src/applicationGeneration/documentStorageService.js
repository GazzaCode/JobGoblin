import fs from 'node:fs';
import path from 'node:path';

function safeName(value) { return String(value || 'document').replace(/[^a-z0-9._ -]/gi, '').trim().replace(/\s+/g, '-') || 'document'; }
export function createDocumentStorageService({ dataDir, store }) {
  const applicationsDir = path.join(dataDir, 'documents', 'applications');
  fs.mkdirSync(applicationsDir, { recursive: true });
  return {
    createGenerationTarget(job) {
      const folder = path.join(applicationsDir, safeName(job.id)); fs.mkdirSync(folder, { recursive: true });
      return { folder, baseName: `${safeName(job.company)}-${safeName(job.title)}`, createdAt: new Date().toISOString() };
    },
    replace(jobId, files) {
      const old = store.replaceApplicationDocuments(jobId, files);
      const currentPaths = new Set(files.map(item => path.resolve(item.filePath)));
      for (const item of old) if (!currentPaths.has(path.resolve(item.file_path)) && fs.existsSync(item.file_path)) fs.unlinkSync(item.file_path);
      return files;
    }
  };
}
