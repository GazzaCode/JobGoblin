const normalized = value => String(value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function classifyField(field) {
  const text = normalized(`${field.name} ${field.label} ${field.placeholder}`);
  if (field.type === 'file') return { category: 'KNOWN_DETERMINISTIC', key: /cover/.test(text) ? 'coverLetter' : /resume|cv/.test(text) ? 'resume' : null };
  if (/security clearance|password|social security|tax file|passport/.test(text)) return { category: 'SENSITIVE', key: field.name || null };
  const mappings = [
    ['firstName', /first name|given name/], ['lastName', /last name|surname|family name/], ['fullName', /full name/],
    ['email', /email/], ['phone', /phone|mobile/], ['address', /street address|address line/], ['city', /city|suburb/],
    ['country', /\bcountry\b/], ['state', /\bstate\b|province/], ['postcode', /postcode|postal code|zip/],
    ['linkedinUrl', /linkedin/], ['githubUrl', /github/], ['portfolioUrl', /portfolio|website/],
    ['salaryExpectation', /salary.*expect|expected salary/], ['employmentStatus', /employment status/]
  ];
  for (const [key, pattern] of mappings) if (pattern.test(text)) return { category: field.type === 'select-one' ? 'KNOWN_ENUM' : 'KNOWN_DETERMINISTIC', key };
  if (/work.*right|right.*work|work authori[sz]ation/.test(text)) return { category: 'KNOWN_ENUM', key: 'workRights' };
  if (/notice period|available to start/.test(text)) return { category: 'KNOWN_ENUM', key: 'noticePeriod' };
  if (/current employment/.test(text)) return { category: 'KNOWN_ENUM', key: 'employmentStatus' };
  if (/why.*role|why.*work|interest.*role/.test(text)) return { category: 'OPEN_ENDED', key: 'roleInterest' };
  if (/relevant experience|suitable.*role|experience.*position/.test(text)) return { category: 'OPEN_ENDED', key: 'relevantExperience' };
  if (field.type === 'checkbox' && /hybrid|working arrangement/.test(text)) return { category: 'KNOWN_ENUM', key: 'hybridAgreement' };
  return { category: field.required ? 'UNKNOWN' : 'UNSUPPORTED', key: field.name || null };
}
