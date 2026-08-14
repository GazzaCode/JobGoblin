import { inject, Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { ApplicationOutcome, ApplicationTask, CandidateApplicationProfile, Dashboard, Job, JobAnalysis, JobAnalysisHistory, JobImportDraft, JobImportPreview, JobPage, JobStatus, ManualJobInput, Preferences } from '../models';

@Injectable({ providedIn: 'root' })
export class JobApiService {
  private readonly http = inject(HttpClient);

  dashboard() { return firstValueFrom(this.http.get<Dashboard>('/api/dashboard')); }
  refresh() { return firstValueFrom(this.http.post('/api/refresh', {})); }
  jobs(offset = 0, limit = 12, filters: { shortlistOnly?: boolean; scope?: string; category?: string } = {}) {
    let params = new HttpParams().set('offset', offset).set('limit', limit);
    if (filters.shortlistOnly) params = params.set('shortlist', 'true');
    if (filters.scope && filters.scope !== 'all') params = params.set('scope', filters.scope);
    if (filters.category && filters.category !== 'all') params = params.set('category', filters.category);
    return firstValueFrom(this.http.get<JobPage>('/api/jobs', { params }));
  }
  updateStatus(jobId: string, status: JobStatus) { return firstValueFrom(this.http.patch(`/api/jobs/${encodeURIComponent(jobId)}/status`, { status })); }
  updateOutcome(jobId: string, outcome: ApplicationOutcome) { return firstValueFrom(this.http.patch(`/api/jobs/${encodeURIComponent(jobId)}/outcome`, { outcome })); }
  deleteJob(jobId: string) { return firstValueFrom(this.http.delete(`/api/jobs/${encodeURIComponent(jobId)}`)); }
  saveSettings(settings: Preferences) { return firstValueFrom(this.http.put<Preferences>('/api/settings', settings)); }
  saveMasterResume(payload: object) { return firstValueFrom(this.http.put('/api/master-resume', payload)); }
  createJob(payload: ManualJobInput) { return firstValueFrom(this.http.post<Job>('/api/jobs', payload)); }
  previewJobUrl(url: string) { return firstValueFrom(this.http.post<JobImportPreview>('/api/job-imports/preview-url', { url })); }
  previewJobText(text: string, url: string) { return firstValueFrom(this.http.post<JobImportPreview>('/api/job-imports/preview-text', { text, url })); }
  confirmJobImport(draft: JobImportDraft) { return firstValueFrom(this.http.post<Job>('/api/job-imports/confirm', draft)); }
  updateAdvertUrl(jobId: string, url: string) { return firstValueFrom(this.http.patch<Job>(`/api/jobs/${encodeURIComponent(jobId)}/advert-url`, { url })); }
  analyseJob(jobId: string) { return firstValueFrom(this.http.post<JobAnalysis>(`/api/jobs/${encodeURIComponent(jobId)}/analyse`, {})); }
  analysisHistory(jobId: string) { return firstValueFrom(this.http.get<JobAnalysisHistory>(`/api/jobs/${encodeURIComponent(jobId)}/analysis`)); }
  createApplicationPackage(jobId: string) { return firstValueFrom(this.http.post(`/api/jobs/${encodeURIComponent(jobId)}/application-package`, {})); }
  applicationProfile() { return firstValueFrom(this.http.get<CandidateApplicationProfile>('/api/application-profile')); }
  saveApplicationProfile(profile: CandidateApplicationProfile) { return firstValueFrom(this.http.put<CandidateApplicationProfile>('/api/application-profile', profile)); }
  startBrowserApplication(jobId: string, applicationUrl?: string) { return firstValueFrom(this.http.post<ApplicationTask>(`/api/jobs/${encodeURIComponent(jobId)}/application-task`, { applicationUrl })); }
  applicationTasks(jobId: string) { return firstValueFrom(this.http.get<ApplicationTask[]>(`/api/jobs/${encodeURIComponent(jobId)}/application-tasks`)); }
  applicationTask(taskId: string) { return firstValueFrom(this.http.get<ApplicationTask>(`/api/application-tasks/${encodeURIComponent(taskId)}`)); }
  answerApplicationTask(taskId: string, answer: string) { return firstValueFrom(this.http.post(`/api/application-tasks/${encodeURIComponent(taskId)}/answer`, { answer })); }
  resumeApplicationTask(taskId: string) { return firstValueFrom(this.http.post<ApplicationTask>(`/api/application-tasks/${encodeURIComponent(taskId)}/resume`, {})); }
  cancelApplicationTask(taskId: string) { return firstValueFrom(this.http.post<ApplicationTask>(`/api/application-tasks/${encodeURIComponent(taskId)}/cancel`, {})); }
}
