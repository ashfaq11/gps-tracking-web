import { Injectable, effect, inject, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { firstValueFrom } from 'rxjs';

import { ApiService } from './api.service';
import { AuthService } from './auth.service';

/**
 * Whether Ask AI is offered: only in the web dashboard (not the phone builds),
 * and only while an admin has saved a Gemini key on the server.
 */
@Injectable({ providedIn: 'root' })
export class AiStore {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);

  readonly enabled = signal(false);

  constructor() {
    effect(() => {
      if (this.auth.username()) {
        void this.load();
      } else {
        this.enabled.set(false);
      }
    });
  }

  async load(): Promise<void> {
    if (Capacitor.isNativePlatform()) {
      return;
    }
    try {
      this.enabled.set((await firstValueFrom(this.api.aiStatus())).enabled);
    } catch {
      this.enabled.set(false);
    }
  }

  /** Admin only. Resolves to whether a key is now saved. */
  async saveKey(key: string): Promise<boolean> {
    const status = await firstValueFrom(this.api.setGeminiKey(key));
    this.enabled.set(status.enabled && !Capacitor.isNativePlatform());
    return status.enabled;
  }
}
