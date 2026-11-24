import { ChangeDetectionStrategy, Component, computed, input, output, signal, viewChild } from '@angular/core';
import { MAT_DATE_FORMATS, MAT_DATE_LOCALE, MatDateFormats, provideNativeDateAdapter } from '@angular/material/core';
import {
  MatDateRangePicker,
  MatDatepicker,
  MatDatepickerInput,
  MatDatepickerToggle,
  MatDateRangeInput,
  MatEndDate,
  MatStartDate,
} from '@angular/material/datepicker';
import { MatFormField, MatSuffix } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';

/**
 * The reports', history's and notifications' day pickers, as Material date pickers.
 *
 * What goes in and out is exactly what the plain `<input type="date">` held: a `YYYY-MM-DD` text, a
 * calendar day of the app's display zone (India time). Nothing here is an instant. A Material picker
 * works on `Date` objects, so the text is turned into that day at local midnight and back with the
 * *local* year, month and day -- the same three numbers either way, so the picked day never shifts by
 * the device's own time zone (the reports then turn the text into IST midnights and UTC, as before).
 * The `min`/`max` are the same texts the reports already compute (at most 90 days back).
 */

/** `YYYY-MM-DD` -> that calendar day at local midnight; null for empty or not a real day. */
export function ymdToDate(value: string | null | undefined): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? '');
  if (!match) {
    return null;
  }
  const [year, month, day] = [Number(match[1]), Number(match[2]) - 1, Number(match[3])];
  const date = new Date(year, month, day);
  // 2026-02-31 and the like roll over into another month: not a real day.
  return date.getFullYear() === year && date.getMonth() === month && date.getDate() === day ? date : null;
}

