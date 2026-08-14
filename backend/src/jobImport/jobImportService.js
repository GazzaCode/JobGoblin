import crypto from 'node:crypto';
import { classifyJobSource } from './sourcePolicy.js';
import { extractFromHtml, extractFromText } from './extract.js';
import { fetchJobPage } from './safeFetch.js';
import { validateImportDraft } from './schema.js';
import { parseExternalHttpUrl } from '../advertLinks.js';

export function normalizeImportUrl(value) { try { const url = new URL(value); url.hash = ''; for (const key of [...url.searchParams.keys()]) if (/^(utm_|ref$|source$|tracking)/i.test(key)) url.searchParams.delete(key); return url.toString().replace(/\/$/, '').toLowerCase(); } catch { return ''; } }
export function normalizeIdentity(value) { return String(value || '').toLowerCase().replace(/\b(pty\.?\s*ltd\.?|limited|inc\.?|llc)\b/g, '').replace(/[^a-z0-9]+/g, ' ').trim(); }

export function createJobImportService({ store, fetchPage = fetchJobPage, aiProvider = null }) {
  const duplicate = draft => store.findImportDuplicate({ normalizedUrl: normalizeImportUrl(draft.url), title: normalizeIdentity(draft.title), company: normalizeIdentity(draft.company) });
  const withAiFallback = async (draft, content) => {
    if (!aiProvider || (draft.title && draft.company && draft.description)) return draft;
    try {
      const ai = validateImportDraft(await aiProvider.extract({ content, url: draft.url, draft }), { ai: true });
      return validateImportDraft({ ...draft, ...Object.fromEntries(Object.entries(ai).filter(([, value]) => typeof value !== 'string' || value)), extractionMethod: 'ai', warnings: [...draft.warnings, ...ai.warnings] });
    } catch { return validateImportDraft({ ...draft, warnings: [...draft.warnings, 'Optional AI fallback could not produce a valid result; deterministic extraction is shown.'] }); }
  };
  return {
    async previewUrl(input) {
      const url = String(input || '').trim();
      const policy = classifyJobSource(url);
      if (policy.status === 'blocked') { const error = new Error(policy.reason); error.statusCode = 400; throw error; }
      if (policy.status !== 'automatic-import-supported') return { policy, draft: validateImportDraft({ url, source: policy.source, extractionMethod: 'clipboard', warnings: [policy.reason] }), duplicate: null };
      const page = await fetchPage(url);
      const draft = await withAiFallback(extractFromHtml(page.html, { url: page.url, source: policy.source }), page.html);
      return { policy, draft, duplicate: duplicate(draft) };
    },
    async previewText({ text, url = '' }) {
      const policy = url ? classifyJobSource(url) : { status: 'user-assisted-import-required', source: 'Clipboard', reason: 'Text supplied by the user.' };
      if (policy.status === 'blocked') { const error = new Error(policy.reason); error.statusCode = 400; throw error; }
      const draft = await withAiFallback(extractFromText(text, { url, source: policy.source }), text);
      return { policy, draft, duplicate: duplicate(draft) };
    },
    confirm(value) {
      const draft = validateImportDraft(value, { requireCore: true });
      if (draft.url && !parseExternalHttpUrl(draft.url)) { const error = new Error('Original URL must be a safe public HTTP or HTTPS job advert URL.'); error.statusCode = 400; throw error; }
      const existing = duplicate(draft);
      if (existing) { const error = new Error('A probable duplicate already exists.'); error.statusCode = 409; error.existingJob = existing; throw error; }
      const externalId = crypto.randomUUID();
      return store.createManualJob({ id: `manual:${externalId}`, externalId, title: draft.title, company: draft.company, location: draft.location, roleType: draft.employmentType, salaryText: draft.salaryText, url: draft.url, description: draft.description, status: 'saved', raw: { source: draft.source, extractionMethod: draft.extractionMethod, closingDate: draft.closingDate, warnings: draft.warnings, smartImport: true, normalizedUrl: normalizeImportUrl(draft.url) } });
    }
  };
}
