const API_URL = 'https://remotive.com/api/remote-jobs?limit=100';

function salaryNumbers(text = '') {
  const numbers = [...text.matchAll(/[\d,.]+/g)].map(m => Number(m[0].replaceAll(',', ''))).filter(Number.isFinite);
  return { salaryMin: numbers[0] || null, salaryMax: numbers[1] || numbers[0] || null };
}

export class RemotiveProvider {
  name = 'remotive';
  label = 'Remotive';
  description = 'Public remote technology jobs';
  coverage = 'Worldwide remote technology roles with explicit candidate-location restrictions';
  access = 'Free public API; source links preserved and refreshed at most four times daily';
  website = 'https://remotive.com/remote-jobs/';
  configured = true;
  async search() {
    const response = await fetch(API_URL, { headers: { 'User-Agent': 'LocalJobSearchDashboard/1.0' }, signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error(`Remotive returned HTTP ${response.status}`);
    const data = await response.json();
    return data.jobs.map(job => ({
      externalId: String(job.id), title: job.title, company: job.company_name,
      location: job.candidate_required_location || 'Remote', remote: true,
      roleType: job.job_type || null, salaryText: job.salary || '', ...salaryNumbers(job.salary),
      publishedAt: job.publication_date, url: job.url,
      description: String(job.description || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(), raw: job
    }));
  }
}
