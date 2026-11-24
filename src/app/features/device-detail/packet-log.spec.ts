import { TestBed } from '@angular/core/testing';
import { Observable, of, throwError } from 'rxjs';

import { ApiFailure } from '../../core/api-error.interceptor';
import { ApiService } from '../../core/api.service';
import { Language } from '../../core/language.service';
import { PacketCaptureState, PacketLog as PacketLogResponse, PacketLogEntry } from '../../core/models';
import { PACKET_KEEP, PACKET_POLL_MS, PacketLog, istStamp, packetLine, packetText } from './packet-log';

function packet(id: number, overrides: Partial<PacketLogEntry> = {}): PacketLogEntry {
  return {
    id,
    direction: 'in',
    at: '2026-11-24T05:12:03Z',
    name: 'HEARTBEAT',
    serial: 12,
    summary: 'ignition OFF · battery raw · signal strong',
    hex: '1305f0047f02',
    crc_ok: true,
    ...overrides,
  };
}

describe('packet log text', () => {
  it('writes the time in India time, to the second', () => {
    expect(istStamp('2026-11-24T05:12:03Z')).toBe('2026-11-24 10:42:03');
    expect(istStamp('not a time')).toBe('--');
  });

  it('writes one line with the direction padded, the serial, the words and the raw hex', () => {
    expect(packetLine(packet(1))).toBe(
      '2026-11-24 10:42:03 IST IN  HEARTBEAT #0012 ignition OFF · battery raw · signal strong | raw 1305f0047f02',
    );
    expect(packetLine(packet(2, { direction: 'out', name: 'ACK', serial: null, summary: 'to 0x13' }))).toBe(
      '2026-11-24 10:42:03 IST OUT ACK to 0x13 | raw 1305f0047f02',
    );
    expect(packetLine(packet(3, { crc_ok: false }))).toContain('HEARTBEAT #0012 [bad CRC] ignition OFF');
  });

  it('puts the whole log in time order, oldest first', () => {
    const text = packetText([packet(3, { name: 'C' }), packet(1, { name: 'A' }), packet(2, { name: 'B' })]);
    expect(text.split('\n').map((l) => /IST (?:IN |OUT) (\S+)/.exec(l)?.[1])).toEqual(['A', 'B', 'C']);
  });
});

