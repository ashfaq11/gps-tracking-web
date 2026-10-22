import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';

import { ApiService } from '../../core/api.service';
import { Language } from '../../core/language.service';
import { LogFile, LogPage } from '../../core/models';
import { Logs } from './logs';

function file(name: string, week_start: string, week_end: string): LogFile {
  return { name, week_start, week_end, packets: false, size_bytes: 2048, modified_at: '2026-10-22T05:00:00Z' };
}

const PAGE: LogPage = {
  name: '19102026_25102026.log',
  page: 1,
  size: 50,
  total: 51,
  pages: 2,
  entries: [
    {
      line: 7,
      at: '2026-10-22T04:30:09Z',
      level: 'ERROR',
      source: 'gateway',
      logger: 'gps_gateway.sink',
      request_id: null,
      message: 'write failed',
      details: 'Traceback (most recent call last):',
    },
  ],
};

describe('Server logs page', () => {
  let asked: string[];

  async function setup() {
    asked = [];
    const api = {
      logFiles: () =>
        of([file('19102026_25102026.log', '2026-10-19', '2026-10-25'), file('12102026_18102026.log', '2026-10-12', '2026-10-18')]),
      logEntries: (name: string, opts: { page: number; level: string | null; q: string }) => {
        asked.push(`${name} p${opts.page} ${opts.level ?? '-'} ${opts.q || '-'}`);
        return of(PAGE);
      },
      logLevel: () => of({ level: 'ERROR', saved: false }),
      setLogLevel: (level: string) => {
        asked.push(`level ${level}`);
        return of({ level, saved: true });
      },
    };
    await TestBed.configureTestingModule({
      imports: [Logs],
      providers: [
        { provide: ApiService, useValue: api },
        { provide: Language, useValue: { t: (key: string) => key, lang: () => 'en' } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(Logs);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  it('opens on the latest week, newest records first, times in IST', async () => {
    const fixture = await setup();
    expect(asked).toEqual(['19102026_25102026.log p1 - -']);
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('write failed');
    // 04:30:09 UTC is 10:00:09 IST.
    expect(text).toMatch(/10:00:09/);
  });

  it('pages, filters and switches the server level', async () => {
    const fixture = await setup();
    const page = fixture.componentInstance as unknown as {
      goTo(n: number): void;
      pickLevel(l: string | null): void;
      pickFile(n: string): void;
      setServerLevel(l: string): void;
    };
    page.goTo(2);
    page.pickLevel('ERROR');
    page.pickFile('12102026_18102026.log');
    page.setServerLevel('WARNING');
    expect(asked.slice(1)).toEqual([
      '19102026_25102026.log p2 - -',
      '19102026_25102026.log p1 ERROR -',
      '12102026_18102026.log p1 ERROR -',
      'level WARNING',
    ]);
  });
});
