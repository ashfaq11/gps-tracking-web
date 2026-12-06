import { MatFabButton } from '@angular/material/button';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { FormsModule } from '@angular/forms';

import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { DeviceNames } from '../../core/device-names.service';
import { formatTimestamp } from '../../core/format';
import { Language } from '../../core/language.service';
import { SupportMessage, SupportStatus, SupportTicket, SupportTicketDetail } from '../../core/models';
import { SupportUnread } from '../../core/support-unread.service';
import { TrackingStore, messageFor } from '../../core/tracking-store';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { RelativeTimePipe } from '../../shared/pipes/relative-time.pipe';
import { Pagination } from '../../shared/ui/pagination';

/** The version a ticket is stamped with, so the operator knows what the customer runs. */
const APP_VERSION = 'web';

/**
 * Support tickets: write to the operator from inside the app and read the answers in a thread. A customer sees
 * their own tickets; an admin sees everybody's, with the customer's name and an Open/Closed filter. A read-only
 * account can write too. `?ticket={id}` opens that thread (a notification links there).
 */
@Component({
  selector: 'app-support-page',
  imports: [FormsModule, TranslatePipe, RelativeTimePipe, MatFabButton, Pagination],
  template: `
    <div class="page">
      <div class="page-head">
        <div>
          <h1 class="tab-title">{{ 'support.title' | translate }}</h1>
          <p class="sub">{{ (isAdmin() ? 'support.hint.admin' : 'support.hint') | translate }}</p>
        </div>
        @if (!openId()) {
          <button type="button" class="inline-new" (click)="creating.set(!creating())">
            {{ (creating() ? 'common.cancel' : 'support.new') | translate }}
          </button>
        }
      </div>

      <!-- Phones: starting a ticket floats; wider screens use the button in the header. -->
      @if (!openId() && !creating()) {
        <button type="button" mat-fab extended class="new-fab" (click)="creating.set(true)">
          <span aria-hidden="true">＋</span>
          {{ 'support.new' | translate }}
        </button>
      }

      @if (error(); as message) {
        <p class="alert" role="alert">{{ message }}</p>
      }

      @if (openId() && thread(); as t) {
        <section class="card thread">
          <div class="thread-head">
            <button type="button" class="link" (click)="back()">&larr; {{ 'support.back' | translate }}</button>
            <h2>{{ t.subject }}</h2>
            <p class="meta">
              @if (isAdmin()) {
                <strong>{{ t.user_name }}</strong> ·
              }
              {{ 'support.status.' + t.status | translate }}
              @if (t.device_id) {
                · {{ names.labelFor(t.device_id) }}
              }
              @if (t.app_version) {
                · {{ t.app_version }}
              }
            </p>
            <button type="button" (click)="toggleStatus(t)">
              {{ (t.status === 'open' ? 'support.close' : 'support.reopen') | translate }}
            </button>
          </div>
          <ul class="bubbles">
            @for (m of t.messages; track m.id) {
              <li class="bubble" [class.mine]="isMine(m)" [class.staff]="m.author_role === 'admin'">
                <span class="who">{{ m.author_role === 'admin' ? ('support.staff' | translate) : m.author_name }}</span>
                <span class="body">{{ m.body }}</span>
                <span class="when">{{ stamp(m.created_at) }}</span>
              </li>
            }
          </ul>
          <form class="reply" (ngSubmit)="sendReply()">
            <textarea
              name="reply"
              rows="3"
              maxlength="4000"
              [(ngModel)]="replyText"
              [placeholder]="'support.reply.placeholder' | translate"
              (keydown.control.enter)="sendReply()"
              (keydown.meta.enter)="sendReply()"
            ></textarea>
            <button type="submit" [disabled]="busy() || !replyText.trim()">{{ 'support.send' | translate }}</button>
          </form>
        </section>
      } @else {
        @if (creating()) {
          <section class="card form">
            <h2>{{ 'support.new' | translate }}</h2>
            <form (ngSubmit)="create()">
              <label>
                {{ 'support.subject' | translate }}
                <input name="subject" maxlength="120" [(ngModel)]="subject" required />
              </label>
              <label>
                {{ 'support.message' | translate }}
                <textarea name="message" rows="5" maxlength="4000" [(ngModel)]="message" required></textarea>
              </label>
              <label>
                {{ 'support.vehicle' | translate }}
                <select name="device" [(ngModel)]="deviceId">
                  <option value="">{{ 'support.vehicle.none' | translate }}</option>
                  @for (d of store.devices(); track d.device_id) {
                    <option [value]="d.device_id">{{ names.labelFor(d.device_id) }}</option>
                  }
                </select>
              </label>
              <button type="submit" [disabled]="busy() || !subject.trim() || !message.trim()">
                {{ 'support.send' | translate }}
              </button>
            </form>
          </section>
        }

        <section class="card">
          <div class="filter">
            <button type="button" [class.on]="filter() === null" (click)="setFilter(null)">{{ 'support.all' | translate }}</button>
            <button type="button" [class.on]="filter() === 'open'" (click)="setFilter('open')">{{ 'support.status.open' | translate }}</button>
            <button type="button" [class.on]="filter() === 'closed'" (click)="setFilter('closed')">{{ 'support.status.closed' | translate }}</button>
            <button type="button" class="link" (click)="load()">{{ 'geofence.refresh' | translate }}</button>
          </div>
          @if (!available()) {
            <p class="empty">{{ 'support.unavailable' | translate }}</p>
          } @else if (tickets() === null) {
            <p class="empty">{{ 'devices.loading' | translate }}</p>
          } @else if (!tickets()!.length) {
            <p class="empty">{{ 'support.empty' | translate }}</p>
          } @else {
            <ul class="rows">
              @for (t of pageTickets(); track t.id) {
                <li>
                  <button type="button" class="row" (click)="open(t.id)">
                    <span class="dot" [class.on]="t.unread" [attr.aria-label]="t.unread ? ('support.unread' | translate) : null"></span>
                    <span class="main">
                      <strong>{{ t.subject }}</strong>
                      <span class="preview">{{ isAdmin() ? t.user_name + ' · ' : '' }}{{ t.last_message }}</span>
                    </span>
                    <span class="side">
                      <span class="chip" [class.closed]="t.status === 'closed'">{{ 'support.status.' + t.status | translate }}</span>
                      <span class="when">{{ t.last_message_at | relativeTime }}</span>
                    </span>
                  </button>
                </li>
              }
            </ul>
            <app-pagination
              [page]="page()"
              [total]="tickets()!.length"
              [pageSize]="pageSize()"
              (pageChange)="goToPage($event)"
              (pageSizeChange)="setPageSize($event)"
            />
          }
        </section>
      }
    </div>
  `,
  styles: `
    .new-fab { display: none; }
    @media (max-width: 720px) {
      .inline-new { display: none; }
      .new-fab {
        display: inline-flex;
        position: fixed;
        right: 16px;
        bottom: calc(16px + var(--bottom-nav-h, env(safe-area-inset-bottom, 0px)));
        z-index: 20;
        min-height: 56px;
      }
    }
    .form form { display: grid; gap: 12px; padding: 0 16px 16px; }
    .form h2, .thread h2 { margin: 0; padding: 12px 16px 0; font-size: 1.05rem; }
    .form label { display: grid; gap: 4px; font-weight: 600; }
    .filter { display: flex; flex-wrap: wrap; gap: 6px; padding: 10px 16px; border-bottom: 1px solid var(--border); }
    .filter .on { font-weight: 700; outline: 2px solid var(--accent, #0369a1); }
    .rows { list-style: none; margin: 0; padding: 0; }
    .rows li + li { border-top: 1px solid var(--border); }
    .row { display: flex; align-items: center; gap: 10px; width: 100%; padding: 12px 16px; text-align: left; background: none; border: 0; cursor: pointer; color: inherit; }
    .row:hover { background: var(--surface-2, rgba(127, 127, 127, 0.08)); }
    .dot { width: 9px; height: 9px; border-radius: 50%; flex: none; background: transparent; }
    .dot.on { background: var(--accent, #0369a1); }
    .main { flex: 1; min-width: 0; display: grid; gap: 2px; }
    .main strong, .preview { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .preview, .when, .meta { color: var(--text-muted); font-size: 0.85rem; }
    .side { display: grid; gap: 4px; justify-items: end; flex: none; }
    .chip { font-size: 0.75rem; font-weight: 700; padding: 1px 8px; border-radius: 999px; background: color-mix(in srgb, var(--live) 14%, transparent); color: var(--live); }
    .chip.closed { background: rgba(127, 127, 127, 0.18); color: var(--text-muted); }
    .empty { padding: 24px 16px; text-align: center; color: var(--text-muted); }
    .thread-head { display: grid; gap: 4px; padding: 10px 16px; border-bottom: 1px solid var(--border); justify-items: start; }
    .thread-head h2 { padding: 0; }
    .link { background: none; border: 0; color: var(--accent, #0369a1); cursor: pointer; padding: 0; }
    .bubbles { list-style: none; margin: 0; padding: 12px 16px; display: grid; gap: 10px; }
    .bubble { display: grid; gap: 2px; max-width: min(560px, 90%); padding: 8px 12px; border-radius: 12px; background: var(--surface-2, rgba(127, 127, 127, 0.12)); justify-self: start; }
    .bubble.mine { justify-self: end; background: var(--accent-soft); }
    .bubble.staff .who { color: var(--accent); }
    .who { font-size: 0.75rem; font-weight: 700; }
    .body { white-space: pre-wrap; overflow-wrap: anywhere; }
    .reply { display: grid; gap: 8px; padding: 12px 16px 16px; border-top: 1px solid var(--border); }
    .reply textarea { width: 100%; resize: vertical; }
  `,
})
export class SupportPage {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly lang = inject(Language);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly unreadCount = inject(SupportUnread);
  protected readonly names = inject(DeviceNames);
  protected readonly store = inject(TrackingStore);

