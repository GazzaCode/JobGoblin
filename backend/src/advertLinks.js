import { isIP } from 'node:net';

function isPublicHostname(hostname) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host || host === 'localhost' || host.endsWith('.localhost')) return false;
  if (host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.lan') || !host.includes('.')) return false;
  if (isIP(host) !== 0 || host.length > 253) return false;
  const labels = host.split('.');
  return labels.every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label)) && /^(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/i.test(labels.at(-1));
}

export function parseExternalHttpUrl(value) {
  const text = String(value || '').trim();
  if (!text) return null;
  let parsed;
  try { parsed = new URL(text); } catch { return null; }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || !isPublicHostname(parsed.hostname)) return null;
  return parsed;
}

export function buildAdvertSearchUrl(job) {
  const terms = [job?.title, job?.company, job?.location].map(value => String(value || '').trim()).filter(Boolean);
  if (!terms.length) return null;
  return `https://www.google.com/search?q=${encodeURIComponent(terms.join(' '))}`;
}
