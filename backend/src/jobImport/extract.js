import { validateImportDraft } from './schema.js';

const decode = value => String(value || '').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)));
const text = value => decode(String(value || '').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ').replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ').replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>|<\/li>|<\/div>|<\/h\d>/gi, '\n').replace(/<[^>]+>/g, ' ')).replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n\n').trim();
const scalar = value => Array.isArray(value) ? value.map(scalar).filter(Boolean).join(', ') : typeof value === 'object' && value ? scalar(value.name || value.value || value.addressLocality) : String(value || '');
const location = value => Array.isArray(value) ? value.map(location).filter(Boolean).join('; ') : value?.address ? [value.address.addressLocality, value.address.addressRegion, value.address.addressCountry].map(scalar).filter(Boolean).join(', ') : scalar(value);
const salary = value => value?.value ? [scalar(value.currency), scalar(value.value.minValue || value.value.value), value.value.maxValue ? `- ${scalar(value.value.maxValue)}` : '', scalar(value.value.unitText)].filter(Boolean).join(' ') : scalar(value);
const meta = (html, key) => { const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); const patterns = [new RegExp(`<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content=["']([^"']*)`, 'i'), new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["']${escaped}["']`, 'i')]; return decode(patterns.map(pattern => html.match(pattern)?.[1]).find(Boolean) || ''); };

function jobPostings(html) {
  const values = [];
  for (const match of html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const parsed = JSON.parse(match[1].trim());
      const visit = node => { if (Array.isArray(node)) node.forEach(visit); else if (node && typeof node === 'object') { if (String(node['@type'] || '').toLowerCase() === 'jobposting') values.push(node); if (Array.isArray(node['@graph'])) node['@graph'].forEach(visit); } };
      visit(parsed);
    } catch { /* Malformed blocks are ignored so metadata/content can still be used. */ }
  }
  return values;
}

export function extractFromHtml(html, { url = '', source = 'Unknown' } = {}) {
  const postings = jobPostings(html);
  const job = postings.find(item => item.title || item.hiringOrganization || item.description);
  const visible = text(html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] || html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i)?.[1] || html);
  let extractionMethod = 'visible-content';
  let draft = {};
  if (job) {
    extractionMethod = 'json-ld';
    draft = { title: scalar(job.title), company: scalar(job.hiringOrganization), location: location(job.jobLocation || job.applicantLocationRequirements), salaryText: salary(job.baseSalary || job.estimatedSalary), employmentType: scalar(job.employmentType), closingDate: scalar(job.validThrough), description: text(job.description) };
  } else {
    const ogTitle = meta(html, 'og:title') || meta(html, 'twitter:title');
    const ogDescription = meta(html, 'og:description') || meta(html, 'description');
    if (ogTitle || ogDescription) extractionMethod = 'open-graph';
    const titleParts = ogTitle.split(/\s+(?:at|[-|])\s+/i);
    draft = { title: titleParts[0] || text(html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1]), company: titleParts[1] || '', description: visible.length >= (ogDescription?.length || 0) ? visible : ogDescription };
  }
  return validateImportDraft({ ...draft, url, source, extractionMethod, confidence: { title: job?.title ? 'high' : 'medium', company: job?.hiringOrganization ? 'high' : 'low', description: job?.description ? 'high' : 'medium' } });
}

export function extractFromText(input, { url = '', source = 'Clipboard' } = {}) {
  const content = String(input || '').replace(/\r\n?/g, '\n').trim();
  const lines = content.split('\n').map(line => line.trim()).filter(Boolean);
  const labelled = label => lines.find(line => new RegExp(`^${label}\\s*:`, 'i').test(line))?.replace(/^[^:]+:\s*/, '') || '';
  const title = labelled('job title|position|role') || lines[0] || '';
  const company = labelled('company|organisation|organization') || lines[1] || '';
  return validateImportDraft({ title, company, location: labelled('location'), salaryText: labelled('salary|pay'), employmentType: labelled('employment type|job type'), closingDate: labelled('closing date|applications close|valid through'), url, description: content, source, extractionMethod: 'clipboard', confidence: { title: labelled('job title|position|role') ? 'high' : 'low', company: labelled('company|organisation|organization') ? 'high' : 'low', description: content ? 'high' : 'low' } });
}
