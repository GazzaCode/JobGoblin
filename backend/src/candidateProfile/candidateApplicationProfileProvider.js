function firstMatch(text, pattern) { return String(text || '').match(pattern)?.[0]?.trim() || ''; }
function phoneMatch(text) {
  const matches = String(text || '').match(/(?:\+?61|0)4[\d ()-]{7,}/g) || [];
  return matches.map(value => value.trim()).find(value => { const digits = value.replace(/\D/g, ''); return digits.length >= 10 && digits.length <= 12; }) || '';
}

export function createCandidateApplicationProfileProvider({ store, candidateProfileProvider }) {
  return {
    async getValues() {
      const explicit = store.getApplicationProfile();
      const candidate = await candidateProfileProvider.getProfile();
      const lines = candidate.contentText.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
      const name = String(explicit.fullName || lines[0] || '').trim().split(/\s+/);
      const inferred = {
        firstName: name[0] || '', lastName: name.slice(1).join(' '),
        email: firstMatch(candidate.contentText, /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i),
        phone: phoneMatch(candidate.contentText),
        city: /\bPerth\b/i.test(candidate.contentText) ? 'Perth' : '',
        state: /Western Australia|\bWA\b/i.test(candidate.contentText) ? 'Western Australia' : '',
        country: /Australia|\bPerth\b|Western Australia|\bWA\b/i.test(candidate.contentText) ? 'Australia' : ''
      };
      return { ...inferred, ...explicit, sourceResumeId: candidate.sourceId };
    }
  };
}
