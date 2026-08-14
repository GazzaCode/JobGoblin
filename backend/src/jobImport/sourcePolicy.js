const POLICIES = [
  { domains: ['seek.com.au', 'seek.com'], status: 'user-assisted-import-required', source: 'SEEK', reason: 'SEEK adverts require a user-assisted clipboard import.' },
  { domains: ['linkedin.com'], status: 'user-assisted-import-required', source: 'LinkedIn', reason: 'LinkedIn adverts require a user-assisted clipboard import.' }
];

function matches(hostname, domain) { return hostname === domain || hostname.endsWith(`.${domain}`); }

export function classifyJobSource(input) {
  let url;
  try { url = input instanceof URL ? input : new URL(String(input)); }
  catch { return { status: 'blocked', source: 'Unknown', reason: 'Enter a valid HTTP or HTTPS URL.' }; }
  if (!['http:', 'https:'].includes(url.protocol)) return { status: 'blocked', source: url.hostname || 'Unknown', reason: 'Only HTTP and HTTPS URLs are accepted.' };
  if (url.username || url.password) return { status: 'blocked', source: url.hostname || 'Unknown', reason: 'URLs containing credentials are not accepted.' };
  const hostname = url.hostname.toLowerCase().replace(/\.$/, '');
  const configured = POLICIES.find(policy => policy.domains.some(domain => matches(hostname, domain)));
  return configured || { status: 'automatic-import-supported', source: hostname, reason: 'Public employer and ATS pages can be imported when they return readable HTML.' };
}

export const sourcePolicy = Object.freeze(POLICIES.map(policy => ({ ...policy, domains: [...policy.domains] })));
