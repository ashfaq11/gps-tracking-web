import { Injectable, signal } from '@angular/core';

const STORAGE_KEY = 'gps.alertSound';
const SOUND_URL = '/sounds/alert.wav';
/** A batch of alerts (several vehicles at once) sounds once, not once each. */
const MIN_GAP_MS = 2500;

/**
 * The short alert tone played inside the app whenever an alert pops up --
 * ignition, start/stop or geofence -- on the website and in the Android
 * and iOS apps alike. On by default; switched off in Settings.
 *
 * The sound (public/sounds/alert.wav) is this app's own tone -- the closing
 * chord of the old alarm, on its own (no siren), made by
 * scripts/make-alert-tone.py -- limited to near full scale and played at
 * full volume, so it is as loud as the device's media volume allows. The Android app's tray notifications use the same
 * file (res/raw/vehicle_alert.wav) through their own channel.
 *
 * Browsers only let a page play sound after someone has interacted with
 * it; the first tap or key press primes the player so later alerts are
 * heard. The native apps' WebViews allow it outright.
 */
@Injectable({ providedIn: 'root' })
export class AlertSound {
  readonly enabled = signal(readEnabled());

  private audio: HTMLAudioElement | null = null;
  private lastPlayed = 0;

  constructor() {
    if (typeof document === 'undefined') {
      return;
    }
    const prime = () => {
      document.removeEventListener('pointerdown', prime, true);
      document.removeEventListener('keydown', prime, true);
      const audio = this.player();
      if (!audio) {
        return;
      }
      // Safari unlocks an element only by playing it inside a gesture.
      audio.muted = true;
      void safePlay(audio)
        .then(() => {
          audio.pause();
          audio.currentTime = 0;
        })
        .finally(() => (audio.muted = false));
    };
    document.addEventListener('pointerdown', prime, true);
    document.addEventListener('keydown', prime, true);
  }

  setEnabled(on: boolean): void {
    this.enabled.set(on);
    try {
      localStorage.setItem(STORAGE_KEY, on ? 'on' : 'off');
    } catch {
      /* Private mode: the choice lasts this visit only. */
    }
  }

  /** Sound the alarm, unless switched off or it just sounded. */
  play(): void {
    if (!this.enabled()) {
      return;
    }
    const now = Date.now();
    if (now - this.lastPlayed < MIN_GAP_MS) {
      return;
    }
    this.lastPlayed = now;
    this.sound();
  }

  /** Settings' "Play test sound" -- plays even while switched off. */
  test(): void {
    this.lastPlayed = Date.now();
    this.sound();
  }

  private sound(): void {
    const audio = this.player();
    if (!audio) {
      return;
    }
    audio.muted = false;
    audio.volume = 1;
    audio.currentTime = 0;
    void safePlay(audio);
  }

  private player(): HTMLAudioElement | null {
    if (this.audio === null && typeof Audio !== 'undefined') {
      this.audio = new Audio(SOUND_URL);
      this.audio.preload = 'auto';
    }
    return this.audio;
  }
}

function readEnabled(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== 'off';
  } catch {
    return true;
  }
}

/** play(), never rejecting or throwing: blocked until the first
 * interaction, no audio output, or an engine whose play() is not a promise. */
function safePlay(audio: HTMLAudioElement): Promise<void> {
  try {
    return Promise.resolve(audio.play()).catch(() => undefined);
  } catch {
    return Promise.resolve();
  }
}
