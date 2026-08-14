function includesAny(text, values) { return values.some(value => text.includes(String(value).toLowerCase())); }

export const jobFields = {
  'software-engineering': ['software engineer', 'software developer', 'application developer', 'backend engineer', 'backend developer', 'front end', 'frontend', 'full stack', 'fullstack'],
  devops: ['devops', 'site reliability', 'sre', 'platform engineer', 'cloud engineer', 'infrastructure engineer'],
  'integration-development': ['integration developer', 'integration engineer', 'api developer', 'middleware', 'mulesoft', 'boomi'],
  'cloud-integration': ['cloud integration', 'integration developer', 'integration engineer', 'backend integration', 'api integration', 'azure integration', 'integration specialist'],
  'java-development': ['java developer', 'java engineer', 'spring boot'],
  'dotnet-development': ['.net', 'dotnet', 'c#', 'asp.net'],
  'dotnet-mobile': ['maui', 'xamarin', 'mobile developer', 'mobile engineer', 'cross-platform developer'],
  'mobile-development': ['android', 'mobile developer', 'mobile development', 'mobile engineer', 'cross-platform mobile', 'cross-platform developer'],
  'ai-engineering': ['ai engineer', 'artificial intelligence engineer', 'llm engineer', 'generative ai', 'ai integration', 'ai software engineer'],
  'spatial-software': ['spatial software', 'spatial engineer', 'spatial modelling', 'geospatial developer', 'gis developer', 'geometry engineer']
};

export function classifyJob(job) {
  const text = `${job.title || ''} ${job.role_type || ''}`.toLowerCase();
  if (/freelance|independent|self[- ]employed/.test(text)) return { category: 'Freelance / Independent', categoryKey: 'freelance' };
  if (/contract|contractor|temporary|fixed[- ]term/.test(text)) return { category: 'Contract', categoryKey: 'contract' };
  if (/part[-_ ]time/.test(text)) return { category: 'Part time', categoryKey: 'part-time' };
  return { category: 'Full time', categoryKey: 'full-time' };
}

export function matchesRelevance(job, preferences) {
  const title = String(job.title || '').toLowerCase();
  const keywords = (preferences.keywords || []).map(value => String(value).trim().toLowerCase()).filter(Boolean);
  const fieldTerms = (preferences.selectedFields || []).flatMap(field => jobFields[field] || []);
  return includesAny(title, keywords) || includesAny(title, fieldTerms);
}

export function assessAustraliaEligibility(job, preferences = {}) {
  const location = String(job.location || '').toLowerCase();
  const evidence = `${location} ${String(job.description || '').slice(0, 1200).toLowerCase()}`;
  const preferred = (preferences.locations || []).map(value => String(value).toLowerCase()).filter(Boolean);
  const perth = /\bperth\b|western australia|\bwa\b/.test(location);
  const australia = perth || /\baustralia(?:n)?\b|new south wales|\bnsw\b|\bsydney\b|\bmelbourne\b|\bvictoria\b|\bbrisbane\b|\bqueensland\b|\badelaide\b|south australia|\bcanberra\b|\btasmania\b|\bhobart\b|northern territory|\bdarwin\b/.test(location);
  const remotePattern = /worldwide|world wide|work from anywhere|\banywhere\b|globally remote|global remote|all countries|\bapac\b|asia[- ]pacific|oceania|australasia/;
  const explicitLocation = remotePattern.test(location);
  const genericRemoteLocation = !location || /^remote(?:\s*[-—:]\s*(?:location )?not stated)?$/.test(location);
  const explicitRemote = explicitLocation || (job.remote && genericRemoteLocation && remotePattern.test(evidence));
  const preferredMatch = preferred.some(value => location.includes(value));
  if (perth) return { eligibility: 'eligible', eligibilityLabel: 'Perth / WA', workScope: 'perth' };
  if (australia || preferredMatch) return { eligibility: 'eligible', eligibilityLabel: 'Australia eligible', workScope: 'australia' };
  if (explicitRemote) return { eligibility: 'eligible', eligibilityLabel: 'Australia accepted', workScope: 'remote' };
  if (job.remote && (!location || /remote|not stated/.test(location))) return { eligibility: 'unclear', eligibilityLabel: 'Eligibility unclear', workScope: 'remote' };
  return { eligibility: 'ineligible', eligibilityLabel: 'Outside target locations', workScope: 'overseas' };
}

