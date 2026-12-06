import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { ApiService } from '../../core/api.service';
import { Language } from '../../core/language.service';
import { formatShortTimestamp } from '../../core/format';
import { Announcement, AnnouncementLevel, User } from '../../core/models';
import { messageFor } from '../../core/tracking-store';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { Loading } from '../../shared/ui/loading';
import { Pagination } from '../../shared/ui/pagination';

const LEVELS: AnnouncementLevel[] = ['info', 'warning', 'critical'];
/** "Show for" choices, in days. The server allows up to 60. */
const DURATIONS = [1, 3, 7, 30];
const DAY_MS = 86_400_000;

/**
 * Announcements (admin): write a notice that every signed-in account sees as
 * a banner until it ends -- "maintenance tonight 2-3 am" -- and end one early.
 * Written to POST /announcements, listed from GET /announcements/all. A
 * critical notice cannot be dismissed by the people who see it.
 */
@Component({
  selector: 'app-announcements',
  imports: [FormsModule, Loading, Pagination, TranslatePipe],
  template: `
    <div class="page">
      <div class="page-head">
        <div>
          <h1 class="tab-title">{{ 'announce.title' | translate }}</h1>
          <p class="sub">{{ 'announce.subtitle' | translate }}</p>
        </div>
        <button type="button" (click)="load()">{{ 'geofence.refresh' | translate }}</button>
      </div>

      <section class="card form">
        <div class="card-head"><h2>{{ 'announce.new' | translate }}</h2></div>
        <form (ngSubmit)="publish()">
          <label>
            <span>{{ 'announce.field.title' | translate }}</span>
            <input name="title" maxlength="80" autocomplete="off" [ngModel]="title()" (ngModelChange)="title.set($event)" />
          </label>
          <label>
            <span>{{ 'announce.field.body' | translate }}</span>
            <textarea name="body" rows="3" maxlength="500" [ngModel]="body()" (ngModelChange)="body.set($event)"></textarea>
          </label>
          <div class="row">
            <span class="lbl">{{ 'announce.field.level' | translate }}</span>
            @for (l of levels; track l) {
              <button type="button" class="chip" [class.on]="level() === l" (click)="level.set(l)">
                {{ 'announce.level.' + l | translate }}
              </button>
            }
          </div>
          <div class="row">
            <span class="lbl">{{ 'announce.field.duration' | translate }}</span>
            @for (d of durations; track d) {
              <button type="button" class="chip" [class.on]="days() === d" (click)="days.set(d)">
                {{ 'announce.days' | translate: { count: d } }}
              </button>
            }
          </div>
          <div class="row">
            <span class="lbl">{{ 'announce.field.audience' | translate }}</span>
            <button type="button" class="chip" [class.on]="!chosen()" (click)="chosen.set(false)">
              {{ 'announce.audience.everyone' | translate }}
            </button>
            <button type="button" class="chip" [class.on]="chosen()" (click)="chooseAccounts()">
              {{ 'announce.audience.chosen' | translate }}
            </button>
          </div>
          @if (chosen()) {
            <div class="picker">
              <input
                type="search"
                name="find"
                autocomplete="off"
                [placeholder]="'announce.audience.search' | translate"
                [ngModel]="query()"
                (ngModelChange)="query.set($event)"
              />
              <p class="faint count">{{ 'announce.audience.count' | translate: { count: selected().size } }}</p>
              @if (accountsError(); as message) {
                <p class="alert" role="alert">{{ message }}</p>
              } @else if (!accounts().length) {
                <p><app-loading /></p>
              } @else {
                <ul class="accounts">
                  @for (u of shownAccounts(); track u.id) {
                    <li>
                      <label class="check">
                        <input type="checkbox" [name]="'u' + u.id" [ngModel]="selected().has(u.id)" (ngModelChange)="toggle(u.id, $event)" />
                        <span>{{ u.username }}<span class="faint"> · {{ u.role }}</span></span>
                      </label>
                    </li>
                  }
                </ul>
              }
              @if (!selected().size) {
                <p class="faint hint">{{ 'announce.audience.hint' | translate }}</p>
              }
            </div>
          }
          <label class="check">
            <input type="checkbox" name="push" [ngModel]="push()" (ngModelChange)="push.set($event)" />
            <span>{{ 'announce.field.push' | translate }}</span>
          </label>
          @if (formError(); as message) {
            <p class="alert" role="alert">{{ message }}</p>
          }
          <div class="actions">
            <button type="submit" [disabled]="publishing() || !title().trim() || (chosen() && !selected().size)">
              {{ 'announce.publish' | translate }}
            </button>
          </div>
        </form>
      </section>

      @if (error(); as message) {
        <p class="alert" role="alert">{{ message }}</p>
      }

      @if (loading() && !items().length) {
        <p><app-loading /></p>
      } @else if (!items().length && !error()) {
        <p class="faint">{{ 'announce.none' | translate }}</p>
      } @else {
        <section class="card">
          <ul class="list">
            @for (a of pageItems(); track a.id) {
              <li [class.ended]="!isLive(a)">
                <div class="head">
                  <span class="badge" [class]="a.level">{{ 'announce.level.' + a.level | translate }}</span>
                  <strong>{{ a.title }}</strong>
                  <span class="status">{{ (isLive(a) ? 'announce.live' : 'announce.ended') | translate }}</span>
                </div>
                @if (a.body) {
                  <p class="body">{{ a.body }}</p>
                }
                <div class="meta faint">
                  {{ 'announce.by' | translate: { name: a.author } }} · {{ time(a.starts_at) }} &rarr; {{ time(a.ends_at) }}
                </div>
                <div class="meta faint">{{ audienceText(a) }}</div>
                @if (isLive(a)) {
                  <div class="actions">
                    <button
                      type="button"
                      [class.confirm]="confirming() === a.id"
                      [disabled]="busy() === a.id"
                      (click)="end(a)"
                    >
                      {{ (confirming() === a.id ? 'announce.endConfirm' : 'announce.end') | translate }}
                    </button>
                  </div>
                }
              </li>
            }
          </ul>
          <app-pagination
            [page]="page()"
            [total]="items().length"
            [pageSize]="pageSize()"
            (pageChange)="goToPage($event)"
            (pageSizeChange)="setPageSize($event)"
          />
        </section>
      }
    </div>
  `,
  styles: `
    .form { margin-bottom: 16px; }
    form { display: grid; gap: 12px; padding: 4px 16px 16px; }
    label { display: grid; gap: 4px; }
    label.check { display: flex; align-items: center; gap: 8px; }
    textarea { font: inherit; padding: 8px 10px; border: 1px solid var(--border-strong); border-radius: var(--radius-sm); background: var(--bg-input); color: var(--text); resize: vertical; }
    .row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
    .lbl { min-width: 90px; color: var(--text-muted); font-size: 0.8125rem; }
    .chip.on { background: var(--accent-strong); color: var(--on-accent); }
    .actions { display: flex; justify-content: flex-end; gap: 8px; }
    .picker { display: grid; gap: 6px; padding-left: 4px; }
    .picker .count, .picker .hint { margin: 0; font-size: 0.75rem; }
    .accounts { list-style: none; margin: 0; padding: 0; max-height: 220px; overflow-y: auto; border: 1px solid var(--border); border-radius: var(--radius-sm); }
    .accounts li { padding: 6px 10px; border-top: 1px solid var(--border); }
    .accounts li:first-child { border-top: 0; }
    .list { list-style: none; margin: 0; padding: 0; }
    .list li { padding: 12px 16px; border-top: 1px solid var(--border); display: grid; gap: 6px; }
    .list li:first-child { border-top: 0; }
    .list li.ended { opacity: 0.6; }
    .head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
    .status { margin-left: auto; font-size: 0.75rem; color: var(--text-muted); }
    .body { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
    .meta { font-size: 0.75rem; }
    .badge { font-size: 0.6875rem; font-weight: 600; padding: 2px 8px; border-radius: 999px; }
    .badge.info { background: color-mix(in srgb, var(--accent) 13%, var(--bg-raised)); color: var(--accent-strong); }
    .badge.warning { background: color-mix(in srgb, var(--idle) 15%, var(--bg-raised)); color: var(--idle); }
    .badge.critical { background: color-mix(in srgb, var(--danger) 13%, var(--bg-raised)); color: var(--danger); }
    button.confirm { background: var(--danger); color: var(--bg-raised); }
  `,
})
export class Announcements {
  private readonly api = inject(ApiService);
  private readonly lang = inject(Language);