  protected readonly isAdmin = this.auth.isAdmin;
  protected readonly tickets = signal<SupportTicket[] | null>(null);
  protected readonly page = signal(1);
  protected readonly pageSize = signal(20);
  protected readonly pageTickets = computed(() => {
    const rows = this.tickets() ?? [];
    const pages = Math.max(1, Math.ceil(rows.length / this.pageSize()));
    const page = Math.min(this.page(), pages);
    const start = (page - 1) * this.pageSize();
    return rows.slice(start, start + this.pageSize());
  });
  protected readonly available = signal(true);
  protected readonly filter = signal<SupportStatus | null>(null);
  protected readonly creating = signal(false);
  protected readonly openId = signal<number | null>(null);
  protected readonly thread = signal<SupportTicketDetail | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly hasTickets = computed(() => (this.tickets()?.length ?? 0) > 0);

  protected subject = '';
  protected message = '';
  protected deviceId = '';
  protected replyText = '';

  constructor() {
    this.load();
    effect(() => {
      const id = Number(this.route.snapshot.queryParamMap.get('ticket'));
      if (id > 0) {
        this.open(id);
      }
    });
  }

  protected load(): void {
    this.page.set(1);
    this.error.set(null);
    this.api.supportTickets(this.filter() ?? undefined).subscribe({
      next: (rows) => this.tickets.set(rows),
      error: (e: { status?: number }) => {
        if (e?.status === 404) {
          this.available.set(false);
          this.tickets.set([]);
        } else {
          this.error.set(messageFor(e));
        }
      },
    });
  }