export function matchesEligibleLocation(job, preferences) {
  if (!(preferences.locations || []).length) return true;
  return assessAustraliaEligibility(job, preferences).eligibility === 'eligible';
}

export function shouldIncludeJob(job, preferences) {
  if (job.provider === 'discussed' || job.provider === 'manual') return true;
  const { categoryKey } = classifyJob(job);
  if (preferences.strictRelevance && !matchesRelevance(job, preferences)) return false;
  if (preferences.limitToEligibleLocations && !matchesEligibleLocation(job, preferences)) return false;
  if (!preferences.includeFreelance && categoryKey === 'freelance') return false;
  if (!preferences.includeContract && categoryKey === 'contract') return false;
  if (preferences.remotePreference === 'only' && !job.remote) return false;
  return true;
}

export function scoreJob(job, preferences, now = new Date()) {
  const reasons = [];
  let score = 0;
  const previouslyDiscussed = job.provider === 'discussed';
  if (previouslyDiscussed) { score += 100; reasons.push('Previously discussed priority (+100)'); }
  const classification = classifyJob(job);
  const eligibility = assessAustraliaEligibility(job, preferences);
  if (preferences.preferContract && classification.categoryKey === 'contract') { score += 25; reasons.push('Preferred contract role (+25)'); }
  const searchable = `${job.title}`.toLowerCase();
  const keywordMatches = (preferences.keywords || []).filter(k => searchable.includes(String(k).toLowerCase()));
  if (keywordMatches.length) { const points = Math.min(35, keywordMatches.length * 12); score += points; reasons.push(`Keywords: ${keywordMatches.join(', ')} (+${points})`); }
  const matchingFields = (preferences.selectedFields || []).filter(field => includesAny(searchable, jobFields[field] || []));
  if (matchingFields.length) { const points = Math.min(30, matchingFields.length * 20); score += points; reasons.push(`Selected job field match (+${points})`); }
  if ((preferences.roleTypes || []).length && includesAny(String(job.role_type || '').toLowerCase(), preferences.roleTypes)) { score += 15; reasons.push('Preferred role type (+15)'); }
  const locationMatches = (preferences.locations || []).length && includesAny(String(job.location || '').toLowerCase(), preferences.locations);
  if (locationMatches) { const points = preferences.favourLocations ? 60 : 20; score += points; reasons.push(`Preferred location (+${points})`); }
  else if (preferences.favourLocations && (preferences.locations || []).length && eligibility.eligibility !== 'eligible') { score -= 25; reasons.push('Outside preferred locations (-25)'); }
  if (preferences.remotePreference === 'prefer' && job.remote) { score += 10; reasons.push('Remote role (+10)'); }
  if (eligibility.workScope === 'remote') { score += 15; reasons.push('Explicitly accepts Australia-based applicants (+15)'); }
  if (preferences.remotePreference === 'only' && !job.remote && !previouslyDiscussed) { score -= 100; reasons.push('Not remote (-100)'); }
  const minimumSalary = Number(preferences.minimumSalary) || 0;
  if (minimumSalary && job.salary_max && job.salary_max >= minimumSalary) { score += 10; reasons.push('Meets salary target (+10)'); }
  const ageDays = Math.max(0, (now - new Date(job.published_at)) / 86400000);
  const recency = ageDays <= 2 ? 15 : ageDays <= 7 ? 10 : ageDays <= 14 ? 5 : 0;
  if (recency) { score += recency; reasons.push(`Posted ${Math.floor(ageDays)}d ago (+${recency})`); }
  return { score: Math.max(0, Math.round(score)), reasons: reasons.length ? reasons : ['No preference matches yet'], ...classification, ...eligibility, locationMatch: Boolean(locationMatches), previouslyDiscussed, listingSearchUrl: previouslyDiscussed };
}