describe('PacketLog block', () => {
  let answers: Array<Observable<PacketLogResponse>>;
  let askedAfter: number[];
  let started: number[];
  let stopped: number;
  let startState: PacketCaptureState;

  async function setup() {
    askedAfter = [];
    started = [];
    stopped = 0;
    const fakeApi = {
      trackerPackets: (_id: string, afterId: number) => {
        askedAfter.push(afterId);
        const next = answers.length > 1 ? answers.shift() : answers[0];
        return next as Observable<PacketLogResponse>;
      },
      startPacketCapture: (_id: string, minutes: number) => {
        started.push(minutes);
        return of(startState);
      },
      stopPacketCapture: () => {
        stopped += 1;
        return of({ capturing: false, until: null });
      },
    };
    await TestBed.configureTestingModule({
      imports: [PacketLog],
      providers: [
        { provide: ApiService, useValue: fakeApi },
        { provide: Language, useValue: { t: (key: string) => key, lang: () => 'en' } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(PacketLog);
    fixture.componentRef.setInput('deviceId', 'dev-a');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  const el = (f: { nativeElement: HTMLElement }) => f.nativeElement;
  const rows = (f: { nativeElement: HTMLElement }) => el(f).querySelectorAll('[data-testid="packet-list"] li');

  beforeEach(() => {
    startState = { capturing: true, until: '2026-11-24T05:42:00Z' };
  });
  afterEach(() => vi.useRealTimers());

  it('is hidden on an API server without packet capture', async () => {
    answers = [throwError(() => new ApiFailure('Not Found', 404))];
    const f = await setup();
    expect(el(f).querySelector('[data-testid="packet-log"]')).toBeNull();
  });

  it('says it is not capturing and offers Start, never starting by itself', async () => {
    answers = [of({ capturing: false, until: null, packets: [] })];
    const f = await setup();
    expect(el(f).querySelector('[data-testid="packet-status"]')?.textContent).toContain('packets.notCapturing');
    expect(el(f).querySelector('[data-testid="packet-start"]')).not.toBeNull();
    expect(el(f).querySelector('[data-testid="packet-stop"]')).toBeNull();
    expect(started).toEqual([]);
  });

  it('shows the capture status and the packets, newest first', async () => {
    answers = [
      of({
        capturing: true,
        until: '2026-11-24T05:42:00Z',
        packets: [packet(2, { name: 'LOCATION' }), packet(1)],
      }),
    ];
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const f = await setup();
    expect(el(f).querySelector('[data-testid="packet-status"]')?.textContent).toContain('packets.capturingUntil');
    expect(el(f).querySelector('[data-testid="packet-stop"]')).not.toBeNull();
    expect([...rows(f)].map((r) => r.querySelector('.name')?.textContent)).toEqual(['LOCATION', 'HEARTBEAT']);
  });

  it('asks only for newer packets while capturing, and merges them in at the top', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    answers = [
      of({ capturing: true, until: '2026-11-24T05:42:00Z', packets: [packet(5), packet(4)] }),
      of({ capturing: true, until: '2026-11-24T05:42:00Z', packets: [packet(6, { name: 'LOCATION' }), packet(5)] }),
    ];
    const f = await setup();
    expect(askedAfter).toEqual([0]);
    vi.advanceTimersByTime(PACKET_POLL_MS);
    f.detectChanges();
    expect(askedAfter).toEqual([0, 5]);
    expect([...rows(f)].map((r) => r.querySelector('.name')?.textContent)).toEqual([
      'LOCATION',
      'HEARTBEAT',
      'HEARTBEAT',
    ]);
  });

  it('stops asking once the capture has ended', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    answers = [of({ capturing: false, until: null, packets: [packet(1)] })];
    await setup();
    vi.advanceTimersByTime(PACKET_POLL_MS * 3);
    expect(askedAfter).toEqual([0]);
  });

  it('keeps only the newest packets in memory', async () => {
    answers = [
      of({
        capturing: false,
        until: null,
        packets: Array.from({ length: PACKET_KEEP + 30 }, (_v, i) => packet(PACKET_KEEP + 30 - i)),
      }),
    ];
    const f = await setup();
    expect(rows(f).length).toBe(PACKET_KEEP);
    expect(rows(f)[0].querySelector('.mono.faint')?.textContent).toContain('#12');
  });

  it('starts a 30-minute capture on the button, and stops it', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    answers = [
      of({ capturing: false, until: null, packets: [] }),
      of({ capturing: true, until: '2026-11-24T05:42:00Z', packets: [] }),
    ];
    const f = await setup();
    (el(f).querySelector('[data-testid="packet-start"]') as HTMLButtonElement).click();
    f.detectChanges();
    expect(started).toEqual([30]);
    expect(el(f).querySelector('[data-testid="packet-stop"]')).not.toBeNull();
    answers = [of({ capturing: false, until: null, packets: [] })];
    (el(f).querySelector('[data-testid="packet-stop"]') as HTMLButtonElement).click();
    f.detectChanges();
    expect(stopped).toBe(1);
    expect(el(f).querySelector('[data-testid="packet-start"]')).not.toBeNull();
  });

  it('shows the raw hex only when asked', async () => {
    answers = [of({ capturing: false, until: null, packets: [packet(1)] })];
    const f = await setup();
    expect(el(f).querySelector('.hex')).toBeNull();
    const toggle = el(f).querySelector('mat-slide-toggle button') as HTMLButtonElement;
    toggle.click();
    f.detectChanges();
    expect(el(f).querySelector('.hex')?.textContent).toContain('1305f0047f02');
  });

  it('copies the whole log, hex included, and says so', async () => {
    answers = [
      of({ capturing: false, until: null, packets: [packet(2, { name: 'LOCATION', serial: 13 }), packet(1)] }),
    ];
    const written: string[] = [];
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: (text: string) => (written.push(text), Promise.resolve()) },
    });
    const f = await setup();
    (el(f).querySelector('[data-testid="packet-copy"]') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(written.length).toBe(1));
    f.detectChanges();
    const lines = written[0].split('\n');
    expect(lines.length).toBe(2);
    expect(lines[0]).toContain('HEARTBEAT #0012');
    expect(lines[1]).toContain('LOCATION #0013');
    expect(lines.every((l) => l.includes('| raw 1305f0047f02'))).toBe(true);
    expect(el(f).querySelector('[data-testid="packet-copy"]')?.textContent).toContain('packets.copied');
  });
});
