import { Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { ApiService } from '../../core/api.service';
import { Language } from '../../core/language.service';
import { AskTurn } from '../../core/models';
import { TranslatePipe } from '../pipes/translate.pipe';

/** Quick prompts rotate in small batches so the panel stays compact. */
const CHIPS = [
  'ai.prompt.today',
  'ai.prompt.yesterday',
  'ai.prompt.weekDistance',
  'ai.prompt.monthDriving',
  'ai.prompt.longest',
  'ai.prompt.longStops',
  'ai.prompt.compare',
  'ai.prompt.mostTravelled',
  'ai.prompt.notMoved',
  'ai.prompt.latest',
  'ai.prompt.monthlyReport',
  'ai.prompt.missingGps',
] as const;

/**
 * GPS AI on the live map: a button that opens a small chat panel. The server
 * answers with Gemini from the account's own trip data (POST /ai/ask); the
 * last few lines go back with each question so follow-ups make sense.
 */
@Component({
  selector: 'app-ask-ai',
  imports: [TranslatePipe],
  template: `
    @if (!open()) {
      <button
        type="button"
        class="fab ask-fab"
        (click)="show()"
        [title]="'ai.open' | translate"
        [attr.aria-label]="'ai.open' | translate"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 2l1.9 5.6L19.5 9.5l-5.6 1.9L12 17l-1.9-5.6L4.5 9.5l5.6-1.9Z" />
          <path d="M19 14l.9 2.6 2.6.9-2.6.9L19 21l-.9-2.6-2.6-.9 2.6-.9Z" />
        </svg>
      </button>
    } @else {
      <section class="ask-panel" role="dialog" [attr.aria-label]="'ai.title' | translate">
        <header>
          <strong>{{ 'ai.title' | translate }}</strong>
          <button type="button" class="close" (click)="open.set(false)" [attr.aria-label]="'ai.close' | translate">✕</button>
        </header>
        <div class="log" #log aria-live="polite">
          @if (!turns().length) {
            <p class="hint">{{ 'ai.hint' | translate }}</p>
          }
          @for (turn of turns(); track $index) {
            <p class="bubble" [class.mine]="turn.role === 'user'">{{ turn.text }}</p>
          }
          @if (busy()) {
            <p class="bubble thinking">{{ 'ai.thinking' | translate }}</p>
          }
          @if (error(); as message) {
            <p class="bubble error" role="alert">{{ message }}</p>
          }
        </div>
        <div class="chips">
          @for (chip of visibleChips; track chip) {
            <button type="button" class="chip" [disabled]="busy()" (click)="send(language.t(chip))">
              {{ chip | translate }}
            </button>
          }
          <button type="button" class="chip more" [disabled]="busy()" (click)="showMore()">
            {{ 'ai.more' | translate }}
          </button>
        </div>
        <form (submit)="$event.preventDefault(); send(draft())">
          <input
            #box
            type="text"
            maxlength="500"
            autocomplete="off"
            [value]="draft()"
            (input)="draft.set($any($event.target).value)"
            [placeholder]="'ai.placeholder' | translate"
            [attr.aria-label]="'ai.placeholder' | translate"
          />
          <button type="submit" class="primary" [disabled]="busy() || !draft().trim()">{{ 'ai.send' | translate }}</button>
        </form>
        <p class="footnote">{{ 'ai.footnote' | translate }}</p>
      </section>
    }
  `,
  styles: `
    :host { display: contents; }
    .ask-fab { position: absolute; z-index: 450; right: 10px; bottom: 28px; width: 44px; height: 44px; display: grid;
      place-items: center; padding: 0; border: 0; border-radius: 50%; background: var(--bg-raised); color: var(--accent);
      box-shadow: var(--shadow); cursor: pointer; }
    .ask-fab svg { width: 22px; height: 22px; fill: currentColor; }
    .ask-panel {
      position: absolute; z-index: 470; right: 10px; bottom: 28px;
      width: min(380px, calc(100% - 20px)); max-height: min(560px, calc(100% - 140px));
      display: flex; flex-direction: column; gap: 8px; padding: 10px 12px;
      background: var(--bg-raised); color: var(--text); border: 1px solid var(--border);
      border-radius: 16px; box-shadow: var(--shadow);
    }
    header { display: flex; align-items: center; justify-content: space-between; }
    .close { background: none; border: 0; color: var(--text-muted); cursor: pointer; font-size: 16px; }
    .log { flex: 1; min-height: 120px; overflow-y: auto; display: flex; flex-direction: column; gap: 6px; }
    .hint, .footnote { margin: 0; color: var(--text-muted); font-size: 12px; }
    .bubble { margin: 0; padding: 7px 10px; border-radius: 12px; max-width: 85%; white-space: pre-wrap;
      background: var(--bg-input); align-self: flex-start; font-size: 14px; line-height: 1.35; }
    .bubble.mine { align-self: flex-end; background: var(--accent); color: var(--on-accent); }
    .bubble.thinking { color: var(--text-muted); font-style: italic; }
    .bubble.error { background: var(--danger-soft); color: var(--danger); }
    .chips { display: flex; flex-wrap: wrap; gap: 6px; }
    .chip { border: 1px solid var(--border); border-radius: 999px; padding: 4px 10px; background: none;
      color: var(--text); cursor: pointer; font-size: 13px; }
    .chip:hover:not(:disabled) { border-color: var(--accent); color: var(--accent); }
    form { display: flex; gap: 6px; }
    input { flex: 1; min-width: 0; padding: 8px 10px; border: 1px solid var(--border); border-radius: 10px;
      background: var(--bg-input); color: var(--text); font: inherit; }
    @media (max-width: 860px) {
      .ask-fab { bottom: auto; top: 60px; right: 10px; }
      .ask-panel { left: 8px; right: 8px; bottom: 8px; top: 60px; width: auto; max-height: none; }
    }
  `,
})
export class AskAi {
  private readonly api = inject(ApiService);
  protected readonly language = inject(Language);
  protected readonly chipOffset = signal(0);
  protected get visibleChips(): readonly string[] {
    const start = this.chipOffset();
    return Array.from({ length: 4 }, (_, i) => CHIPS[(start + i) % CHIPS.length]);
  }
  protected showMore(): void {
    this.chipOffset.update((offset) => (offset + 4) % CHIPS.length);
  }

  protected readonly open = signal(false);
  protected readonly turns = signal<AskTurn[]>([]);
  protected readonly draft = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  private readonly log = viewChild<ElementRef<HTMLElement>>('log');
  private readonly box = viewChild<ElementRef<HTMLInputElement>>('box');

  constructor() {
    // The dashboard's GPS AI card opens the map with ?ai=1: open straight away.
    if (inject(ActivatedRoute, { optional: true })?.snapshot.queryParamMap.get('ai') === '1') {
      this.show();
    }
  }

  protected show(): void {
    this.open.set(true);
    setTimeout(() => this.box()?.nativeElement.focus());
  }

  protected async send(text: string): Promise<void> {
    const question = text.trim();
    if (!question || this.busy()) {
      return;
    }
    const history = this.turns().slice(-10);
    this.turns.update((t) => [...t, { role: 'user', text: question }]);
    this.draft.set('');
    this.error.set(null);
    this.busy.set(true);
    this.scroll();
    try {
      const { answer } = await firstValueFrom(this.api.askAi(question, history));
      this.turns.update((t) => [...t, { role: 'model', text: answer }]);
    } catch (err: unknown) {
      const detail = (err as { error?: { detail?: unknown } })?.error?.detail;
      this.error.set(typeof detail === 'string' ? detail : this.language.t('ai.failed'));
    } finally {
      this.busy.set(false);
      this.scroll();
    }
  }

  private scroll(): void {
    setTimeout(() => {
      const el = this.log()?.nativeElement;
      if (el) {
        el.scrollTop = el.scrollHeight;
      }
    });
  }
}
