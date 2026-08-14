import fs from 'node:fs';

export function sendDownload(res, filePath, filename, mimeType, disposition = 'attachment') {
  const safeFilename = String(filename || 'document').replace(/["\r\n]/g, '');
  res.writeHead(200, {
    'Content-Type': mimeType,
    'Content-Disposition': `${disposition}; filename="${safeFilename}"`,
    'Cache-Control': 'private, no-store'
  });
  fs.createReadStream(filePath).pipe(res);
}
