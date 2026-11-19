import { Feature, User } from './models';

/**
 * Who is signed in, and what they are allowed to see.
 *
 * Roles and scope both come from the API now -- this is a cache of what
 * `/auth/login` returned, not the source of truth. The API re-checks the
 * account on every request, so a session here that has gone stale (the
 * account was deactivated, its devices changed) fails at the next call
 * rather than granting anything.
 */
export type Role = 'admin' | 'user' | 'viewer';

/** 'all' is admin's reach; an array scopes a user to named devices. */
export type DeviceScope = 'all' | readonly string[];

export interface Session {
  token: string;
  userId: number;
  username: string;
  /** Set at signup or in Settings; null until someone bothers to fill it
   * in, so callers fall back to username themselves. */
  fullName: string | null;
  role: Role;
  scope: DeviceScope;
  /** May use geofences and their report: an admin, or an account an admin
   * switched them on for. Missing from a session saved before the switch
   * existed -- read as off until the startup refresh (`verify`) fills it. */
  geofences?: boolean;
  /** The same for the driving report and the engine-hours report. */
  driving?: boolean;
  engineHours?: boolean;
  halts?: boolean;
  /** Everyday features an admin switched off for this account. */
  disabledFeatures?: Feature[];
  /** Epoch ms, from the API's own expiry. */
  expiresAt: number;
}

export function isExpired(session: Session, now = Date.now()): boolean {
  return session.expiresAt <= now;
}

/** Build a session from a sign-in response. */
export function sessionFrom(token: string, expiresAt: string, user: User): Session {
  return {
    token,
    userId: user.id,
    username: user.username,
    fullName: user.full_name,
    role: user.role,
    // An admin has no device rows precisely because it sees everything.
    scope: user.role === 'admin' ? 'all' : [...user.devices],
    geofences: canUseGeofences(user),
    driving: canUseDriving(user),
    engineHours: canUseEngineHours(user),
    halts: canUseHalts(user),
    disabledFeatures: [...(user.disabled_features ?? [])],
    expiresAt: Date.parse(expiresAt),
  };
}

/** Geofences are switched on per account by an admin; an admin always has them. */
export function canUseGeofences(user: User): boolean {
  return user.role === 'admin' || user.geofence_enabled === true;
}

/** The driving report is switched on per account by an admin; an admin always has it. */
export function canUseDriving(user: User): boolean {
  return user.role === 'admin' || user.driving_enabled === true;
}

/** The engine-hours report is switched on per account by an admin; an admin always has it. */
export function canUseEngineHours(user: User): boolean {
  return user.role === 'admin' || user.engine_hours_enabled === true;
}

/** The halts report is switched on per account by an admin; an admin always has it. */
export function canUseHalts(user: User): boolean {
  return user.role === 'admin' || user.halts_enabled === true;
}

/** An everyday feature: on unless an admin switched it off for the account (admins always have all). */
export function hasFeature(user: Pick<User, 'role' | 'disabled_features'>, name: Feature): boolean {
  return user.role === 'admin' || !(user.disabled_features ?? []).includes(name);
}
