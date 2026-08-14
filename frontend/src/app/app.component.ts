import { CommonModule } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { JobApiService } from './core/job-api.service';
import { ApplicationOutcome, ApplicationTask, CandidateApplicationProfile, Dashboard, Job, JobAnalysis, JobImportDraft, JobImportDuplicate, JobStatus, Pagination, Preferences } from './models';

type View = 'applications' | 'search' | 'settings';
type Filter = 'all' | JobStatus;
type OpportunityFilter = 'shortlist' | 'all' | 'perth' | 'australia' | 'remote' | 'contract' | 'freelance';
type ApplicationView = 'current' | 'history';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './app.component.html',
  styleUrls: ['./app.component.css', './nav-fixes.css']
})
export class AppComponent {
  private readonly api = inject(JobApiService);
  readonly view = signal<View>('applications');
  readonly applicationView = signal<ApplicationView>('current');
  readonly filter = signal<Filter>('all');
  readonly opportunityFilter = signal<OpportunityFilter>('shortlist');
  readonly dashboard = signal<Dashboard | null>(null);
  readonly feedJobs = signal<Job[]>([]);
  readonly pagination = signal<Pagination>({ offset: 0, limit: 12, total: 0, hasMore: false });
  readonly selectedJob = signal<Job | null>(null);
  readonly loading = signal(true);
  readonly refreshing = signal(false);
  readonly loadingMore = signal(false);
  readonly error = signal('');
  readonly saveMessage = signal('');
  readonly masterResumeOpen = signal(false);
  readonly newApplicationOpen = signal(false);
  readonly masterMode = signal<'upload' | 'create'>('upload');
  readonly masterSaving = signal(false);
  readonly tailoringJobId = signal('');
  readonly analysingJobId = signal('');
  readonly creatingApplication = signal(false);
  readonly importStep = signal<'url' | 'assisted' | 'preview'>('url');
  readonly importingJob = signal(false);
  readonly importMessage = signal('');
  readonly importDuplicate = signal<JobImportDuplicate | null>(null);
  readonly analysisHistory = signal<JobAnalysis[]>([]);
  readonly applicationTasks = signal<ApplicationTask[]>([]);
  readonly browserTaskBusy = signal(false);
  readonly deletingJobId = signal('');
  readonly editingAdvertUrlJobId = signal('');
  readonly savingAdvertUrlJobId = signal('');
  readonly advertUrlMessage = signal('');
  readonly advertUrlNotice = signal('');
  readonly query = signal('');
  readonly applicationQuery = signal('');

  masterName = 'Master resume';
  masterContent = '';
  masterUpload: { filename: string; mimeType: string; dataBase64: string } | null = null;
  importUrl = '';
  importText = '';
  importDraft: JobImportDraft = this.emptyImportDraft();
  applicationProfile: CandidateApplicationProfile = { firstName: '', lastName: '', email: '', phone: '', city: '', state: 'Western Australia', postcode: '', country: 'Australia', workRights: '', noticePeriod: '' };
  taskAnswerText = '';
  advertUrlDraft = '';
  settings: Preferences = { keywords: ['.NET', 'C#', 'MAUI', 'Xamarin', 'Android', 'mobile development', 'cross-platform mobile development', 'software engineer', 'full stack', 'backend', 'integration', 'API', 'DevOps', 'cloud', 'AI engineer', 'LLM', 'spatial'], selectedFields: ['software-engineering', 'dotnet-development', 'dotnet-mobile', 'mobile-development', 'cloud-integration', 'devops', 'ai-engineering', 'spatial-software'], roleTypes: ['full_time', 'contract', 'freelance'], locations: ['Perth', 'Western Australia', 'Australia', 'New South Wales'], remotePreference: 'prefer', favourLocations: true, limitToEligibleLocations: true, strictRelevance: true, includeContract: true, includeFreelance: true, preferContract: true, minimumSalary: 0, refreshIntervalMinutes: 360, dailyShortlistSize: 12, preferencesVersion: 6 };
  keywordsText = '';
  locationsText = '';
  readonly jobFields = [{ id: 'software-engineering', label: 'Software Engineering' }, { id: 'dotnet-development', label: '.NET / C# Development' }, { id: 'dotnet-mobile', label: '.NET MAUI / Mobile' }, { id: 'mobile-development', label: 'Android / Mobile / Cross-platform' }, { id: 'cloud-integration', label: 'Cloud & Backend Integration' }, { id: 'devops', label: 'DevOps / Platform' }, { id: 'ai-engineering', label: 'AI / LLM Integration Engineering' }, { id: 'spatial-software', label: 'Spatial / Geospatial Software' }];

