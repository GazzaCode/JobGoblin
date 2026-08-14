import dns from 'node:dns/promises';
import net from 'node:net';
import http from 'node:http';
import https from 'node:https';

export class ImportFetchError extends Error { constructor(message, code = 'FETCH_FAILED', statusCode = 422) { super(message); this.code = code; this.statusCode = statusCode; } }

export function isPrivateAddress(address) {
  const value = String(address).toLowerCase().split('%')[0];
  if (net.isIP(value) === 4) {
    const [a, b] = value.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224;
  }
  if (net.isIP(value) === 6) return value === '::' || value === '::1' || value.startsWith('fc') || value.startsWith('fd') || /^fe[89ab]/.test(value) || value.startsWith('ff') || value.startsWith('::ffff:127.') || value.startsWith('::ffff:10.') || value.startsWith('::ffff:192.168.');
  return true;
}

async function resolvePublicUrl(input, lookup) {
  let url;
  try { url = input instanceof URL ? input : new URL(String(input)); } catch { throw new ImportFetchError('Enter a valid public job advert URL.', 'INVALID_URL', 400); }
  if (!['http:', 'https:'].includes(url.protocol)) throw new ImportFetchError('Only HTTP and HTTPS URLs are accepted.', 'INVALID_PROTOCOL', 400);
  if (url.username || url.password) throw new ImportFetchError('URLs containing credentials are not accepted.', 'URL_CREDENTIALS', 400);
  // Node preserves brackets around IPv6 URL hostnames on some platforms.
  // Normalise them before applying the literal-address safety policy.
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (host === 'localhost' || host.endsWith('.localhost') || (net.isIP(host) && isPrivateAddress(host))) throw new ImportFetchError('Local and private-network job URLs are not allowed.', 'PRIVATE_DESTINATION', 400);
  let records;
  try { records = await lookup(host, { all: true, verbatim: true }); } catch { throw new ImportFetchError('The job advert hostname could not be resolved.', 'DNS_FAILED'); }
  if (!records.length || records.some(record => isPrivateAddress(record.address))) throw new ImportFetchError('The job advert resolves to a local or private-network address.', 'PRIVATE_DESTINATION', 400);
  return { url, records };
}

export async function validatePublicUrl(input, { lookup = dns.lookup } = {}) { return (await resolvePublicUrl(input, lookup)).url; }

function pinnedRequest(url, records, { timeoutMs, maxBytes }) {
  return new Promise((resolve, reject) => {
    const transport = url.protocol === 'https:' ? https : http;
    const request = transport.request(url, {
      method: 'GET', agent: false,
      headers: { accept: 'text/html,application/xhtml+xml,text/plain;q=0.8', 'user-agent': 'JobGoblin-Smart-Job-Import/1.0 (+local user-requested job import)' },
      lookup(_hostname, _options, callback) { const record = records[0]; callback(null, record.address, record.family); }
    }, response => {
      const declared = Number(response.headers['content-length'] || 0);
      if (declared > maxBytes) { response.destroy(); reject(new ImportFetchError('The job advert response was too large to import safely.', 'RESPONSE_TOO_LARGE')); return; }
      let size = 0; const chunks = [];
      response.on('data', chunk => { size += chunk.length; if (size > maxBytes) response.destroy(new ImportFetchError('The job advert response was too large to import safely.', 'RESPONSE_TOO_LARGE')); else chunks.push(chunk); });
      response.on('end', () => resolve({ status: response.statusCode || 0, ok: response.statusCode >= 200 && response.statusCode < 300, headers: { get(name) { const value = response.headers[String(name).toLowerCase()]; return Array.isArray(value) ? value[0] : value || null; } }, data: Buffer.concat(chunks) }));
      response.on('error', reject);
    });
    request.setTimeout(timeoutMs, () => request.destroy(Object.assign(new Error('timeout'), { name: 'AbortError' })));
    request.on('error', reject); request.end();
  });
}

export async function fetchJobPage(input, options = {}) {
  const lookup = options.lookup || dns.lookup, fetchImpl = options.fetchImpl;
  const timeoutMs = options.timeoutMs ?? 8000, maxBytes = options.maxBytes ?? 2_000_000, maxRedirects = options.maxRedirects ?? 4;
  let resolved = await resolvePublicUrl(input, lookup), current = resolved.url;
  for (let redirects = 0; redirects <= maxRedirects; redirects++) {
    let response;
    let controller, timer;
    try {
      if (fetchImpl) {
        controller = new AbortController(); timer = setTimeout(() => controller.abort(), timeoutMs);
        response = await fetchImpl(current, { redirect: 'manual', signal: controller.signal, headers: { accept: 'text/html,application/xhtml+xml,text/plain;q=0.8', 'user-agent': 'JobGoblin-Smart-Job-Import/1.0 (+local user-requested job import)' }, credentials: 'omit' });
      } else response = await pinnedRequest(current, resolved.records, { timeoutMs, maxBytes });
    }
    catch (error) { if (error instanceof ImportFetchError) throw error; if (error?.name === 'AbortError') throw new ImportFetchError('The job advert took too long to respond.', 'TIMEOUT'); throw new ImportFetchError('JobGoblin could not retrieve this job advert.', 'FETCH_FAILED'); }
    finally { if (timer) clearTimeout(timer); }
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location');
      if (!location) throw new ImportFetchError('The job advert returned an invalid redirect.', 'INVALID_REDIRECT');
      if (redirects === maxRedirects) throw new ImportFetchError('The job advert redirected too many times.', 'TOO_MANY_REDIRECTS');
      resolved = await resolvePublicUrl(new URL(location, current), lookup); current = resolved.url; continue;
    }
    if (!response.ok) throw new ImportFetchError(response.status === 401 || response.status === 403 ? 'This site did not permit JobGoblin to read the advert. Use clipboard or manual import.' : 'The job advert could not be retrieved.', 'HTTP_ERROR');
    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (!/^(text\/html|application\/xhtml\+xml|text\/plain)(?:;|$)/.test(contentType)) throw new ImportFetchError('The URL did not return a supported text or HTML job advert.', 'UNSUPPORTED_CONTENT_TYPE');
    const declared = Number(response.headers.get('content-length') || 0);
    if (declared > maxBytes) throw new ImportFetchError('The job advert response was too large to import safely.', 'RESPONSE_TOO_LARGE');
    if (response.data) return { url: current.toString(), contentType, html: response.data.toString('utf8') };
    const reader = response.body?.getReader(); let size = 0; const chunks = [];
    if (reader) { while (true) { const { done, value } = await reader.read(); if (done) break; size += value.byteLength; if (size > maxBytes) { await reader.cancel(); throw new ImportFetchError('The job advert response was too large to import safely.', 'RESPONSE_TOO_LARGE'); } chunks.push(value); } }
    const data = reader ? Buffer.concat(chunks.map(chunk => Buffer.from(chunk))) : Buffer.from(await response.arrayBuffer());
    if (data.length > maxBytes) throw new ImportFetchError('The job advert response was too large to import safely.', 'RESPONSE_TOO_LARGE');
    return { url: current.toString(), contentType, html: data.toString('utf8') };
  }
  throw new ImportFetchError('The job advert redirected too many times.', 'TOO_MANY_REDIRECTS');
}
