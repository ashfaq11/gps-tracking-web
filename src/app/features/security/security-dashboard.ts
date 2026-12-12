import { CommonModule } from '@angular/common';
import { Component, inject, OnInit } from '@angular/core';
import { forkJoin } from 'rxjs';

import { ApiService } from '../../core/api.service';
import { AuditEvent, FailedLogin, LoginAttempt } from '../../core/models';

@Component({
  selector: 'app-security-dashboard',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="page security-page">
      <div class="page-head">
        <div><h1 class="tab-title">Security overview</h1>
          <p class="sub">Authentication activity and tracker admission attempts.</p></div>
        <button type="button" (click)="refresh()" [disabled]="loading">Refresh</button>
      </div>
      <p class="error" *ngIf="error">{{ error }}</p>
      <section class="metrics">
        <article><span>Failed logins · 24h</span><strong>{{ failedCount }}</strong></article>
        <article><span>Unknown tracker IDs</span><strong>{{ trackerAttempts.length }}</strong></article>
        <article><span>Security events loaded</span><strong>{{ events.length }}</strong></article>
      </section>
      <section class="panel">
        <h2>Failed sign-in attempts</h2>
        <p class="muted" *ngIf="!failed.length">No failed sign-ins in the selected period.</p>
        <div class="table-wrap" *ngIf="failed.length"><table><thead><tr><th>Account</th><th>Source IP</th><th>Attempts</th><th>Last attempt</th></tr></thead>
          <tbody><tr *ngFor="let row of failed"><td>{{ row.username || 'Unknown account' }}</td><td>{{ row.ip || 'Unknown' }}</td><td>{{ row.attempts }}</td><td>{{ row.last_at | date:'medium' }}</td></tr></tbody></table></div>
      </section>
      <section class="panel">
        <h2>Unapproved tracker login attempts</h2>
        <p class="muted" *ngIf="!trackerAttempts.length">No pending unknown tracker attempts.</p>
        <div class="table-wrap" *ngIf="trackerAttempts.length"><table><thead><tr><th>Tracker IMEI</th><th>Attempts</th><th>Last source</th><th>Last seen</th></tr></thead>
          <tbody><tr *ngFor="let row of trackerAttempts"><td>{{ row.device_id }}</td><td>{{ row.attempts }}</td><td>{{ row.last_peer || 'Unknown' }}</td><td>{{ row.last_seen | date:'medium' }}</td></tr></tbody></table></div>
      </section>
      <section class="panel">
        <h2>Recent account and admin events</h2>
        <div class="table-wrap" *ngIf="events.length"><table><thead><tr><th>Time</th><th>Actor</th><th>Event</th><th>Source IP</th><th>Details</th></tr></thead>
          <tbody><tr *ngFor="let row of events"><td>{{ row.at | date:'medium' }}</td><td>{{ row.actor }}</td><td>{{ row.action }}</td><td>{{ row.ip || '—' }}</td><td>{{ row.detail || row.target || '—' }}</td></tr></tbody></table></div>
      </section>
    </div>
  `,
  styles: [`
    /* The title, subtitle and Refresh are the shared .page-head, so this page's header matches the others. */
    .security-page{display:grid;gap:1.25rem;color:var(--text)}.security-page>.page-head{margin-bottom:0}
    .muted{color:var(--muted)}
    .metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:.85rem}.metrics article,.panel{background:var(--surface);border:1px solid var(--border);border-radius:1rem;padding:1rem}
    .metrics span{display:block;color:var(--muted);font-size:.85rem}.metrics strong{display:block;font-size:1.8rem;margin-top:.35rem}.panel h2{font-size:1.05rem;margin:0 0 .9rem}
    .table-wrap{overflow:auto}table{width:100%;border-collapse:collapse;font-size:.88rem}th,td{text-align:left;padding:.7rem .65rem;border-bottom:1px solid var(--border);white-space:nowrap}th{color:var(--muted);font-weight:600}
    .error{color:var(--danger,#b42318)}
  `],
})
export class SecurityDashboard implements OnInit {
  private readonly api = inject(ApiService);
  loading = false;
  error = '';
  failed: FailedLogin[] = [];
  trackerAttempts: LoginAttempt[] = [];
  events: AuditEvent[] = [];
  get failedCount(): number { return this.failed.reduce((sum, row) => sum + row.attempts, 0); }
  ngOnInit(): void { this.refresh(); }
  refresh(): void {
    this.loading = true; this.error = '';
    forkJoin({
      failed: this.api.failedLogins(24),
      attempts: this.api.trackerAttempts(),
      audit: this.api.auditEvents({ page: 1, size: 100 }),
    }).subscribe({
      next: result => { this.failed = result.failed; this.trackerAttempts = result.attempts; this.events = result.audit.entries; this.loading = false; },
      error: () => { this.error = 'Security data could not be loaded. Check API connectivity and admin access.'; this.loading = false; },
    });
  }
}
