import { DestroyRef, Injectable, effect, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Subject } from 'rxjs';

import { environment } from '../../environments/environment';
import { AuthService } from './auth.service';
import { Fix } from './models';

/** The server's close code for a token that no longer works (api/routers/live.py). */
const UNAUTHENTICATED = 4401;
const MIN_BACKOFF_MS = 1_000;
const MAX_BACKOFF_MS = 30_000;

/**
 * The WebSocket half of live location: one connection to
 * `/api/v1/ws/live`, forwarding every fix the API pushes.
 *
 * `TrackingStore` is what does anything with a fix; this class only owns the
 * socket's lifecycle -- connect while signed in, reconnect with backoff on
 * any drop, close on sign-out. Kept separate so that lifecycle is testable
 * (and readable) without dragging in everything `TrackingStore` does with
 * the data.
 *
 * The token travels as a query parameter, not a header, because a browser's
 * WebSocket API offers no way to set one -- see api/routers/live.py for the
 * server side of that trade.
 */
@Injectable({ providedIn: 'root' })
export class LiveSocket {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  private readonly fixSubject = new Subject<Fix>();
  /** Emits one value per fix the server pushes, for as long as this account
   * stays signed in. Never completes on its own. */
  readonly fixes$ = this.fixSubject.asObservable();

  private readonly connectedState = signal(false);
  readonly connected = this.connectedState.asReadonly();

  /** The vehicle being watched; the server sends it in real time and the others at most every 30 s. */
  private focus: string | null = null;

  /** Name the vehicle open on screen (or null for none): most of the live traffic is saved. */
  setFocus(deviceId: string | null): void {
    this.focus = deviceId;
    this.sendFocus();
  }

  private sendFocus(): void {
    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify({ focus: this.focus }));
    }
  }

  private socket: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  private backoffMs = MIN_BACKOFF_MS;
  /** Set only by disconnect(), so a close the *server* initiated still
   * reconnects, but a close *this class* asked for never does. */
  private closing = false;

  constructor() {
    effect(() => {
      const token = this.auth.token();
      if (token) {
        this.connect(token);
      } else {
        this.disconnect();
      }
    });
    inject(DestroyRef).onDestroy(() => this.disconnect());
  }

  private connect(token: string): void {
    // A token change (re-login as someone else in the same tab) replaces
    // the connection rather than reusing one authenticated as the wrong
    // account. Tearing it down here, rather than through disconnect(),
    // leaves `closing` alone so the *new* socket's own close still
    // reconnects normally.
    if (this.socket) {
      this.teardownSocket();
    }
    this.closing = false;

    let socket: WebSocket;
    try {
      socket = new WebSocket(wsUrl(token));
    } catch {
      this.scheduleReconnect(token);
      return;
    }
    this.socket = socket;

    socket.onopen = () => {
      this.connectedState.set(true);
      this.backoffMs = MIN_BACKOFF_MS;
      this.sendFocus();
    };
    socket.onmessage = (event) => {
      const fix = parseFix(event.data);
      if (fix) {
        this.fixSubject.next(fix);
      }
    };
    socket.onclose = (event) => {
      this.connectedState.set(false);
      this.socket = null;
      if (event.code === UNAUTHENTICATED) {
        // The server says this token no longer works (signed out elsewhere,
        // password changed, deactivated, expired): retrying it is pointless.
        this.auth.signOut().subscribe();
        void this.router.navigate(['/login'], { queryParams: { returnUrl: this.router.url } });
        return;
      }
      if (!this.closing) {
        this.scheduleReconnect(token);
      }
    };
    // A network error fires 'close' right after in every browser this app
    // targets, so onerror only needs to exist -- reconnection is handled
    // once, in onclose, not twice.
    socket.onerror = () => undefined;
  }

  private scheduleReconnect(token: string): void {
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => {
      // The token this closure captured may belong to an account that has
      // since signed out or been swapped; re-check the live one.
      const current = this.auth.token();
      if (current) {
        this.connect(current);
      }
    }, this.backoffMs);
    this.backoffMs = Math.min(this.backoffMs * 2, MAX_BACKOFF_MS);
  }

  private disconnect(): void {
    this.closing = true;
    clearTimeout(this.reconnectTimer);
    this.backoffMs = MIN_BACKOFF_MS;
    this.teardownSocket();
  }

  private teardownSocket(): void {
    this.connectedState.set(false);
    if (this.socket) {
      this.socket.onopen = null;
      this.socket.onmessage = null;
      this.socket.onclose = null;
      this.socket.onerror = null;
      this.socket.close();
      this.socket = null;
    }
  }
}

/**
 * `apiBaseUrl` empty means "same origin, via the dev proxy" -- a relative
 * WebSocket URL resolves against the document itself and gets the right
 * scheme for free. An absolute `http(s)://` base has to be rewritten by
 * hand: `new WebSocket('http://...')` throws, since the constructor accepts
 * only `ws`/`wss`.
 */
function wsUrl(token: string): string {
  const path = `/api/v1/ws/live?token=${encodeURIComponent(token)}`;
  // Widened to `string`: the dev environment types this as the literal `''`
  // (straight from the generated config, no cast), which would otherwise
  // make TypeScript treat the non-empty branch below as unreachable.
  const base: string = environment.apiBaseUrl;
  return base ? base.replace(/^http/, 'ws') + path : path;
}

function parseFix(data: unknown): Fix | null {
  if (typeof data !== 'string') {
    return null;
  }
  try {
    const parsed = JSON.parse(data);
    return parsed && typeof parsed.device_id === 'string' ? (parsed as Fix) : null;
  } catch {
    return null;
  }
}
