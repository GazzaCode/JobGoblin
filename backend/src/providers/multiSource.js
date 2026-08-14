export class MultiSourceProvider {
  name = 'multi-source';
  label = 'Multiple job sources';

  constructor(providers) {
    this.providers = providers;
    this.lastResults = new Map();
  }

  async search(preferences) {
    const active = this.providers.filter(provider => provider.configured);
    const settled = await Promise.allSettled(active.map(provider => provider.search(preferences)));
    const batches = [];
    settled.forEach((result, index) => {
      const provider = active[index];
      if (result.status === 'fulfilled') {
        batches.push({ provider: provider.name, jobs: result.value });
        this.lastResults.set(provider.name, { status: 'active', fetchedCount: result.value.length });
      } else {
        this.lastResults.set(provider.name, { status: 'error', error: result.reason?.message || 'Provider request failed' });
      }
    });
    if (!batches.length) throw new Error('All configured job sources failed');
    return batches;
  }

  status() {
    const implemented = this.providers.map(provider => ({
      name: provider.name,
      label: provider.label,
      description: provider.description,
      coverage: provider.coverage,
      access: provider.access,
      website: provider.website,
      status: provider.configured ? (this.lastResults.get(provider.name)?.status || 'active') : 'setup-required',
      fetchedCount: this.lastResults.get(provider.name)?.fetchedCount || 0,
      error: this.lastResults.get(provider.name)?.error || null
    }));
    return [
      ...implemented,
      { name: 'seek', label: 'SEEK', description: 'Not scraped: supported job-search access requires an approved partner integration', coverage: 'Australia and New Zealand', access: 'Partner access required', website: 'https://developer.seek.com/', status: 'partner-access' },
      { name: 'indeed', label: 'Indeed', description: 'Not scraped: supported API access requires an Indeed partner integration', coverage: 'Australia and worldwide', access: 'Partner access required', website: 'https://docs.indeed.com/', status: 'partner-access' },
      { name: 'upwork', label: 'Upwork', description: 'Marketplace access requires an approved OAuth application', coverage: 'Freelance marketplace', access: 'Approved application and OAuth credentials required', website: 'https://www.upwork.com/developer', status: 'partner-access' }
    ];
  }
}
