const API_URLS = [
  'https://jobicy.com/api/v2/remote-jobs?count=100&geo=australia&industry=dev',
  'https://jobicy.com/api/v2/remote-jobs?count=100&geo=apac&industry=dev',
  'https://jobicy.com/api/v2/remote-jobs?count=100&industry=dev'
];

function stripHtml(value = '') {
  return String(value).replace(/<[^>]*>/g, ' ').replace(/&[^;]+;/g, ' ').replace(/\s+/g, ' ').trim();
}

export class JobicyProvider {
  name = 'jobicy';
  label = 'Jobicy';
  description = 'Public APAC remote engineering jobs';
  coverage = 'Australia, APAC and worldwide remote software/development roles';
  access = 'Free public API; source links preserved and polling kept within fair-use guidance';
  website = 'https://jobicy.com/jobs-rss-feed';
  configured = true;

  async search() {
    const responses = await Promise.all(API_URLS.map(url => fetch(url, {
      headers: { 'User-Agent': 'JobRadar/1.0 (+local personal job search)' }, signal: AbortSignal.timeout(20000)
    })));
    const failed = responses.find(response => !response.ok);
    if (failed) throw new Error(`Jobicy returned HTTP ${failed.status}`);
    const payloads = await Promise.all(responses.map(response => response.json()));
    const unique = new Map(payloads.flatMap(data => data.jobs || []).map(job => [String(job.id), job]));
    return [...unique.values()].map(job => ({
      externalId: String(job.id),
      title: job.jobTitle,
      company: job.companyName,
      location: job.jobGeo || 'APAC remote',
      remote: true,
      roleType: (job.jobType || []).join(', ') || null,
      salaryMin: Number(job.salaryMin) || null,
      salaryMax: Number(job.salaryMax) || null,
      salaryText: job.salaryMin ? `${job.salaryCurrency || ''} ${job.salaryMin.toLocaleString()}-${Number(job.salaryMax || job.salaryMin).toLocaleString()} ${job.salaryPeriod || ''}`.trim() : '',
      publishedAt: job.pubDate,
      url: job.url,
      description: stripHtml(job.jobDescription || job.jobExcerpt),
      raw: job
    }));
  }
}
