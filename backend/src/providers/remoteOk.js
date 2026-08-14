const API_URL = 'https://remoteok.com/api?tag=dev';

function stripHtml(value = '') {
  return String(value).replace(/<[^>]*>/g, ' ').replace(/&[^;]+;/g, ' ').replace(/\s+/g, ' ').trim();
}

function roleType(tags = []) {
  const text = tags.join(' ').toLowerCase();
  if (text.includes('freelance')) return 'freelance';
  if (text.includes('contract')) return 'contract';
  if (text.includes('part time')) return 'part_time';
  return 'full_time';
}

export class RemoteOkProvider {
  name = 'remoteok';
  label = 'Remote OK';
  description = 'Public remote developer feed with global location restrictions';
  coverage = 'Worldwide remote roles; only explicit Australia-compatible locations are shortlisted';
  access = 'Free public JSON feed with source attribution';
  website = 'https://remoteok.com/';
  configured = true;

  async search() {
    const response = await fetch(API_URL, {
      headers: { 'User-Agent': 'JobGoblin/1.0 (+personal local job search; source links preserved)' },
      signal: AbortSignal.timeout(20000)
    });
    if (!response.ok) throw new Error(`Remote OK returned HTTP ${response.status}`);
    const data = await response.json();
    return data.filter(job => job?.id && job?.position && job?.company).map(job => ({
      externalId: String(job.id),
      title: job.position,
      company: job.company,
      location: String(job.location || '').trim() || 'Remote - location not stated',
      remote: true,
      roleType: roleType(job.tags || []),
      salaryMin: Number(job.salary_min) || null,
      salaryMax: Number(job.salary_max) || null,
      salaryText: Number(job.salary_min) ? `USD ${Number(job.salary_min).toLocaleString()}-${Number(job.salary_max || job.salary_min).toLocaleString()}` : '',
      publishedAt: job.date || (job.epoch ? new Date(Number(job.epoch) * 1000).toISOString() : null),
      url: job.url || job.apply_url,
      description: stripHtml(job.description),
      raw: job
    }));
  }
}
