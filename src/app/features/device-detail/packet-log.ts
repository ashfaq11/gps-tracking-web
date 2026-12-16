import {
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { MatSlideToggle } from '@angular/material/slide-toggle';

import { ApiFailure } from '../../core/api-error.interceptor';
import { ApiService } from '../../core/api.service';
import { DISPLAY_TIMEZONE, formatClock, toDate } from '../../core/format';
import { PacketLog as PacketLogResponse, PacketLogEntry } from '../../core/models';
import { messageFor } from '../../core/tracking-store';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';

/** How often to look for new packets while a capture runs. */
export const PACKET_POLL_MS = 5_000;
/** How many packets are kept in memory (the newest). */
export const PACKET_KEEP = 200;
/** How long one capture lasts. */
export const CAPTURE_MINUTES = 30;

const stampFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: DISPLAY_TIMEZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

/** "2026-11-24 10:42:03" in India time -- the same on every device and in every language. */
export function istStamp(iso: string): string {
  const date = toDate(iso);
  if (!date) {
    return '--';
  }
  const parts = Object.fromEntries(stampFormat.formatToParts(date).map((p) => [p.type, p.value]));
  return `${parts['year']}-${parts['month']}-${parts['day']} ${parts['hour']}:${parts['minute']}:${parts['second']}`;
}

/**
 * One packet as a line of plain text, for pasting to whoever is diagnosing the tracker:
 * `2026-11-24 10:42:03 IST IN  HEARTBEAT #0012 <summary> | raw <hex>` (the hex is always there).
 */
export function packetLine(packet: PacketLogEntry): string {
  const serial = packet.serial === null ? '' : ` #${String(packet.serial).padStart(4, '0')}`;
  const crc = packet.crc_ok ? '' : ' [bad CRC]';
  return `${istStamp(packet.at)} IST ${packet.direction.toUpperCase().padEnd(3)} ${packet.name}${serial}${crc} ${packet.summary} | raw ${packet.hex}`;
}

/** The whole log in time order (the list itself is newest first). */
export function packetText(packets: PacketLogEntry[]): string {
  return [...packets]
    .sort((a, b) => a.id - b.id)
    .map(packetLine)
    .join('\n');
}

/**
 * What the tracker sends and what the gateway answers, recorded for a while and shown raw and in
 * words, so a problem such as the ignition can be diagnosed from the real packets. Admin only (the
 * tracker panel that holds it is). Nothing starts by itself: the person starts a capture, which
 * switches itself off after 30 minutes. An API server from before this existed makes the block
 * disappear.
 */
@Component({
  selector: 'app-packet-log',
  imports: [MatSlideToggle, TranslatePipe],
  templateUrl: './packet-log.html',
  styleUrl: './packet-log.css',
})
export class PacketLog {
  readonly deviceId = input.required<string>();

  private readonly api = inject(ApiService);

  /** null until the first answer; false on an API server without packet capture. */
  protected readonly supported = signal<boolean | null>(null);
  /** Closed until asked for (it sits at the bottom of Tracker reporting). */
  protected readonly open = signal(false);
  protected readonly capturing = signal(false);
  protected readonly until = signal<string | null>(null);
  /** Newest first. */
  protected readonly packets = signal<PacketLogEntry[]>([]);
  protected readonly showRaw = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly copied = signal(false);
  protected readonly minutes = CAPTURE_MINUTES;
  protected readonly clock = formatClock;
  protected readonly untilClock = computed(() => formatClock(this.until()));

  private pollTimer: ReturnType<typeof setTimeout> | undefined;
  private copiedTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    // A hidden tab asks nothing: the capture's polling pauses and picks up again on return.
    const onVisibility = () => {
      if (document.hidden) {
        this.stopPolling();
      } else if (this.capturing() && this.pollTimer === undefined) {
        this.load(this.deviceId());
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    inject(DestroyRef).onDestroy(() => {
      document.removeEventListener('visibilitychange', onVisibility);
      this.stopPolling();
      clearTimeout(this.copiedTimer);
    });
    effect(() => {
      const id = this.deviceId();
      untracked(() => {
        this.stopPolling();
        this.supported.set(null);
        this.capturing.set(false);
        this.until.set(null);
        this.packets.set([]);
        this.error.set(null);
        this.load(id);
      });
    });
  }

  protected start(): void {
    this.act((id) => this.api.startPacketCapture(id, CAPTURE_MINUTES));
  }

  protected stop(): void {
    this.act((id) => this.api.stopPacketCapture(id));
  }

  protected async copy(): Promise<void> {
    const text = packetText(this.packets());
    if (!text) {
      return;
    }
    let ok: boolean;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch {
      ok = this.copyByHand(text);
    }
    if (ok) {
      this.error.set(null);
      this.copied.set(true);
      clearTimeout(this.copiedTimer);
      this.copiedTimer = setTimeout(() => this.copied.set(false), 2_000);
    } else {
      this.error.set('packets.copyFailed');
    }
  }

  /** Where the clipboard API is not allowed (an insecure page, an old WebView). */
  private copyByHand(text: string): boolean {
    const box = document.createElement('textarea');
    box.value = text;
    box.setAttribute('readonly', '');
    box.style.position = 'fixed';
    box.style.opacity = '0';
    document.body.appendChild(box);
    box.select();
    let ok: boolean;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    box.remove();
    return ok;
  }

  private act(call: (id: string) => ReturnType<ApiService['startPacketCapture']>): void {
    if (this.busy()) {
      return;
    }
    const id = this.deviceId();
    this.busy.set(true);
    this.error.set(null);
    call(id).subscribe({
      next: (state) => {
        this.busy.set(false);
        if (id !== this.deviceId()) {
          return;
        }
        this.capturing.set(state.capturing);
        this.until.set(state.until);
        // One look right away (and a last one after a stop), then every few seconds while it runs.
        this.load(id);
      },
      error: (error: unknown) => {
        this.busy.set(false);
        this.error.set(messageFor(error));
      },
    });
  }

  private load(id: string): void {
    this.stopPolling();
    const newest = this.packets().reduce((max, p) => Math.max(max, p.id), 0);
    this.api.trackerPackets(id, newest).subscribe({
      next: (answer) => {
        if (id !== this.deviceId()) {
          return;
        }
        this.apply(answer);
        if (answer.capturing && !document.hidden) {
          this.pollTimer = setTimeout(() => this.load(id), PACKET_POLL_MS);
        }
      },
      error: (error: unknown) => {
        if (id !== this.deviceId()) {
          return;
        }
        if (error instanceof ApiFailure && error.isMissingEndpoint) {
          this.supported.set(false);
        } else {
          this.supported.set(this.supported() ?? true);
          this.error.set(messageFor(error));
          // A hiccup should not end a running capture's refresh.
          if (this.capturing() && !document.hidden) {
            this.pollTimer = setTimeout(() => this.load(id), PACKET_POLL_MS);
          }
        }
      },
    });
  }

  /** Adds the packets not seen yet, newest first, keeping the newest PACKET_KEEP. */
  private apply(answer: PacketLogResponse): void {
    this.supported.set(true);
    this.capturing.set(answer.capturing);
    this.until.set(answer.until);
    this.error.set(null);
    const known = new Set(this.packets().map((p) => p.id));
    const fresh = answer.packets.filter((p) => !known.has(p.id));
    if (fresh.length) {
      this.packets.set([...fresh, ...this.packets()].sort((a, b) => b.id - a.id).slice(0, PACKET_KEEP));
    }
  }

  private stopPolling(): void {
    if (this.pollTimer !== undefined) {
      clearTimeout(this.pollTimer);
      this.pollTimer = undefined;
    }
  }
}
