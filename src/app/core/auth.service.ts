import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { Observable, catchError, map, of, tap } from 'rxjs';

import { ApiCache } from './api-cache';
import { ApiService } from './api.service';
import { clearFleetSnapshots } from './fleet-snapshot';
import { clearDays } from './offline-days';
import {
  DeviceScope,
  Role,
  Session,
  canUseDriving,
  canUseEngineHours,
  canUseGeofences,
  canUseHalts,
  isExpired,
  sessionFrom,
} from './session';
import { Feature, SignupRequest, User } from './models';
import { clearTileCache } from './tile-cache';

const STORAGE_KEY = 'gps.session';
/** The admin's own session while they look in as someone else: this tab only, never saved across visits. */
const ASIDE_KEY = 'gps.view.aside';

/**
 * Sign-in for the dashboard.
 *
 * Accounts live in the API's database. This class holds the token the API
 * issued and a cache of the account it belongs to, so the shell can render a
 * name and the guards can answer synchronously.
 *
 * It is a cache, not an authority. The API resolves the token against
 * storage on every request and re-checks `is_active`, so nothing here can
 * grant access that the server would refuse: a deactivated account's next
 * call fails no matter what this object still believes.
 */
/** A session the server just saw has at least this long left (api/users_repository.py). */
const SESSION_RENEWED_MS = 7 * 24 * 3_600_000;

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly api = inject(ApiService);
  private readonly session = signal<Session | null>(restore());

  readonly current = this.session.asReadonly();
  /** The admin's own session, set aside while they view the app as another account (read-only). */
  private readonly aside = signal<Session | null>(null);
  /** True while an admin is looking in as another account. */
  readonly viewing = computed(() => this.aside() !== null);
  readonly isAuthenticated = computed(() => this.session() !== null);
  readonly username = computed(() => this.session()?.username ?? null);
  readonly userId = computed(() => this.session()?.userId ?? null);
  /** What to actually greet someone by -- their name if they've set one,
   * their username otherwise. Falling further back to username inside the
   * template would mean two different lookups; this is the one to use
   * anywhere a person's name, not their login handle, is what belongs on
   * screen. */
  readonly displayName = computed(() => {
    const session = this.session();
    return session ? session.fullName || session.username : null;
  });
  readonly role = computed<Role | null>(() => this.session()?.role ?? null);
  readonly isAdmin = computed(() => this.session()?.role === 'admin');
  /** A read-only account: sees what a user sees, changes nothing (the API refuses writes). */
  readonly isReadOnly = computed(() => this.session()?.role === 'viewer');
  /** Geofences and their report: an admin, or an account an admin switched them on for. */
  readonly canUseGeofences = computed(() => {
    const session = this.session();
    return session ? session.role === 'admin' || session.geofences === true : false;
  });
  /** The driving report: an admin, or an account an admin switched it on for. */
  readonly canUseDriving = computed(() => {
    const session = this.session();
    return session ? session.role === 'admin' || session.driving === true : false;
  });
  /** The engine-hours report, the same way. */
  readonly canUseEngineHours = computed(() => {
    const session = this.session();
    return session ? session.role === 'admin' || session.engineHours === true : false;
  });
  /** The halts report, the same way. */
  readonly canUseHalts = computed(() => {
    const session = this.session();
    return session ? session.role === 'admin' || session.halts === true : false;
  });
  /** An everyday feature (trend, reports, history, shop, share): on unless an admin switched it off. */
  hasFeature(name: Feature): boolean {
    const session = this.session();
    if (!session) return false;
    // Ordering is a write, so a read-only account has no shop.
    if (name === 'shop' && session.role === 'viewer') return false;
    return session.role === 'admin' || !(session.disabledFeatures ?? []).includes(name);
  }
  readonly token = computed(() => this.session()?.token ?? null);

  constructor() {
    // A view never outlives its tab's page: after a reload the saved (admin) session is what comes back.
    try {
      sessionStorage.removeItem(ASIDE_KEY);
    } catch {
      /* nothing to clean up */
    }
    // Remembered API answers belong to one signed-in account: forget them
    // whenever that changes -- sign-in, sign-out, an expired session.
    const cache = inject(ApiCache);
    effect(() => {
      this.token();
      cache.clear();
    });
  }

  /** Emits null on success, or a message to show the user. */
  signIn(username: string, password: string): Observable<string | null> {
    return this.api.login(username.trim(), password).pipe(
      map((response) => {
        this.start(sessionFrom(response.token, response.expires_at, response.user));
        return null;
      }),
      catchError((error: unknown) => of(messageFor(error))),
    );
  }

  /**
   * Create an account and claim a device with it, then sign straight in --
   * the API returns the same LoginResponse shape as /auth/login, so this is
   * `signIn`'s body reused rather than duplicated.
   *
   * Emits null on success, or a message to show the user.
   */
  signUp(body: SignupRequest): Observable<string | null> {
    return this.api.signup(body).pipe(
      map((response) => {
        this.start(sessionFrom(response.token, response.expires_at, response.user));
        return null;
      }),
      catchError((error: unknown) => of(messageFor(error))),
    );
  }

  /**
   * Tell the API to forget the token, then drop it locally.
   *
   * Local state is cleared whether or not the call succeeds: someone
   * pressing "sign out" on a flaky connection must still end up signed out
   * on this machine.
   */
  signOut(): Observable<void> {
    // Signing out of a view only ends the view: the admin stays signed in as themselves.
    if (this.viewing()) {
      return this.endView();
    }
    const hadToken = this.session() !== null;
    this.session.set(null);
    safeRemove();
    // Whatever this account left on the device goes with it: the saved
    // fleet (positions), the history days and the map tiles viewed.
    clearFleetSnapshots();
    void clearDays();
    void clearTileCache().catch(() => undefined);
    return hadToken ? this.api.logout().pipe(catchError(() => of(void 0))) : of(void 0);
  }

  /**
   * Look in as another account: swap in the read-only session the API opened and set the admin's own
   * aside. Nothing about the view is written to localStorage, so it can never become the saved sign-in.
   */
  startView(response: { token: string; expires_at: string; user: User }): void {
    const admin = this.aside() ?? this.session();
    if (!admin) {
      return;
    }
    this.aside.set(admin);
    try {
      sessionStorage.setItem(ASIDE_KEY, 'view');
    } catch {
      /* the marker is only a convenience */
    }
    this.session.set(sessionFrom(response.token, response.expires_at, response.user));
  }

  /** Leave the view: end its server session and go back to the admin's own. */
  endView(): Observable<void> {
    const admin = this.aside();
    if (!admin) {
      return of(void 0);
    }
    const restore$ = () => {
      this.session.set(admin);
      this.aside.set(null);
      try {
        sessionStorage.removeItem(ASIDE_KEY);
      } catch {
        /* nothing to clean up */
      }
    };
    // The logout call carries the view token (still the current session), so it ends that session.
    return this.api.logout().pipe(
      catchError(() => of(void 0)),
      tap(restore$),
    );
  }

  /**
   * Confirm a restored token is still good, and refresh the cached account.
   *
   * Called at startup. A token in storage proves only that someone signed in
   * once -- the account may have been deactivated or had its devices changed
   * since, and the app should find that out before rendering a fleet.
   */
  verify(): Observable<boolean> {
    if (!this.session()) {
      return of(false);
    }
    return this.api.me().pipe(
      tap((user) => this.applyUser(user)),
      map(() => true),
      catchError((error: unknown) => {
        // Unreachable (a phone with no signal, the API restarting) or a
        // server error says nothing about the token, so keep the session:
        // the app opens on its saved fleet and map tiles, and the first
        // real 401 once the API answers signs out through the interceptor.
        // Only an actual refusal drops the session here.
        // Read structurally: ApiFailure and HttpErrorResponse both carry it,
        // and importing ApiFailure would loop back through the interceptor.
        const status = (error as { status?: unknown } | null)?.status;
        if (status === 0 || (typeof status === 'number' && status >= 500)) {
          return of(true);
        }
        this.session.set(null);
        safeRemove();
        clearFleetSnapshots();
        void clearDays();
        void clearTileCache().catch(() => undefined);
        return of(false);
      }),
    );
  }

  /** Refresh the cached account after an edit, without a new sign-in. */
  applyUser(user: User): void {
    const current = this.session();
    if (!current || current.userId !== user.id) {
      return;
    }
    this.start({
      ...current,
      // The server renews a session in use (14-day sliding term, at least 7 days
      // left after any request), so the cached expiry moves forward with it --
      // otherwise this tab would sign itself out at the original date.
      expiresAt: Math.max(current.expiresAt, Date.now() + SESSION_RENEWED_MS),
      username: user.username,
      fullName: user.full_name,
      role: user.role,
      scope: user.role === 'admin' ? 'all' : [...user.devices],
      geofences: canUseGeofences(user),
      driving: canUseDriving(user),
      engineHours: canUseEngineHours(user),
      halts: canUseHalts(user),
      disabledFeatures: [...(user.disabled_features ?? [])],
    });
  }

  /**
   * Narrow a list to what the signed-in role may see. Admin gets it back
   * untouched; a scoped user gets only their own devices. Screens call this
   * instead of filtering themselves, so no screen can forget to.
   */
  visible<T extends { device_id: string }>(items: readonly T[]): T[] {
    const scope = this.session()?.scope;
    // No session sees nothing: canSee() has always answered false here, and
    // falling through to "everything" would be a fail-open default.
    if (!scope) {
      return [];
    }
    if (scope === 'all') {
      return [...items];
    }
    const allowed = new Set(scope);
    return items.filter((item) => allowed.has(item.device_id));
  }

  canSee(deviceId: string): boolean {
    const scope = this.session()?.scope;
    if (!scope) {
      return false;
    }
    return scope === 'all' || scope.includes(deviceId);
  }

  private start(session: Session): void {
    this.session.set(session);
    // A view is never saved: only the admin's own session goes to storage.
    if (!this.viewing()) {
      safeWrite(session);
    }
  }
}

/** Unwraps an ApiFailure into a sentence worth showing. */
function messageFor(error: unknown): string {
  const failure = error as { message?: string; status?: number };
  if (failure?.status === 0) {
    return 'Cannot reach the API. Is the service running?';
  }
  return failure?.message || 'Could not sign in.';
}

function restore(): Session | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const session = JSON.parse(raw) as Session;
    if (!session?.token || !session.username || !session.role || isExpired(session)) {
      safeRemove();
      return null;
    }
    return session;
  } catch {
    // Private-browsing modes throw on localStorage access; a signed-out
    // dashboard is a better outcome than a blank screen.
    return null;
  }
}

function safeWrite(session: Session): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  } catch {
    /* session lives in memory for this tab only */
  }
}

function safeRemove(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* nothing to clean up */
  }
}

export type { DeviceScope };