/** A picked day -> `YYYY-MM-DD` from its local year, month and day (never through UTC). */
export function dateToYmd(date: Date): string {
  const pad = (n: number, width = 2) => String(n).padStart(width, '0');
  return `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Shown as "14 Nov 2026"; typed text is parsed by the browser's date parser. */
const DAY_FORMATS: MatDateFormats = {
  parse: { dateInput: null },
  display: {
    dateInput: { day: '2-digit', month: 'short', year: 'numeric' },
    monthYearLabel: { month: 'short', year: 'numeric' },
    dateA11yLabel: { day: 'numeric', month: 'long', year: 'numeric' },
    monthYearA11yLabel: { month: 'long', year: 'numeric' },
  },
};

const PROVIDERS = [provideNativeDateAdapter(DAY_FORMATS), { provide: MAT_DATE_LOCALE, useValue: 'en-IN' }];

/** The look both pickers share: a compact outlined field that sits in a report's toolbar. */
const FIELD_STYLES = `
  :host {
    display: inline-block;
    /* Compact, like the plain inputs these replace. */
    --mat-form-field-container-height: 40px;
    --mat-form-field-container-vertical-padding: 8px;
    --mat-form-field-outlined-outline-color: var(--border-strong);
    --mat-form-field-outlined-hover-outline-color: var(--accent);
    font-size: 0.875rem;
  }
  :host(.active) {
    --mat-form-field-outlined-outline-color: var(--accent);
  }
  mat-form-field {
    width: 100%;
  }
  .single {
    width: 11.5rem;
  }
  .range {
    width: 17.5rem;
  }
  @media (max-width: 480px) {
    .range {
      width: 15.5rem;
    }
  }
`;

/** One day: `<app-day-picker [value]="day()" [min]="days.earliest" [max]="days.today" (picked)="setDay($event)" />`. */
@Component({
  selector: 'app-day-picker',
  imports: [MatFormField, MatInput, MatDatepickerInput, MatDatepicker, MatDatepickerToggle, MatSuffix],
  providers: PROVIDERS,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.active]': 'active()' },
  template: `
    <mat-form-field class="single" appearance="outline" subscriptSizing="dynamic">
      <input
        matInput
        [matDatepicker]="picker"
        [value]="date()"
        [min]="minDate()"
        [max]="maxDate()"
        [attr.aria-label]="label()"
        (dateChange)="onChange($event.value)"
      />
      <mat-datepicker-toggle matSuffix [for]="picker" [attr.aria-label]="label()" />
      <mat-datepicker #picker />
    </mat-form-field>
  `,
  styles: FIELD_STYLES,
})
export class DayPicker {
  /** The day shown, `YYYY-MM-DD`, or empty. */
  readonly value = input<string | null>('');
  readonly min = input<string | null>(null);
  readonly max = input<string | null>(null);
  readonly label = input<string>('');
  /** Highlights the field (a day other than the period buttons' own is picked). */
  readonly active = input<boolean>(false);
  /** The picked day as `YYYY-MM-DD`; nothing is emitted for a cleared or unreadable field. */
  readonly picked = output<string>();

  protected readonly date = computed(() => ymdToDate(this.value()));
  protected readonly minDate = computed(() => ymdToDate(this.min()));
  protected readonly maxDate = computed(() => ymdToDate(this.max()));

  protected onChange(date: Date | null): void {
    if (date) {
      this.picked.emit(dateToYmd(date));
    }
  }
}

/**
 * A range of days: `<app-day-range-picker [from]="day()" [to]="dayTo()" ... (rangeChange)="setRange($event)" />`.
 * `rangeChange` fires once a range is settled -- both ends chosen, or the calendar closed with only the first
 * day (a single day) -- not on the first click, so a report is asked for once per pick, not twice.
 */
@Component({
  selector: 'app-day-range-picker',
  imports: [MatFormField, MatDateRangeInput, MatStartDate, MatEndDate, MatDateRangePicker, MatDatepickerToggle, MatSuffix],
  providers: PROVIDERS,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.active]': 'active()' },
  template: `
    <mat-form-field class="range" appearance="outline" subscriptSizing="dynamic">
      <mat-date-range-input [rangePicker]="picker" [min]="minDate()" [max]="maxDate()">
        <input matStartDate [value]="fromDate()" [attr.aria-label]="label()" (dateChange)="onStart($event.value)" />
        <input matEndDate [value]="toDate()" [attr.aria-label]="labelTo()" (dateChange)="onEnd($event.value)" />
      </mat-date-range-input>
      <mat-datepicker-toggle matSuffix [for]="picker" [attr.aria-label]="label()" />
      <mat-date-range-picker #picker (closed)="settle()" />
    </mat-form-field>
  `,
  styles: FIELD_STYLES,
})
export class DayRangePicker {
  readonly from = input<string | null>('');
  readonly to = input<string | null>('');
  readonly min = input<string | null>(null);
  readonly max = input<string | null>(null);
  readonly label = input<string>('');
  readonly labelTo = input<string>('');
  readonly active = input<boolean>(false);
  /** A settled range: `to` is null for a single day. */
  readonly rangeChange = output<{ from: string; to: string | null }>();

  protected readonly fromDate = computed(() => ymdToDate(this.from()));
  protected readonly toDate = computed(() => ymdToDate(this.to()));
  protected readonly minDate = computed(() => ymdToDate(this.min()));
  protected readonly maxDate = computed(() => ymdToDate(this.max()));

  private readonly picker = viewChild(MatDateRangePicker);
  /** What the two inputs hold right now (they emit one after the other, so they are read together). */
  private start: Date | null = null;
  private end: Date | null = null;
  private readonly pending = signal(false);

  protected onStart(date: Date | null): void {
    this.start = date;
    // The input that did not emit still holds what the report was showing.
    this.end ??= this.toDate();
    this.schedule();
  }

  protected onEnd(date: Date | null): void {
    this.end = date;
    this.start ??= this.fromDate();
    this.schedule();
  }

  /** The calendar closed: a first day with no end is a one-day range. */
  protected settle(): void {
    this.evaluate();
  }

  // A pick in the calendar emits the start, then the cleared or chosen end, in the same tick.
  private schedule(): void {
    if (!this.pending()) {
      this.pending.set(true);
      queueMicrotask(() => {
        this.pending.set(false);
        this.evaluate();
      });
    }
  }

  private evaluate(): void {
    // While the calendar is open and only the first day is chosen, wait for the second.
    if (this.picker()?.opened && !this.end) {
      return;
    }
    if (!this.start) {
      return;
    }
    const from = dateToYmd(this.start);
    const to = this.end ? dateToYmd(this.end) : null;
    if (from === (this.from() || '') && (to ?? '') === (this.to() || '')) {
      return;
    }
    this.rangeChange.emit({ from, to });
  }
}