  readonly searchedJobs = computed(() => {
    const q = this.query().toLowerCase().trim();
    const filtered = this.filter() === 'all' ? this.feedJobs() : this.feedJobs().filter(job => job.status === this.filter());
    return q ? filtered.filter(job => `${job.title} ${job.company} ${job.location} ${job.provider}`.toLowerCase().includes(q)) : filtered;
  });
  readonly currentApplications = computed(() => (this.dashboard()?.jobs ?? []).filter(job => (job.status === 'applied' || job.status === 'saved') && job.outcome === 'none'));
  readonly pastApplications = computed(() => (this.dashboard()?.jobs ?? []).filter(job => job.outcome === 'successful' || job.outcome === 'unsuccessful'));
  readonly applications = computed(() => {
    const q = this.applicationQuery().toLowerCase().trim();
    const jobs = this.applicationView() === 'current' ? this.currentApplications() : this.pastApplications();
    return q ? jobs.filter(job => `${job.title} ${job.company} ${job.location || ''}`.toLowerCase().includes(q)) : jobs;
  });
  readonly appliedCount = computed(() => this.currentApplications().filter(job => job.status === 'applied').length);
  readonly averageMatch = computed(() => this.currentApplications().length ? Math.round(this.currentApplications().reduce((sum, job) => sum + this.matchPercent(job), 0) / this.currentApplications().length) : 0);

  constructor() { void this.load(); }

  async load() {
    this.loading.set(true); this.error.set('');
    try {
      const selectedId = this.selectedJob()?.id;
      const dashboard = await this.api.dashboard();
      this.dashboard.set(dashboard);
      this.settings = { ...dashboard.preferences };
      this.keywordsText = dashboard.preferences.keywords.join(', ');
      this.locationsText = dashboard.preferences.locations.join(', ');
      if (dashboard.masterResume) {
        try { this.applicationProfile = { ...this.applicationProfile, ...await this.api.applicationProfile() }; }
        catch { /* Search and shortlisting remain available if application details cannot be loaded. */ }
      }
      const selected = selectedId ? this.applications().find(job => job.id === selectedId) : null;
      this.selectedJob.set(selected ?? this.applications()[0] ?? null);
      if (this.selectedJob()) await this.loadAnalysisHistory(this.selectedJob()!.id);
      await this.loadJobs(true);
    } catch (error) { this.error.set(this.message(error)); }
    finally { this.loading.set(false); }
  }

  async loadJobs(reset = false) {
    if (this.loadingMore()) return;
    this.loadingMore.set(true);
    try {
      const opportunity = this.opportunityFilter();
      const page = await this.api.jobs(reset ? 0 : this.feedJobs().length, 12, {
        shortlistOnly: opportunity === 'shortlist',
        scope: ['perth', 'australia', 'remote'].includes(opportunity) ? opportunity : undefined,
        category: ['contract', 'freelance'].includes(opportunity) ? opportunity : undefined
      });
      this.feedJobs.set(reset ? page.items : [...this.feedJobs(), ...page.items]);
      this.pagination.set(page.pagination);
    } catch (error) { this.error.set(this.message(error)); }
    finally { this.loadingMore.set(false); }
  }

