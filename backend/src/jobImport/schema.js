const METHODS = new Set(['json-ld', 'open-graph', 'visible-content', 'clipboard', 'manual', 'ai']);
const clean = value => String(value ?? '').replace(/\r\n?/g, '\n').trim();

export function validateImportDraft(value, { requireCore = false, ai = false } = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Import data must be an object.');
  const allowed = new Set(['title', 'company', 'location', 'salaryText', 'employmentType', 'closingDate', 'url', 'description', 'source', 'extractionMethod', 'warnings', 'confidence']);
  if (ai && Object.keys(value).some(key => !allowed.has(key))) throw new Error('AI extraction returned unsupported fields.');
  const draft = {
    title: clean(value.title), company: clean(value.company), location: clean(value.location), salaryText: clean(value.salaryText),
    employmentType: clean(value.employmentType), closingDate: clean(value.closingDate), url: clean(value.url),
    description: clean(value.description), source: clean(value.source) || 'Unknown', extractionMethod: clean(value.extractionMethod) || (ai ? 'ai' : 'manual'),
    warnings: Array.isArray(value.warnings) ? value.warnings.map(clean).filter(Boolean).slice(0, 20) : [],
    confidence: value.confidence && typeof value.confidence === 'object' && !Array.isArray(value.confidence)
      ? Object.fromEntries(Object.entries(value.confidence).filter(([key, confidence]) => allowed.has(key) && ['high', 'medium', 'low'].includes(confidence))) : {}
  };
  if (!METHODS.has(draft.extractionMethod)) throw new Error('Import extraction method is invalid.');
  if (draft.title.length > 300 || draft.company.length > 300 || draft.location.length > 500 || draft.salaryText.length > 500 || draft.employmentType.length > 200 || draft.closingDate.length > 100 || draft.url.length > 4000 || draft.description.length > 500000) throw new Error('Import data exceeds the allowed field size.');
  if (draft.url) {
    let url;
    try { url = new URL(draft.url); } catch { throw new Error('Original URL must be a valid HTTP or HTTPS URL.'); }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Original URL must be a safe HTTP or HTTPS URL.');
  }
  if (!draft.title) draft.warnings.push('Job title is missing or uncertain.');
  if (!draft.company) draft.warnings.push('Company is missing or uncertain.');
  if (!draft.description) draft.warnings.push('Job description is missing or uncertain.');
  draft.warnings = [...new Set(draft.warnings)];
  if (requireCore && (!draft.title || !draft.company || !draft.description)) throw new Error('Job title, company and description are required before saving.');
  return draft;
}

export function validateAiImport(value) { return validateImportDraft({ ...value, extractionMethod: 'ai' }, { ai: true }); }
