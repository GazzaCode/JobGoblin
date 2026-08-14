import { scoreJob, shouldIncludeJob } from './scoring.js';
import { buildAdvertSearchUrl, parseExternalHttpUrl } from './advertLinks.js';

function rawMetadata(job) {
  if (job?.raw && typeof job.raw === 'object') return job.raw;
  try { return JSON.parse(job?.raw_json || '{}'); } catch { return {}; }
}

export function classifyAdvertLink(job) {
  const value = String(job?.url || '').trim();
  const parsed = parseExternalHttpUrl(value);
  if (!parsed) return { advertUrl: null, advertFallbackUrl: buildAdvertSearchUrl(job), advertLinkType: 'unavailable', listingSearchUrl: false };
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const raw = rawMetadata(job);
  const seekSearch = (host === 'seek.com.au' || host === 'au.seek.com') && !/^\/job\/\d+(?:\/|$)/i.test(parsed.pathname);
  const indeedSearch = /(?:^|\.)indeed\.com$/.test(host) && /\/jobs?$/i.test(parsed.pathname) && !parsed.searchParams.has('jk');
  const searchEngine = ((host === 'google.com' || host.startsWith('google.') || host.includes('.google.')) && parsed.pathname === '/search') ||
    ((host === 'bing.com' || host.endsWith('.bing.com')) && parsed.pathname === '/search') ||
    ((host === 'duckduckgo.com' || host.endsWith('.duckduckgo.com')) && parsed.pathname === '/');
  const genericSearchPath = /(?:^|\/)(?:search|job-search|jobs-search|search-jobs)(?:\/|$)/i.test(parsed.pathname) ||
    (/^\/jobs?\/?$/i.test(parsed.pathname) && ['q', 'query', 'keyword', 'keywords'].some(key => parsed.searchParams.has(key)));
  const isSearch = raw.listingSearchUrl === true || seekSearch || indeedSearch || searchEngine || genericSearchPath;
  return isSearch
    ? { advertUrl: null, advertFallbackUrl: value, advertLinkType: 'search', listingSearchUrl: true }
    : { advertUrl: value, advertFallbackUrl: null, advertLinkType: 'direct', listingSearchUrl: false };
}

