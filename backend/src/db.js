import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const defaultPreferences = {
  keywords: ['.NET', 'C#', 'MAUI', 'Xamarin', 'Android', 'mobile development', 'cross-platform mobile development', 'software engineer', 'full stack', 'backend', 'integration', 'API', 'DevOps', 'cloud', 'AI engineer', 'LLM', 'spatial'],
  selectedFields: ['software-engineering', 'dotnet-development', 'dotnet-mobile', 'mobile-development', 'cloud-integration', 'devops', 'ai-engineering', 'spatial-software'],
  roleTypes: ['full_time', 'contract', 'freelance'],
  locations: ['Perth', 'Western Australia', 'Australia', 'New South Wales'],
  remotePreference: 'prefer',
  favourLocations: true,
  limitToEligibleLocations: true,
  strictRelevance: true,
  includeContract: true,
  includeFreelance: true,
  preferContract: true,
  minimumSalary: 0,
  refreshIntervalMinutes: 360,
  dailyShortlistSize: 12,
  preferencesVersion: 6
};

function appendUnique(values, additions) {
  const result = Array.isArray(values) ? [...values] : [];
  const existing = new Set(result.map(value => String(value).toLowerCase()));
  for (const value of additions) {
    if (!existing.has(value.toLowerCase())) { result.push(value); existing.add(value.toLowerCase()); }
  }
  return result;
}

function mapAnalysis(row) {
  return {
    id: row.id, jobId: row.job_id, matchScore: row.match_score, recommendation: row.recommendation, summary: row.summary,
    requiredSkills: JSON.parse(row.required_skills_json), preferredSkills: JSON.parse(row.preferred_skills_json),
    matchedSkills: JSON.parse(row.matched_skills_json), missingSkills: JSON.parse(row.missing_skills_json),
    responsibilities: JSON.parse(row.responsibilities_json), risks: JSON.parse(row.risks_json), reasons: JSON.parse(row.reasons_json),
    provider: row.provider, model: row.model, promptVersion: row.prompt_version, schemaVersion: row.schema_version, createdAt: row.created_at
  };
}

function mapApplicationTask(row) {
  return {
    id: row.id, jobId: row.job_id, analysisId: row.analysis_id, status: row.status,
    applicationUrl: row.application_url, resumeDocumentId: row.resume_document_id,
    coverLetterDocumentId: row.cover_letter_document_id, browserProfileId: row.browser_profile_id,
    createdAt: row.created_at, startedAt: row.started_at, completedAt: row.completed_at,
    lastError: row.last_error, pauseReason: row.pause_reason, currentUrl: row.current_url,
    currentStep: row.current_step, pendingQuestion: row.pending_question_json ? JSON.parse(row.pending_question_json) : null,
    updatedAt: row.updated_at
  };
}

function mapTaskEvent(row) {
  return { id: row.id, taskId: row.task_id, type: row.type, message: row.message, metadata: JSON.parse(row.metadata_json || '{}'), createdAt: row.created_at };
}

