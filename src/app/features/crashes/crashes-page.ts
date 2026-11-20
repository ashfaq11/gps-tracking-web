import { Component, inject, signal } from '@angular/core';

import { ApiService } from '../../core/api.service';
import { formatShortTimestamp, relativeTime } from '../../core/format';
import { CrashGroup } from '../../core/models';
import { messageFor } from '../../core/tracking-store';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { Loading } from '../../shared/ui/loading';

/**
 * App crashes (admin): each kind of crash the Android app sent, newest first, with how often it
 * happened. Read from GET /crashes; kept 30 days. A new kind also pushes to admins.
 */
@Component({
  selector: 'app-crashes-page',
  imports: [Loading, TranslatePipe],
  template: `
    <div class="page">
      <div class="page-head">
        <div>
          <h1 class="tab-title">{{ 'crashes.title' | translate }}</h1>
          <p class="sub">{{ 'crashes.subtitle' | translate }}</p>
        </div>
        <button type="button" (click)="reload()">{{ 'geofence.refresh' | translate }}</button>
      </div>

      @if (error(); as message) {
        <p class="alert" role="alert">{{ message }}</p>
      }

      @if (loading() && !groups().length) {
        <p><app-loading /></p>
      } @else if (!groups().length && !error()) {
        <p class="faint">{{ 'crashes.none' | translate }}</p>
      } @else {
        <section class="card">
          <ul class="list">
            @for (g of groups(); track g.fingerprint) {
              <li>
                <button type="button" class="row" (click)="toggle(g.fingerprint)">
                  <span class="err">{{ firstLine(g.error) }}</span>
                  <span class="meta faint">
                    {{ g.count }}× · {{ ago(g.last_at) }} · v{{ g.app_version }} · {{ g.device_model }}
                    @if (g.screen) { · {{ g.screen }} }
                  </span>
                </button>
                @if (open() === g.fingerprint) {
                  <div class="detail">
                    <p class="faint">
                      {{ 'crashes.first' | translate }} {{ time(g.first_at) }} ·
                      {{ 'crashes.last' | translate }} {{ time(g.last_at) }} · Android {{ g.android_version }}
                    </p>
                    <pre>{{ g.trace ?? g.error }}</pre>
                  </div>
                }
              </li>
            }
          </ul>
        </section>
      }
    </div>
  `,
  styles: `
    .list { list-style: none; margin: 0; padding: 0; }
    .list li { border-bottom: 1px solid var(--border, #e5e7eb); }
    .row { display: grid; gap: 2px; width: 100%; text-align: left; background: none; border: 0; padding: 12px 16px; cursor: pointer; }
    .err { font-weight: 600; word-break: break-word; }
    .meta { font-size: 12px; }
    .detail { padding: 0 16px 14px; }
    pre { margin: 0; max-height: 320px; overflow: auto; font-size: 11px; white-space: pre-wrap; word-break: break-word; }
  `,
})
export class CrashesPage {
  private readonly api = inject(ApiService);

  protected readonly groups = signal<CrashGroup[]>([]);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly open = signal<string | null>(null);
  protected readonly time = formatShortTimestamp;
  protected readonly ago = (iso: string) => relativeTime(iso);

  constructor() {
    this.reload();
  }

  protected firstLine(error: string): string {
    return error.split('\n')[0];
  }

  protected toggle(fingerprint: string): void {
    this.open.update((current) => (current === fingerprint ? null : fingerprint));
  }

  protected reload(): void {
    this.loading.set(true);
    this.error.set(null);
    this.api.crashes().subscribe({
      next: (groups) => {
        this.groups.set(groups);
        this.loading.set(false);
      },
      error: (err) => {
        this.error.set(messageFor(err));
        this.loading.set(false);
      },
    });
  }
}