  protected setFilter(status: SupportStatus | null): void {
    this.filter.set(status);
    this.page.set(1);
    this.load();
  }

  protected goToPage(page: number): void {
    const rows = this.tickets() ?? [];
    const pages = Math.max(1, Math.ceil(rows.length / this.pageSize()));
    this.page.set(Math.min(Math.max(1, page), pages));
  }

  protected setPageSize(size: number): void {
    this.pageSize.set(size);
    this.page.set(1);
  }

  protected stamp(iso: string): string {
    return formatTimestamp(iso);
  }

  protected isMine(m: SupportMessage): boolean {
    return m.author_role === (this.isAdmin() ? 'admin' : 'customer');
  }

  protected open(id: number): void {
    this.openId.set(id);
    this.error.set(null);
    this.api.supportTicket(id).subscribe({
      next: (t) => {
        this.thread.set(t);
        this.unreadCount.refresh(); // reading clears the mark
      },
      error: (e: unknown) => {
        this.openId.set(null);
        this.error.set(messageFor(e));
      },
    });
  }

  protected back(): void {
    this.openId.set(null);
    this.thread.set(null);
    void this.router.navigate(['/support']);
    this.load();
  }

  protected create(): void {
    if (this.busy() || !this.subject.trim() || !this.message.trim()) {
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    this.api
      .openSupportTicket({
        subject: this.subject.trim(),
        message: this.message.trim(),
        device_id: this.deviceId || null,
        app_version: APP_VERSION,
      })
      .subscribe({
        next: (t) => {
          this.busy.set(false);
          this.subject = this.message = this.deviceId = '';
          this.creating.set(false);
          this.thread.set(t);
          this.openId.set(t.id);
        },
        error: (e: unknown) => {
          this.busy.set(false);
          this.error.set(messageFor(e));
        },
      });
  }

  protected sendReply(): void {
    const id = this.openId();
    const body = this.replyText.trim();
    if (id === null || !body || this.busy()) {
      return;
    }
    this.busy.set(true);
    this.api.replySupport(id, body).subscribe({
      next: () => {
        this.busy.set(false);
        this.replyText = '';
        this.open(id);
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.error.set(messageFor(e));
      },
    });
  }

  protected toggleStatus(t: SupportTicketDetail): void {
    this.api.setSupportStatus(t.id, t.status === 'open' ? 'closed' : 'open').subscribe({
      next: (updated) => this.thread.set(updated),
      error: (e: unknown) => this.error.set(messageFor(e)),
    });
  }
}