  protected readonly levels = LEVELS;
  protected readonly durations = DURATIONS;
  protected readonly title = signal('');
  protected readonly body = signal('');
  protected readonly level = signal<AnnouncementLevel>('info');
  protected readonly days = signal(7);
  protected readonly push = signal(false);
  /** "Send to": everyone (false) or the accounts ticked below. */
  protected readonly chosen = signal(false);
  protected readonly accounts = signal<User[]>([]);
  protected readonly accountsError = signal<string | null>(null);
  protected readonly selected = signal<ReadonlySet<number>>(new Set());
  protected readonly query = signal('');
  protected readonly shownAccounts = computed(() => {
    const q = this.query().trim().toLowerCase();
    return this.accounts().filter((u) => !q || u.username.toLowerCase().includes(q) || (u.full_name ?? '').toLowerCase().includes(q));
  });

  protected readonly items = signal<Announcement[]>([]);
  protected readonly page = signal(1);
  protected readonly pageSize = signal(10);
  protected readonly pageItems = computed(() => {
    const start = (this.page() - 1) * this.pageSize();
    return this.items().slice(start, start + this.pageSize());
  });
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly formError = signal<string | null>(null);
  protected readonly publishing = signal(false);
  /** The row whose End now was pressed once and now asks to confirm. */
  protected readonly confirming = signal<number | null>(null);
  protected readonly busy = signal<number | null>(null);