export function createStore(databasePath) {
  fs.mkdirSync(path.dirname(databasePath), { recursive: true });
  const db = new DatabaseSync(databasePath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS jobs (
      id TEXT PRIMARY KEY, provider TEXT NOT NULL, external_id TEXT NOT NULL,
      title TEXT NOT NULL, company TEXT NOT NULL, location TEXT, remote INTEGER NOT NULL DEFAULT 0,
      role_type TEXT, salary_min REAL, salary_max REAL, salary_text TEXT, published_at TEXT,
      url TEXT NOT NULL, description TEXT, status TEXT NOT NULL DEFAULT 'new', outcome TEXT NOT NULL DEFAULT 'none', first_seen_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL, raw_json TEXT, UNIQUE(provider, external_id)
    );
    CREATE TABLE IF NOT EXISTS deleted_jobs (
      id TEXT PRIMARY KEY, provider TEXT NOT NULL, external_id TEXT NOT NULL,
      deleted_at TEXT NOT NULL, UNIQUE(provider, external_id)
    );
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS refresh_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT, started_at TEXT NOT NULL, finished_at TEXT,
      status TEXT NOT NULL, provider TEXT NOT NULL, fetched_count INTEGER DEFAULT 0,
      new_count INTEGER DEFAULT 0, error TEXT
    );
    CREATE TABLE IF NOT EXISTS master_resumes (
      id INTEGER PRIMARY KEY CHECK (id = 1), filename TEXT NOT NULL, mime_type TEXT NOT NULL,
      source_path TEXT NOT NULL, content_text TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS application_documents (
      id TEXT PRIMARY KEY, job_id TEXT NOT NULL, kind TEXT NOT NULL,
      filename TEXT NOT NULL, file_path TEXT NOT NULL, mime_type TEXT NOT NULL,
      analysis_id TEXT, created_at TEXT NOT NULL, FOREIGN KEY(job_id) REFERENCES jobs(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_application_documents_job ON application_documents(job_id);
    CREATE TABLE IF NOT EXISTS job_analyses (
      id TEXT PRIMARY KEY, job_id TEXT NOT NULL, match_score INTEGER NOT NULL CHECK(match_score BETWEEN 0 AND 100),
      recommendation TEXT NOT NULL, summary TEXT NOT NULL,
      required_skills_json TEXT NOT NULL, preferred_skills_json TEXT NOT NULL,
      matched_skills_json TEXT NOT NULL, missing_skills_json TEXT NOT NULL,
      responsibilities_json TEXT NOT NULL, risks_json TEXT NOT NULL, reasons_json TEXT NOT NULL,
      provider TEXT NOT NULL, model TEXT NOT NULL, prompt_version TEXT NOT NULL,
      schema_version TEXT NOT NULL, created_at TEXT NOT NULL,
      FOREIGN KEY(job_id) REFERENCES jobs(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_job_analyses_job_created ON job_analyses(job_id, created_at DESC);
    CREATE TABLE IF NOT EXISTS application_tasks (
      id TEXT PRIMARY KEY, job_id TEXT NOT NULL, analysis_id TEXT NOT NULL, status TEXT NOT NULL,
      application_url TEXT NOT NULL, resume_document_id TEXT NOT NULL, cover_letter_document_id TEXT,
      browser_profile_id TEXT NOT NULL, created_at TEXT NOT NULL, started_at TEXT, completed_at TEXT,
      last_error TEXT, pause_reason TEXT, current_url TEXT, current_step TEXT,
      pending_question_json TEXT, updated_at TEXT NOT NULL,
      FOREIGN KEY(job_id) REFERENCES jobs(id) ON DELETE CASCADE,
      FOREIGN KEY(analysis_id) REFERENCES job_analyses(id)
    );
    CREATE INDEX IF NOT EXISTS idx_application_tasks_job_created ON application_tasks(job_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_application_tasks_status_created ON application_tasks(status, created_at);
    CREATE TABLE IF NOT EXISTS application_task_events (
      id TEXT PRIMARY KEY, task_id TEXT NOT NULL, type TEXT NOT NULL, message TEXT NOT NULL,
      metadata_json TEXT NOT NULL, created_at TEXT NOT NULL,
      FOREIGN KEY(task_id) REFERENCES application_tasks(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_application_task_events_task_created ON application_task_events(task_id, created_at);
    CREATE TABLE IF NOT EXISTS application_task_answers (
      id TEXT PRIMARY KEY, task_id TEXT NOT NULL, field_key TEXT NOT NULL, question TEXT NOT NULL,
      answer TEXT NOT NULL, confidence TEXT NOT NULL, source TEXT NOT NULL,
      requires_review INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL,
      FOREIGN KEY(task_id) REFERENCES application_tasks(id) ON DELETE CASCADE,
      UNIQUE(task_id, field_key)
    );
  `);
  const jobColumns = db.prepare('PRAGMA table_info(jobs)').all().map(column => column.name);
  if (!jobColumns.includes('outcome')) db.exec("ALTER TABLE jobs ADD COLUMN outcome TEXT NOT NULL DEFAULT 'none'");
  const applicationDocumentColumns = db.prepare('PRAGMA table_info(application_documents)').all().map(column => column.name);
  if (!applicationDocumentColumns.includes('analysis_id')) db.exec('ALTER TABLE application_documents ADD COLUMN analysis_id TEXT');
  const taskForeignKeys = db.prepare('PRAGMA foreign_key_list(application_tasks)').all();
  if (taskForeignKeys.some(key => key.table === 'application_documents')) {
    db.exec(`
      PRAGMA foreign_keys=OFF;
      PRAGMA legacy_alter_table=ON;
      BEGIN;
      ALTER TABLE application_tasks RENAME TO application_tasks_with_document_fks;
      CREATE TABLE application_tasks (
        id TEXT PRIMARY KEY, job_id TEXT NOT NULL, analysis_id TEXT NOT NULL, status TEXT NOT NULL,
        application_url TEXT NOT NULL, resume_document_id TEXT NOT NULL, cover_letter_document_id TEXT,
        browser_profile_id TEXT NOT NULL, created_at TEXT NOT NULL, started_at TEXT, completed_at TEXT,
        last_error TEXT, pause_reason TEXT, current_url TEXT, current_step TEXT,
        pending_question_json TEXT, updated_at TEXT NOT NULL,
        FOREIGN KEY(job_id) REFERENCES jobs(id) ON DELETE CASCADE,
        FOREIGN KEY(analysis_id) REFERENCES job_analyses(id)
      );
      INSERT INTO application_tasks SELECT * FROM application_tasks_with_document_fks;
      DROP TABLE application_tasks_with_document_fks;
      CREATE INDEX idx_application_tasks_job_created ON application_tasks(job_id, created_at DESC);
      CREATE INDEX idx_application_tasks_status_created ON application_tasks(status, created_at);
      COMMIT;
      PRAGMA legacy_alter_table=OFF;
      PRAGMA foreign_keys=ON;
    `);
  }
  const existing = db.prepare("SELECT value FROM settings WHERE key='preferences'").get();
  if (!existing) db.prepare("INSERT INTO settings(key,value) VALUES('preferences',?)").run(JSON.stringify(defaultPreferences));
  else {
    let stored = JSON.parse(existing.value);
    let changed = false;
    if (!stored.preferencesVersion || stored.preferencesVersion < 5) {
      stored = { ...defaultPreferences, ...stored, keywords: defaultPreferences.keywords, selectedFields: defaultPreferences.selectedFields, locations: defaultPreferences.locations, roleTypes: defaultPreferences.roleTypes, preferContract: true, limitToEligibleLocations: true, refreshIntervalMinutes: Math.max(360, Number(stored.refreshIntervalMinutes) || 360), dailyShortlistSize: 12, preferencesVersion: 5 };
      changed = true;
    }
    if (stored.preferencesVersion < 6) {
      stored = {
        ...stored,
        keywords: appendUnique(stored.keywords, ['Android', 'mobile development', 'cross-platform mobile development']),
        selectedFields: appendUnique(stored.selectedFields, ['mobile-development']),
        preferencesVersion: 6
      };
      changed = true;
    }
    if (changed) db.prepare("UPDATE settings SET value=? WHERE key='preferences'").run(JSON.stringify(stored));
  }

  const getPreferences = () => ({ ...defaultPreferences, ...JSON.parse(db.prepare("SELECT value FROM settings WHERE key='preferences'").get().value) });
  return {
    db,
    getPreferences,
    savePreferences(value) {
      const merged = { ...defaultPreferences, ...value };
      merged.preferencesVersion = defaultPreferences.preferencesVersion;
      merged.refreshIntervalMinutes = Math.max(360, Math.min(1440, Number(merged.refreshIntervalMinutes) || 360));
      merged.dailyShortlistSize = Math.max(5, Math.min(30, Number(merged.dailyShortlistSize) || 12));
      db.prepare("UPDATE settings SET value=? WHERE key='preferences'").run(JSON.stringify(merged));
      return merged;
    },
    upsertJobs(jobs, provider, now = new Date().toISOString()) {
      const find = db.prepare('SELECT id,url,raw_json FROM jobs WHERE provider=? AND external_id=?');
      const wasDeleted = db.prepare('SELECT 1 FROM deleted_jobs WHERE provider=? AND external_id=?');
      const insert = db.prepare(`INSERT INTO jobs(id,provider,external_id,title,company,location,remote,role_type,salary_min,salary_max,salary_text,published_at,url,description,status,first_seen_at,last_seen_at,raw_json)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
      const update = db.prepare(`UPDATE jobs SET title=?,company=?,location=?,remote=?,role_type=?,salary_min=?,salary_max=?,salary_text=?,published_at=?,url=?,description=?,last_seen_at=?,raw_json=? WHERE provider=? AND external_id=?`);
      let added = 0;
      db.exec('BEGIN');
      try {
        for (const job of jobs) {
          if (wasDeleted.get(provider, job.externalId)) continue;
          const existing = find.get(provider, job.externalId);
          if (existing) {
            let existingRaw = {};
            try { existingRaw = JSON.parse(existing.raw_json || '{}'); } catch { /* Ignore malformed legacy metadata. */ }
            const hasManualAdvertUrl = existingRaw.manualAdvertUrl === true;
            const raw = hasManualAdvertUrl
              ? { ...(job.raw || {}), manualAdvertUrl: true, listingSearchUrl: false }
              : (job.raw || {});
            update.run(job.title, job.company, job.location, job.remote ? 1 : 0, job.roleType, job.salaryMin, job.salaryMax, job.salaryText, job.publishedAt, hasManualAdvertUrl ? existing.url : job.url, job.description, now, JSON.stringify(raw), provider, job.externalId);
          } else {
            insert.run(`${provider}:${job.externalId}`, provider, job.externalId, job.title, job.company, job.location, job.remote ? 1 : 0, job.roleType, job.salaryMin, job.salaryMax, job.salaryText, job.publishedAt, job.url, job.description, 'new', now, now, JSON.stringify(job.raw || {}));
            added++;
          }
        }
        db.exec('COMMIT');
      } catch (error) { db.exec('ROLLBACK'); throw error; }
      return added;
    },
    listJobs() { return db.prepare('SELECT * FROM jobs ORDER BY published_at DESC, first_seen_at DESC').all(); },
    getJob(id) { return db.prepare('SELECT * FROM jobs WHERE id=?').get(id) || null; },
    createManualJob(value, now = new Date().toISOString()) {
      const id = value.id;
      db.prepare(`INSERT INTO jobs(id,provider,external_id,title,company,location,remote,role_type,salary_min,salary_max,salary_text,published_at,url,description,status,first_seen_at,last_seen_at,raw_json)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(id, 'manual', value.externalId, value.title, value.company, value.location || '', value.remote ? 1 : 0,
          value.roleType || '', value.salaryMin ?? null, value.salaryMax ?? null, value.salaryText || '', null,
          value.url || '', value.description || '', value.status || 'saved', now, now, JSON.stringify(value.raw || { source: 'manual' }));
      return this.getJob(id);
    },
    findImportDuplicate({ normalizedUrl = '', title = '', company = '' }) {
      const normalize = value => String(value || '').toLowerCase().replace(/\b(pty\.?\s*ltd\.?|limited|inc\.?|llc)\b/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
      const normalizeUrl = value => { try { const url = new URL(value); url.hash = ''; for (const key of [...url.searchParams.keys()]) if (/^(utm_|ref$|source$|tracking)/i.test(key)) url.searchParams.delete(key); return url.toString().replace(/\/$/, '').toLowerCase(); } catch { return ''; } };
      for (const row of db.prepare('SELECT id,title,company,url,status,outcome,raw_json FROM jobs').all()) {
        let raw = {}; try { raw = JSON.parse(row.raw_json || '{}'); } catch { /* Ignore malformed legacy metadata. */ }
        const sameUrl = normalizedUrl && (raw.normalizedUrl === normalizedUrl || normalizeUrl(row.url) === normalizedUrl);
        const sameIdentity = title && company && normalize(row.title) === title && normalize(row.company) === company;
        if (sameUrl || sameIdentity) return { id: row.id, title: row.title, company: row.company, url: row.url, status: row.status, outcome: row.outcome, match: sameUrl ? 'url' : 'company-title' };
      }
      return null;
    },
    updateManualJob(id, value) {
      const result = db.prepare(`UPDATE jobs SET title=?,company=?,location=?,remote=?,role_type=?,salary_min=?,salary_max=?,salary_text=?,url=?,description=?,last_seen_at=? WHERE id=?`)
        .run(value.title, value.company, value.location || '', value.remote ? 1 : 0, value.roleType || '', value.salaryMin ?? null,
          value.salaryMax ?? null, value.salaryText || '', value.url || '', value.description || '', new Date().toISOString(), id);
      return result.changes ? this.getJob(id) : null;
    },
    updateJobAdvertUrl(id, url, now = new Date().toISOString()) {
      const existing = this.getJob(id);
      if (!existing) return null;
      let raw = {};
      try { raw = JSON.parse(existing.raw_json || '{}'); } catch { /* Replace malformed legacy metadata. */ }
      const result = db.prepare('UPDATE jobs SET url=?,raw_json=?,last_seen_at=? WHERE id=?')
        .run(url, JSON.stringify({ ...raw, manualAdvertUrl: true, listingSearchUrl: false }), now, id);
      return result.changes ? this.getJob(id) : null;
    },
    countJobs() { return db.prepare('SELECT COUNT(*) count FROM jobs').get().count; },
    updateStatus(id, status) {
      const result = db.prepare('UPDATE jobs SET status=? WHERE id=?').run(status, id);
      return result.changes > 0;
    },
    updateOutcome(id, outcome) {
      const result = db.prepare('UPDATE jobs SET outcome=? WHERE id=?').run(outcome, id);
      return result.changes > 0;
    },
    deleteJob(id, now = new Date().toISOString()) {
      const job = this.getJob(id);
      if (!job) return null;
      const documentPaths = db.prepare('SELECT file_path FROM application_documents WHERE job_id=?').all(id).map(row => row.file_path);
      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare('DELETE FROM application_task_answers WHERE task_id IN (SELECT id FROM application_tasks WHERE job_id=?)').run(id);
        db.prepare('DELETE FROM application_task_events WHERE task_id IN (SELECT id FROM application_tasks WHERE job_id=?)').run(id);
        db.prepare('DELETE FROM application_tasks WHERE job_id=?').run(id);
        db.prepare('DELETE FROM application_documents WHERE job_id=?').run(id);
        db.prepare('DELETE FROM job_analyses WHERE job_id=?').run(id);
        db.prepare(`INSERT INTO deleted_jobs(id,provider,external_id,deleted_at) VALUES(?,?,?,?)
          ON CONFLICT(provider,external_id) DO UPDATE SET id=excluded.id,deleted_at=excluded.deleted_at`)
          .run(job.id, job.provider, job.external_id, now);
        db.prepare('DELETE FROM jobs WHERE id=?').run(id);
        db.exec('COMMIT');
        return { job, documentPaths };
      } catch (error) { db.exec('ROLLBACK'); throw error; }
    },
    importCommandCentreApplication() {
      const marker = db.prepare("SELECT value FROM settings WHERE key='command_centre_import_v1'").get();
      if (marker) return false;
      db.prepare("UPDATE jobs SET status='applied' WHERE id='discussed:green-light-ps-dotnet-maui-mobile-perth'").run();
      db.prepare("INSERT INTO settings(key,value) VALUES('command_centre_import_v1',?)").run(new Date().toISOString());
      return true;
    },
    getMasterResume() { return db.prepare('SELECT * FROM master_resumes WHERE id=1').get() || null; },
    saveMasterResume(value) {
      db.prepare(`INSERT INTO master_resumes(id,filename,mime_type,source_path,content_text,updated_at)
        VALUES(1,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET filename=excluded.filename,mime_type=excluded.mime_type,
        source_path=excluded.source_path,content_text=excluded.content_text,updated_at=excluded.updated_at`)
        .run(value.filename, value.mimeType, value.sourcePath, value.contentText, value.updatedAt);
      return this.getMasterResume();
    },
    replaceApplicationDocuments(jobId, documents) {
      const existing = db.prepare('SELECT * FROM application_documents WHERE job_id=?').all(jobId);
      db.exec('BEGIN');
      try {
        db.prepare('DELETE FROM application_documents WHERE job_id=?').run(jobId);
        const insert = db.prepare('INSERT INTO application_documents(id,job_id,kind,filename,file_path,mime_type,analysis_id,created_at) VALUES(?,?,?,?,?,?,?,?)');
        for (const item of documents) insert.run(item.id, jobId, item.kind, item.filename, item.filePath, item.mimeType, item.analysisId || null, item.createdAt);
        db.exec('COMMIT');
      } catch (error) { db.exec('ROLLBACK'); throw error; }
      return existing;
    },
    getApplicationDocuments(jobId) { return db.prepare('SELECT id,kind,filename,mime_type,analysis_id,created_at FROM application_documents WHERE job_id=? ORDER BY kind DESC').all(jobId); },
    getDocument(id) { return db.prepare('SELECT * FROM application_documents WHERE id=?').get(id) || null; },
    saveJobAnalysis(value) {
      db.prepare(`INSERT INTO job_analyses(id,job_id,match_score,recommendation,summary,required_skills_json,preferred_skills_json,matched_skills_json,missing_skills_json,responsibilities_json,risks_json,reasons_json,provider,model,prompt_version,schema_version,created_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(value.id, value.jobId, value.matchScore, value.recommendation, value.summary,
          JSON.stringify(value.requiredSkills), JSON.stringify(value.preferredSkills), JSON.stringify(value.matchedSkills),
          JSON.stringify(value.missingSkills), JSON.stringify(value.responsibilities), JSON.stringify(value.risks), JSON.stringify(value.reasons),
          value.provider, value.model, value.promptVersion, value.schemaVersion, value.createdAt);
      return this.getJobAnalysis(value.id);
    },
    getJobAnalysis(id) {
      const row = db.prepare('SELECT * FROM job_analyses WHERE id=?').get(id);
      return row ? mapAnalysis(row) : null;
    },
    getLatestJobAnalysis(jobId) {
      const row = db.prepare('SELECT * FROM job_analyses WHERE job_id=? ORDER BY created_at DESC, rowid DESC LIMIT 1').get(jobId);
      return row ? mapAnalysis(row) : null;
    },
    listJobAnalyses(jobId) { return db.prepare('SELECT * FROM job_analyses WHERE job_id=? ORDER BY created_at DESC, rowid DESC').all(jobId).map(mapAnalysis); },
    getApplicationProfile() {
      const row = db.prepare("SELECT value FROM settings WHERE key='application_profile'").get();
      return row ? JSON.parse(row.value) : {};
    },
    saveApplicationProfile(value) {
      db.prepare("INSERT INTO settings(key,value) VALUES('application_profile',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(value));
      return this.getApplicationProfile();
    },
    createApplicationTask(value) {
      db.prepare(`INSERT INTO application_tasks(id,job_id,analysis_id,status,application_url,resume_document_id,cover_letter_document_id,browser_profile_id,created_at,started_at,completed_at,last_error,pause_reason,current_url,current_step,pending_question_json,updated_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(value.id, value.jobId, value.analysisId, value.status, value.applicationUrl, value.resumeDocumentId,
          value.coverLetterDocumentId || null, value.browserProfileId, value.createdAt, value.startedAt || null,
          value.completedAt || null, value.lastError || null, value.pauseReason || null, value.currentUrl || null,
          value.currentStep || null, value.pendingQuestion ? JSON.stringify(value.pendingQuestion) : null, value.updatedAt || value.createdAt);
      return this.getApplicationTask(value.id);
    },
    getApplicationTask(id) {
      const row = db.prepare('SELECT * FROM application_tasks WHERE id=?').get(id);
      return row ? mapApplicationTask(row) : null;
    },
    listApplicationTasks(jobId) {
      const rows = jobId ? db.prepare('SELECT * FROM application_tasks WHERE job_id=? ORDER BY created_at DESC').all(jobId) : db.prepare('SELECT * FROM application_tasks ORDER BY created_at DESC').all();
      return rows.map(mapApplicationTask);
    },
    findActiveApplicationTask(jobId) {
      const row = db.prepare("SELECT * FROM application_tasks WHERE job_id=? AND status IN ('QUEUED','PREPARING','READY','RUNNING','PAUSED','NEEDS_INPUT','READY_FOR_REVIEW') ORDER BY created_at DESC LIMIT 1").get(jobId);
      return row ? mapApplicationTask(row) : null;
    },
    updateApplicationTask(id, changes) {
      const columns = { status: 'status', startedAt: 'started_at', completedAt: 'completed_at', lastError: 'last_error', pauseReason: 'pause_reason', currentUrl: 'current_url', currentStep: 'current_step', pendingQuestion: 'pending_question_json', updatedAt: 'updated_at' };
      const entries = Object.entries(changes).filter(([key]) => columns[key]);
      if (!entries.length) return this.getApplicationTask(id);
      const values = entries.map(([key, value]) => key === 'pendingQuestion' && value ? JSON.stringify(value) : value);
      db.prepare(`UPDATE application_tasks SET ${entries.map(([key]) => `${columns[key]}=?`).join(',')} WHERE id=?`).run(...values, id);
      return this.getApplicationTask(id);
    },
    claimApplicationTask(id, now = new Date().toISOString()) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const row = db.prepare("SELECT * FROM application_tasks WHERE id=? AND status IN ('QUEUED','READY')").get(id);
        if (!row) { db.exec('COMMIT'); return null; }
        db.prepare("UPDATE application_tasks SET status='RUNNING',started_at=COALESCE(started_at,?),last_error=NULL,pause_reason=NULL,pending_question_json=NULL,updated_at=? WHERE id=?").run(now, now, id);
        db.exec('COMMIT');
        return this.getApplicationTask(id);
      } catch (error) { db.exec('ROLLBACK'); throw error; }
    },
    addApplicationTaskEvent(value) {
      db.prepare('INSERT INTO application_task_events(id,task_id,type,message,metadata_json,created_at) VALUES(?,?,?,?,?,?)')
        .run(value.id, value.taskId, value.type, value.message, JSON.stringify(value.metadata || {}), value.createdAt);
      return mapTaskEvent(db.prepare('SELECT * FROM application_task_events WHERE id=?').get(value.id));
    },
    listApplicationTaskEvents(taskId) { return db.prepare('SELECT * FROM application_task_events WHERE task_id=? ORDER BY created_at,rowid').all(taskId).map(mapTaskEvent); },
    saveApplicationTaskAnswer(value) {
      db.prepare(`INSERT INTO application_task_answers(id,task_id,field_key,question,answer,confidence,source,requires_review,created_at)
        VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(task_id,field_key) DO UPDATE SET answer=excluded.answer,confidence=excluded.confidence,source=excluded.source,requires_review=excluded.requires_review,created_at=excluded.created_at`)
        .run(value.id, value.taskId, value.fieldKey, value.question, value.answer, value.confidence, value.source, value.requiresReview ? 1 : 0, value.createdAt);
      return this.getApplicationTaskAnswer(value.taskId, value.fieldKey);
    },
    getApplicationTaskAnswer(taskId, fieldKey) {
      const row = db.prepare('SELECT * FROM application_task_answers WHERE task_id=? AND field_key=?').get(taskId, fieldKey);
      return row ? { id: row.id, taskId: row.task_id, fieldKey: row.field_key, question: row.question, answer: row.answer, confidence: row.confidence, source: row.source, requiresReview: Boolean(row.requires_review), createdAt: row.created_at } : null;
    },
    listApplicationTaskAnswers(taskId) { return db.prepare('SELECT * FROM application_task_answers WHERE task_id=? ORDER BY created_at').all(taskId).map(row => ({ id: row.id, taskId: row.task_id, fieldKey: row.field_key, question: row.question, answer: row.answer, confidence: row.confidence, source: row.source, requiresReview: Boolean(row.requires_review), createdAt: row.created_at })); },
    startRun(provider, startedAt) { return Number(db.prepare("INSERT INTO refresh_runs(started_at,status,provider) VALUES(?,'running',?)").run(startedAt, provider).lastInsertRowid); },
    finishRun(id, values) { db.prepare('UPDATE refresh_runs SET finished_at=?,status=?,fetched_count=?,new_count=?,error=? WHERE id=?').run(values.finishedAt, values.status, values.fetchedCount || 0, values.newCount || 0, values.error || null, id); },
    latestRun() { return db.prepare('SELECT * FROM refresh_runs ORDER BY id DESC LIMIT 1').get() || null; },
    close() { db.close(); }
  };
}
