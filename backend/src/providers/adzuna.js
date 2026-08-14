const SEARCH_URL = 'https://api.adzuna.com/v1/api/jobs/au/search';
const DEFAULT_QUERIES = ['software engineer', '.NET developer', 'integration developer', 'DevOps engineer', 'MAUI developer', 'Android developer', 'mobile developer'];

export class AdzunaProvider {
  name = 'adzuna';
  label = 'Adzuna Australia';
  description = 'Australian job ads aggregated from employer and job-board sources';
  coverage = 'Perth and Australia-wide local, hybrid, remote, contract and permanent roles';
  access = 'Optional free developer credentials; no commercial partnership assumed';
  website = 'https://www.adzuna.com.au/';

  constructor(credentials = {}) {
    this.appId = credentials.appId || '';
    this.appKey = credentials.appKey || '';
    this.configured = Boolean(this.appId && this.appKey);
  }

  async search(preferences) {
    if (!this.configured) return [];
    const preferredQueries = DEFAULT_QUERIES.filter(query => {
      const target = `${(preferences.keywords || []).join(' ')} ${(preferences.selectedFields || []).join(' ')}`.toLowerCase();
      return query === 'software engineer' || query.toLowerCase().split(/\s+/).some(word => word.length > 3 && target.includes(word.toLowerCase()));
    });
    const queries = preferredQueries.length ? preferredQueries : DEFAULT_QUERIES;
    const pages = [1, 2];
    const requests = queries.flatMap(query => pages.map(page => this.fetchPage(query, page)));
    return (await Promise.all(requests)).flat();
  }

  async fetchPage(query, page) {
    const url = new URL(`${SEARCH_URL}/${page}`);
    url.search = new URLSearchParams({
      app_id: this.appId,
      app_key: this.appKey,
      results_per_page: '50',
      what: query,
      where: 'Australia',
      sort_by: 'date',
      'content-type': 'application/json'
    }).toString();
    const response = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': 'JobRadar/1.0' }, signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error(`Adzuna returned HTTP ${response.status}`);
    const data = await response.json();
    return (data.results || []).map(job => ({
      externalId: String(job.id),
      title: job.title,
      company: job.company?.display_name || 'Company not supplied',
      location: job.location?.display_name || 'Australia',
      remote: /remote|work from home|hybrid/i.test(`${job.title} ${job.description}`),
      roleType: [job.contract_time, job.contract_type].filter(Boolean).join(' ') || null,
      salaryMin: Number(job.salary_min) || null,
      salaryMax: Number(job.salary_max) || null,
      salaryText: job.salary_min ? `AUD ${Math.round(job.salary_min).toLocaleString()}-${Math.round(job.salary_max || job.salary_min).toLocaleString()}` : '',
      publishedAt: job.created,
      url: job.redirect_url,
      description: String(job.description || '').replace(/\s+/g, ' ').trim(),
      raw: job
    }));
  }
}