  protected readonly time = formatShortTimestamp;

  constructor() {
    this.load();
  }

  protected isLive(a: Announcement): boolean {
    const now = Date.now();
    return Date.parse(a.starts_at) <= now && now < Date.parse(a.ends_at);
  }

  /** Switches to "Chosen accounts"; the account list is fetched the first time. */
  protected chooseAccounts(): void {
    this.chosen.set(true);
    if (this.accounts().length) return;
    this.accountsError.set(null);
    this.api.users().subscribe({
      next: (rows) => this.accounts.set(rows.filter((u) => u.is_active).sort((a, b) => a.username.localeCompare(b.username))),
      error: (e: unknown) => this.accountsError.set(messageFor(e)),
    });
  }

  protected toggle(id: number, on: boolean): void {
    const next = new Set(this.selected());
    if (on) next.add(id);
    else next.delete(id);
    this.selected.set(next);
  }

  /** "To: everyone", or "To: ravi, anita, kiran +2 more". */
  protected audienceText(a: Announcement): string {
    const names = a.audience ?? [];
    if (a.user_ids == null) return this.lang.t('announce.to.everyone');
    const shown = names.slice(0, 3).join(', ');
    const more = names.length - 3;
    return this.lang.t('announce.to.names', { names: shown || String(a.user_ids.length), more: more > 0 ? ` +${more}` : '' });
  }

  protected goToPage(page: number): void {
    const pages = Math.max(1, Math.ceil(this.items().length / this.pageSize()));
    this.page.set(Math.min(Math.max(1, page), pages));
  }

  protected setPageSize(size: number): void {
    this.pageSize.set(size);
    this.page.set(1);
  }

  protected load(): void {
    this.page.set(1);
    this.loading.set(true);
    this.error.set(null);
    this.api.allAnnouncements().subscribe({
      next: (rows) => {
        this.items.set(rows);
        this.loading.set(false);
      },
      error: (e: unknown) => {
        this.loading.set(false);
        this.error.set(messageFor(e));
      },
    });
  }

  protected publish(): void {
    const title = this.title().trim();
    if (!title || this.publishing()) return;
    this.publishing.set(true);
    this.formError.set(null);
    this.api
      .createAnnouncement({
        title,
        body: this.body().trim(),
        level: this.level(),
        ends_at: new Date(Date.now() + this.days() * DAY_MS).toISOString(),
        push: this.push(),
        ...(this.chosen() ? { user_ids: [...this.selected()] } : {}),
      })
      .subscribe({
        next: () => {
          this.publishing.set(false);
          this.title.set('');
          this.body.set('');
          this.level.set('info');
          this.push.set(false);
          this.chosen.set(false);
          this.selected.set(new Set());
          this.query.set('');
          this.load();
        },
        error: (e: unknown) => {
          this.publishing.set(false);
          this.formError.set(messageFor(e));
        },
      });
  }

  protected end(a: Announcement): void {
    if (this.confirming() !== a.id) {
      this.confirming.set(a.id);
      return;
    }
    this.confirming.set(null);
    this.busy.set(a.id);
    this.api.endAnnouncement(a.id).subscribe({
      next: () => {
        this.busy.set(null);
        this.load();
      },
      error: (e: unknown) => {
        this.busy.set(null);
        this.error.set(messageFor(e));
      },
    });
  }
}
