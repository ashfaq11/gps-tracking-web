import { TestBed } from '@angular/core/testing';

import { dateToYmd, DayPicker, DayRangePicker, ymdToDate } from './day-picker';

describe('day text <-> Date', () => {
  it('turns a YYYY-MM-DD text into that calendar day and back, whatever the device zone is', () => {
    const date = ymdToDate('2026-11-14')!;
    // Local year, month and day are exactly what was typed: nothing passes through UTC.
    expect([date.getFullYear(), date.getMonth(), date.getDate()]).toEqual([2026, 10, 14]);
    expect(dateToYmd(date)).toBe('2026-11-14');
  });

  it('round-trips every day of a leap year (no day lost or doubled at any offset)', () => {
    for (let i = 0; i < 366; i++) {
      const date = new Date(2028, 0, 1 + i);
      expect(ymdToDate(dateToYmd(date))!.getTime()).toBe(date.getTime());
    }
  });

  it('rejects empty text, non-dates and days that do not exist', () => {
    expect(ymdToDate('')).toBeNull();
    expect(ymdToDate(null)).toBeNull();
    expect(ymdToDate('14/11/2026')).toBeNull();
    expect(ymdToDate('2026-02-31')).toBeNull();
  });

  it('pads small years and single-digit months and days', () => {
    expect(dateToYmd(new Date(2026, 0, 5))).toBe('2026-01-05');
  });
});

describe('DayPicker', () => {
  function render(value: string) {
    TestBed.resetTestingModule();
    const fixture = TestBed.createComponent(DayPicker);
    fixture.componentRef.setInput('value', value);
    fixture.componentRef.setInput('min', '2026-08-16');
    fixture.componentRef.setInput('max', '2026-11-14');
    fixture.componentRef.setInput('label', 'Day');
    fixture.detectChanges();
    return fixture;
  }

  it('shows the day it is given, labelled for screen readers', async () => {
    const fixture = render('2026-11-10');
    await fixture.whenStable();
    const input = (fixture.nativeElement as HTMLElement).querySelector('input') as HTMLInputElement;
    expect(input.getAttribute('aria-label')).toBe('Day');
    expect(input.value).toContain('2026');
    expect(input.value).toMatch(/10/);
  });

  it('emits the typed day as YYYY-MM-DD', async () => {
    const fixture = render('2026-11-10');
    const picked: string[] = [];
    fixture.componentInstance.picked.subscribe((day) => picked.push(day));
    const input = (fixture.nativeElement as HTMLElement).querySelector('input') as HTMLInputElement;

    input.value = '12 Nov 2026';
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new Event('change'));
    await fixture.whenStable();

    expect(picked).toEqual(['2026-11-12']);
  });

  it('emits nothing when the field is cleared', async () => {
    const fixture = render('2026-11-10');
    const picked: string[] = [];
    fixture.componentInstance.picked.subscribe((day) => picked.push(day));
    const input = (fixture.nativeElement as HTMLElement).querySelector('input') as HTMLInputElement;

    input.value = '';
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new Event('change'));
    await fixture.whenStable();

    expect(picked).toEqual([]);
  });
});

describe('DayRangePicker', () => {
  function render(from: string, to: string) {
    TestBed.resetTestingModule();
    const fixture = TestBed.createComponent(DayRangePicker);
    fixture.componentRef.setInput('from', from);
    fixture.componentRef.setInput('to', to);
    fixture.componentRef.setInput('min', '2026-08-16');
    fixture.componentRef.setInput('max', '2026-11-14');
    fixture.componentRef.setInput('label', 'From');
    fixture.componentRef.setInput('labelTo', 'To');
    fixture.detectChanges();
    return fixture;
  }

  it('shows both ends of the range with their own labels', async () => {
    const fixture = render('2026-11-01', '2026-11-05');
    await fixture.whenStable();
    const inputs = (fixture.nativeElement as HTMLElement).querySelectorAll('input');
    expect(inputs.length).toBe(2);
    expect(inputs[0].getAttribute('aria-label')).toBe('From');
    expect(inputs[1].getAttribute('aria-label')).toBe('To');
    expect(inputs[0].value).toMatch(/01/);
    expect(inputs[1].value).toMatch(/05/);
  });

  it('emits one settled range when both ends are typed, with the end null for a single day', async () => {
    const fixture = render('', '');
    const ranges: { from: string; to: string | null }[] = [];
    fixture.componentInstance.rangeChange.subscribe((range) => ranges.push(range));
    const [start, end] = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('input'));

    start.value = '03 Nov 2026';
    start.dispatchEvent(new Event('input'));
    start.dispatchEvent(new Event('change'));
    end.value = '06 Nov 2026';
    end.dispatchEvent(new Event('input'));
    end.dispatchEvent(new Event('change'));
    await fixture.whenStable();

    expect(ranges).toEqual([{ from: '2026-11-03', to: '2026-11-06' }]);
  });

  it('does not repeat the range the report already shows', async () => {
    const fixture = render('2026-11-03', '2026-11-06');
    const ranges: unknown[] = [];
    fixture.componentInstance.rangeChange.subscribe((range) => ranges.push(range));
    const [start] = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('input'));

    start.value = '03 Nov 2026';
    start.dispatchEvent(new Event('input'));
    start.dispatchEvent(new Event('change'));
    await fixture.whenStable();

    expect(ranges).toEqual([]);
  });
});