  async refresh() { this.refreshing.set(true); try { await this.api.refresh(); await this.load(); } catch (error) { this.error.set(this.message(error)); } finally { this.refreshing.set(false); } }
  async changeOpportunityFilter(value: OpportunityFilter) { this.opportunityFilter.set(value); this.feedJobs.set([]); await this.loadJobs(true); }
  async updateStatus(job: Job, status: JobStatus) {
    this.error.set('');
    try {
      await this.api.updateStatus(job.id, status);
      this.patchJob(job.id, { status });
      if (!this.applications().some(item => item.id === job.id)) await this.selectJob(this.applications()[0] ?? null);
    } catch (error) { this.error.set(this.message(error)); }
  }
  async updateOutcome(job: Job, outcome: ApplicationOutcome) {
    this.error.set('');
    try {
      await this.api.updateOutcome(job.id, outcome);
      this.patchJob(job.id, { outcome });
      if (!this.applications().some(item => item.id === job.id)) await this.selectJob(this.applications()[0] ?? null);
    } catch (error) { this.error.set(this.message(error)); }
  }
  async deleteJob(job: Job) {
    if (!window.confirm(`Permanently delete ${job.title} at ${job.company}?\n\nThis removes the job, its analysis, application files and task history. This cannot be undone.`)) return;
    this.deletingJobId.set(job.id); this.error.set('');
    try {
      await this.api.deleteJob(job.id);
      this.dashboard.update(value => value ? { ...value, jobs: value.jobs.filter(item => item.id !== job.id) } : value);
      this.feedJobs.update(jobs => jobs.filter(item => item.id !== job.id));
      if (this.selectedJob()?.id === job.id) await this.selectJob(this.applications()[0] ?? null);
    } catch (error) { this.error.set(this.message(error)); }
    finally { this.deletingJobId.set(''); }
  }
  async saveSettings() { const split = (value: string) => value.split(',').map(item => item.trim()).filter(Boolean); this.saveMessage.set('Saving...'); try { await this.api.saveSettings({ ...this.settings, keywords: split(this.keywordsText), locations: split(this.locationsText) }); this.saveMessage.set('Saved'); await this.load(); } catch (error) { this.saveMessage.set(this.message(error)); } }
  show(view: View) { this.view.set(view); if (view === 'applications') void this.selectJob(this.applications()[0] ?? null); }
  setApplicationView(view: ApplicationView) { this.applicationView.set(view); void this.selectJob(this.applications()[0] ?? null); }
  async selectJob(job: Job | null) { this.cancelAdvertUrlEdit(); this.advertUrlNotice.set(''); this.selectedJob.set(job); this.analysisHistory.set([]); this.applicationTasks.set([]); if (job) { await this.loadAnalysisHistory(job.id); await this.loadApplicationTasks(job.id); } }
  async loadAnalysisHistory(jobId: string) { try { const result = await this.api.analysisHistory(jobId); if (this.selectedJob()?.id === jobId) { this.analysisHistory.set(result.history); if (result.latest) this.selectedJob.update(job => job ? { ...job, latestAnalysis: result.latest } : job); } } catch { this.analysisHistory.set([]); } }
  async loadApplicationTasks(jobId: string) { try { const tasks = await this.api.applicationTasks(jobId); if (this.selectedJob()?.id === jobId) this.applicationTasks.set(tasks); } catch { this.applicationTasks.set([]); } }
  initials(company: string) { return company.split(/\s+/).slice(0, 2).map(value => value[0]).join('').toUpperCase(); }
  summary(job: Job) { const text = (job.description || '').replace(/\s+/g, ' ').trim(); return text.length > 180 ? `${text.slice(0, 177).trim()}...` : text || `${job.category} opportunity with ${job.company} in ${job.location || 'a remote location'}.`; }
  statusText() { const refresh = this.dashboard()?.refresh; return refresh?.status === 'success' ? `Updated ${this.dateText(refresh.finished_at)} - ${refresh.fetched_count ?? 0} checked, ${refresh.new_count ?? 0} new` : 'Preparing the first search...'; }
  dateText(value?: string) { return value ? new Intl.DateTimeFormat('en-AU', { dateStyle: 'medium' }).format(new Date(value)) : 'Never'; }
  providerLabel(name: string) { return this.dashboard()?.provider.sources.find(source => source.name === name)?.label ?? name; }
  matchPercent(job: Job) { return Math.max(0, Math.min(100, job.latestAnalysis?.matchScore ?? job.score)); }
  fieldSelected(id: string) { return this.settings.selectedFields.includes(id); }
  toggleField(id: string, on: boolean) { this.settings.selectedFields = on ? [...this.settings.selectedFields, id] : this.settings.selectedFields.filter(value => value !== id); }
  async chooseMasterFile(event: Event) { const file = (event.target as HTMLInputElement).files?.[0]; if (!file) return; this.masterName = file.name.replace(/\.[^.]+$/, ''); const buffer = await file.arrayBuffer(); let binary = ''; new Uint8Array(buffer).forEach(value => binary += String.fromCharCode(value)); this.masterUpload = { filename: file.name, mimeType: file.type || 'application/octet-stream', dataBase64: btoa(binary) }; }
  async saveMasterResume() { this.masterSaving.set(true); this.error.set(''); try { const payload = this.masterMode() === 'upload' ? this.masterUpload : { filename: `${this.masterName.trim() || 'Master-resume'}.txt`, mimeType: 'text/plain', content: this.masterContent }; if (!payload) throw new Error('Choose a resume file first.'); await this.api.saveMasterResume(payload); this.masterResumeOpen.set(false); this.masterUpload = null; await this.load(); } catch (error) { this.error.set(this.message(error)); } finally { this.masterSaving.set(false); } }
  openJobImport() { this.newApplicationOpen.set(true); this.importStep.set('url'); this.importMessage.set(''); this.importDuplicate.set(null); }
  closeJobImport() { this.newApplicationOpen.set(false); this.importMessage.set(''); }
  async importFromUrl() {
    if (!this.importUrl.trim()) { this.importMessage.set('Enter a job advert URL first.'); return; }
    this.importingJob.set(true); this.importMessage.set(''); this.importDuplicate.set(null);
    try { const result = await this.api.previewJobUrl(this.importUrl.trim()); this.mergeImportDraft(result.draft); this.importDuplicate.set(result.duplicate); this.importStep.set(result.policy.status === 'user-assisted-import-required' ? 'assisted' : 'preview'); if (result.policy.status === 'user-assisted-import-required') this.importMessage.set(result.policy.reason); }
    catch (error) { this.importMessage.set(`${this.message(error)} You can paste the advert text or enter the details manually.`); this.importStep.set('assisted'); }
    finally { this.importingJob.set(false); }
  }
  async pasteFromClipboard() { this.importMessage.set(''); try { this.importText = await navigator.clipboard.readText(); if (!this.importText.trim()) throw new Error('The clipboard is empty.'); await this.parseImportText(); } catch (error) { this.importMessage.set(this.message(error)); } }
  async parseImportText() { if (!this.importText.trim()) { this.importMessage.set('Paste the complete job advert text first.'); return; } this.importingJob.set(true); this.importMessage.set(''); try { const result = await this.api.previewJobText(this.importText, this.importUrl); this.mergeImportDraft(result.draft); this.importDuplicate.set(result.duplicate); this.importStep.set('preview'); } catch (error) { this.importMessage.set(this.message(error)); } finally { this.importingJob.set(false); } }
  useManualImport() { this.importDraft.url ||= this.importUrl.trim(); this.importDraft.source ||= 'Manual'; this.importDraft.extractionMethod = 'manual'; this.importStep.set('preview'); this.importMessage.set('Enter the available job details, then confirm when ready.'); }
  async confirmJobImport() { this.creatingApplication.set(true); this.importMessage.set(''); try { const created = await this.api.confirmJobImport(this.importDraft); this.resetJobImport(); this.newApplicationOpen.set(false); this.applicationView.set('current'); this.applicationQuery.set(''); await this.load(); this.view.set('applications'); await this.selectJob(this.applications().find(job => job.id === created.id) ?? null); } catch (error) { const value = error as { error?: { existingJob?: JobImportDuplicate } }; if (value.error?.existingJob) this.importDuplicate.set(value.error.existingJob); this.importMessage.set(this.message(error)); } finally { this.creatingApplication.set(false); } }
  async openDuplicate() {
    const duplicate = this.importDuplicate(); if (!duplicate) return; this.closeJobImport(); await this.load();
    let existing = this.dashboard()?.jobs.find(job => job.id === duplicate.id) ?? null;
    if (existing && existing.outcome === 'none' && !['saved', 'applied'].includes(existing.status)) { await this.api.updateStatus(existing.id, 'saved'); this.patchJob(existing.id, { status: 'saved' }); existing = { ...existing, status: 'saved' }; }
    this.applicationView.set(existing?.outcome === 'none' ? 'current' : 'history'); this.view.set('applications'); await this.selectJob(existing);
  }
  uncertain(field: keyof JobImportDraft) { return !String(this.importDraft[field] || '').trim() || this.importDraft.confidence[field] === 'low'; }
  private mergeImportDraft(incoming: JobImportDraft) { const previous = this.importDraft; this.importDraft = { ...previous, ...Object.fromEntries(Object.entries(incoming).map(([key, value]) => [key, typeof value === 'string' && !value ? previous[key as keyof JobImportDraft] : value])), url: incoming.url || this.importUrl || previous.url } as JobImportDraft; }
  private emptyImportDraft(): JobImportDraft { return { title: '', company: '', location: '', salaryText: '', employmentType: '', closingDate: '', url: '', description: '', source: 'Manual', extractionMethod: 'manual', warnings: [], confidence: {} }; }
  private resetJobImport() { this.importUrl = ''; this.importText = ''; this.importDraft = this.emptyImportDraft(); this.importDuplicate.set(null); this.importMessage.set(''); this.importStep.set('url'); }
  beginAdvertUrlEdit(job: Job) { this.editingAdvertUrlJobId.set(job.id); this.advertUrlDraft = job.advertUrl || ''; this.advertUrlMessage.set(''); this.advertUrlNotice.set(''); }
  cancelAdvertUrlEdit() { this.editingAdvertUrlJobId.set(''); this.savingAdvertUrlJobId.set(''); this.advertUrlDraft = ''; this.advertUrlMessage.set(''); }
  async saveAdvertUrl(job: Job) {
    const url = this.advertUrlDraft.trim();
    if (!url) { this.advertUrlMessage.set('Paste the direct external job advert URL.'); return; }
    this.savingAdvertUrlJobId.set(job.id); this.advertUrlMessage.set('');
    try {
      const updated = await this.api.updateAdvertUrl(job.id, url);
      const patch = (item: Job): Job => item.id === job.id ? { ...item, url: updated.url, advertUrl: updated.advertUrl, advertFallbackUrl: updated.advertFallbackUrl, advertLinkType: updated.advertLinkType, listingSearchUrl: updated.listingSearchUrl } : item;
      this.selectedJob.update(item => item ? patch(item) : item);
      this.dashboard.update(value => value ? { ...value, jobs: value.jobs.map(patch) } : value);
      this.feedJobs.update(jobs => jobs.map(patch));
      this.editingAdvertUrlJobId.set(''); this.advertUrlDraft = ''; this.advertUrlNotice.set('Job advert URL saved.');
    } catch (error) { this.advertUrlMessage.set(this.message(error)); }
    finally { this.savingAdvertUrlJobId.set(''); }
  }
  async analyse(job: Job) { this.analysingJobId.set(job.id); this.error.set(''); try { const analysis = await this.api.analyseJob(job.id); job.latestAnalysis = analysis; await this.loadAnalysisHistory(job.id); this.dashboard.update(value => value ? { ...value, jobs: value.jobs.map(item => item.id === job.id ? { ...item, latestAnalysis: analysis } : item) } : value); } catch (error) { this.error.set(this.message(error)); } finally { this.analysingJobId.set(''); } }
  async tailor(job: Job) { this.tailoringJobId.set(job.id); this.error.set(''); try { await this.api.createApplicationPackage(job.id); await this.load(); } catch (error) { this.error.set(this.message(error)); } finally { this.tailoringJobId.set(''); } }
  async saveApplicationProfile() { this.saveMessage.set('Saving application details...'); try { this.applicationProfile = await this.api.saveApplicationProfile(this.applicationProfile); this.saveMessage.set('Application details saved'); } catch (error) { this.saveMessage.set(this.message(error)); } }
  async startBrowserApplication(job: Job) { if (!job.advertUrl) return; this.browserTaskBusy.set(true); this.error.set(''); try { const task = await this.api.startBrowserApplication(job.id, job.advertUrl); this.applicationTasks.update(tasks => [task, ...tasks]); await this.pollApplicationTask(task.id); } catch (error) { this.error.set(this.message(error)); } finally { this.browserTaskBusy.set(false); } }
  async pollApplicationTask(taskId: string) { for (let attempt = 0; attempt < 120; attempt++) { await new Promise(resolve => setTimeout(resolve, 1000)); const task = await this.api.applicationTask(taskId); this.applicationTasks.update(tasks => tasks.map(item => item.id === task.id ? task : item)); if (!['QUEUED', 'READY', 'RUNNING', 'PREPARING'].includes(task.status)) return; } }
  async resumeApplicationTask(task: ApplicationTask) { this.browserTaskBusy.set(true); this.error.set(''); try { await this.api.resumeApplicationTask(task.id); await this.pollApplicationTask(task.id); } catch (error) { this.error.set(this.message(error)); } finally { this.browserTaskBusy.set(false); } }
  async answerAndResume(task: ApplicationTask) { if (!this.taskAnswerText.trim()) return; this.browserTaskBusy.set(true); this.error.set(''); try { await this.api.answerApplicationTask(task.id, this.taskAnswerText); this.taskAnswerText = ''; await this.api.resumeApplicationTask(task.id); await this.pollApplicationTask(task.id); } catch (error) { this.error.set(this.message(error)); } finally { this.browserTaskBusy.set(false); } }
  async cancelApplicationTask(task: ApplicationTask) { try { const updated = await this.api.cancelApplicationTask(task.id); this.applicationTasks.update(tasks => tasks.map(item => item.id === updated.id ? updated : item)); } catch (error) { this.error.set(this.message(error)); } }
  latestTask() { return this.applicationTasks()[0] ?? null; }
  taskStatusText(status: string) { return status.toLowerCase().replaceAll('_', ' ').replace(/^./, value => value.toUpperCase()); }
  documentLabel(kind: string) { return kind === 'resume' ? 'Tailored resume' : 'Cover letter'; }
  documentType(kind: string) { return kind === 'resume' ? 'PDF' : 'DOC'; }
  recommendationText(value: string) { return value === 'StrongApply' ? 'Strong apply' : value; }
  outcomeText(value: ApplicationOutcome) { return value === 'none' ? 'No outcome yet' : value === 'successful' ? 'Successful' : 'Unsuccessful'; }
  statusSelection(job: Job, status: JobStatus) { return `${job.id}|${status}`; }
  statusFromSelection(value: string) { return value.slice(value.lastIndexOf('|') + 1) as JobStatus; }
  outcomeSelection(job: Job, outcome: ApplicationOutcome) { return `${job.id}|${outcome}`; }
  outcomeFromSelection(value: string) { return value.slice(value.lastIndexOf('|') + 1) as ApplicationOutcome; }
  private patchJob(jobId: string, changes: Partial<Job>) {
    const patch = (job: Job): Job => job.id === jobId ? { ...job, ...changes } : job;
    this.selectedJob.update(job => job ? patch(job) : job);
    this.dashboard.update(value => value ? { ...value, jobs: value.jobs.map(patch) } : value);
    this.feedJobs.update(jobs => jobs.map(patch));
  }
  private message(error: unknown) { const value = error as { error?: { error?: string }; message?: string }; return value?.error?.error || value?.message || 'Unexpected error'; }
}