export function createJobService(store, provider) {
  function normalise(value = '') {
    return String(value).toLowerCase().replace(/\b(pty|limited|ltd|inc|llc|plc|co|corporation)\b/g, '').replace(/[^a-z0-9+#.]+/g, ' ').trim();
  }

  function deduplicateJobs(jobs) {
    const statusPriority = { applied: 4, saved: 3, new: 2, dismissed: 1 };
    const groups = new Map();
    for (const job of jobs) {
      const key = `${normalise(job.company)}|${normalise(job.title)}`;
      const existing = groups.get(key);
      if (!existing) { groups.set(key, { ...job, duplicateSources: [job.provider], duplicateCount: 1 }); continue; }
      const currentPriority = statusPriority[job.status] || 0;
      const existingPriority = statusPriority[existing.status] || 0;
      const preferred = currentPriority > existingPriority || (currentPriority === existingPriority && job.score > existing.score) ? job : existing;
      const direct = [existing, job].find(item => item.advertLinkType === 'direct');
      const search = [existing, job].find(item => item.advertLinkType === 'search');
      const fallback = search?.advertFallbackUrl || [existing, job].find(item => item.advertFallbackUrl)?.advertFallbackUrl || null;
      const advert = direct || search || preferred;
      groups.set(key, {
        ...preferred,
        advertUrl: direct?.advertUrl || null,
        advertFallbackUrl: fallback,
        advertLinkType: advert.advertLinkType || 'unavailable',
        listingSearchUrl: !direct && Boolean(search),
        duplicateSources: [...new Set([...existing.duplicateSources, job.provider])],
        duplicateCount: existing.duplicateCount + 1
      });
    }
    return [...groups.values()];
  }

  let activeRefresh = null;
  function enrichJobs(preferences) {
    const ranked = store.listJobs()
      .map(job => ({ ...job, remote: Boolean(job.remote) }))
      .filter(job => shouldIncludeJob(job, preferences))
      .map(job => ({
        ...job,
        ...scoreJob(job, preferences),
        ...classifyAdvertLink(job),
        latestAnalysis: store.getLatestJobAnalysis?.(job.id) || null,
        applicationDocuments: (store.getApplicationDocuments?.(job.id) || []).map(item => ({ ...item, downloadUrl: `/api/documents/${item.id}/download` }))
      }))
      .sort((a, b) => b.score - a.score || String(b.published_at || '').localeCompare(String(a.published_at || '')));
    const unique = deduplicateJobs(ranked).sort((a, b) => b.score - a.score || String(b.published_at || '').localeCompare(String(a.published_at || '')));
    let shortlistRank = 0;
    const shortlistSize = Number(preferences.dailyShortlistSize) || 12;
    return unique.map(job => {
      const candidate = ['new', 'saved'].includes(job.status) && job.score >= 25 && shortlistRank < shortlistSize;
      if (candidate) shortlistRank += 1;
      return { ...job, dailyShortlist: candidate, shortlistRank: candidate ? shortlistRank : null };
    });
  }

  async function refresh() {
    if (activeRefresh) return activeRefresh;
    activeRefresh = (async () => {
      const startedAt = new Date().toISOString();
      const runId = store.startRun(provider.name, startedAt);
      try {
        const searchResult = await provider.search(store.getPreferences());
        const batches = searchResult.length && searchResult[0]?.jobs
          ? searchResult
          : [{ provider: provider.name, jobs: searchResult }];
        let fetchedCount = 0;
        let newCount = 0;
        for (const batch of batches) {
          fetchedCount += batch.jobs.length;
          newCount += store.upsertJobs(batch.jobs, batch.provider);
        }
        const result = { status: 'success', fetchedCount, newCount, finishedAt: new Date().toISOString(), sources: provider.status?.() || [] };
        store.finishRun(runId, result); return result;
      } catch (error) {
        store.finishRun(runId, { status: 'error', finishedAt: new Date().toISOString(), error: error.message });
        throw error;
      } finally { activeRefresh = null; }
    })();
    return activeRefresh;
  }
  async function dashboard() {
    if (!store.countJobs()) await refresh();
    const preferences = store.getPreferences();
    const master = store.getMasterResume?.() || null;
    return {
      jobs: enrichJobs(preferences),
      preferences, refresh: store.latestRun(), provider: { name: provider.name, label: provider.label, sources: provider.status?.() || [] }, refreshing: Boolean(activeRefresh),
      masterResume: master ? { filename: master.filename, updatedAt: master.updated_at, downloadUrl: '/api/master-resume/download' } : null
    };
  }
  async function listJobs(options = {}) {
    if (!store.countJobs()) await refresh();
    const offset = Math.max(0, Number(options.offset) || 0);
    const limit = Math.max(1, Math.min(100, Number(options.limit) || 24));
    const query = String(options.query || '').trim().toLowerCase();
    const status = String(options.status || '').trim();
    let jobs = enrichJobs(store.getPreferences());
    if (query) jobs = jobs.filter(job => `${job.title} ${job.company} ${job.location || ''} ${job.provider}`.toLowerCase().includes(query));
    if (status && status !== 'all') jobs = jobs.filter(job => job.status === status);
    if (options.shortlistOnly) jobs = jobs.filter(job => job.dailyShortlist);
    if (options.scope && options.scope !== 'all') jobs = jobs.filter(job => job.workScope === options.scope);
    if (options.category && options.category !== 'all') jobs = jobs.filter(job => job.categoryKey === options.category);
    const total = jobs.length;
    const items = jobs.slice(offset, offset + limit);
    return { items, pagination: { offset, limit, total, hasMore: offset + items.length < total } };
  }
  return { refresh, dashboard, listJobs, isRefreshing: () => Boolean(activeRefresh) };
}
