import { TestBed } from '@angular/core/testing';

import { AlertSound } from './alert-sound.service';

describe('AlertSound', () => {
  let plays: { src: string; volume: number; muted: boolean }[];

  beforeEach(() => {
    plays = [];
    localStorage.removeItem('gps.alertSound');
    class FakeAudio {
      volume = 0.3;
      muted = false;
      currentTime = 5;
      preload = '';
      constructor(readonly src: string) {}
      play(): Promise<void> {
        plays.push({ src: this.src, volume: this.volume, muted: this.muted });
        return Promise.resolve();
      }
      pause(): void {}
    }
    vi.stubGlobal('Audio', FakeAudio);
    vi.useFakeTimers();
    TestBed.resetTestingModule();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    localStorage.removeItem('gps.alertSound');
  });

  it('is on by default and plays the alarm at full volume', () => {
    const sound = TestBed.inject(AlertSound);
    expect(sound.enabled()).toBe(true);
    sound.play();
    expect(plays).toEqual([{ src: '/sounds/alert.wav', volume: 1, muted: false }]);
  });

  it('sounds once for a burst of alerts', () => {
    const sound = TestBed.inject(AlertSound);
    sound.play();
    sound.play();
    sound.play();
    expect(plays.length).toBe(1);
    vi.advanceTimersByTime(2600);
    sound.play();
    expect(plays.length).toBe(2);
  });

  it('stays quiet when switched off, and remembers it', () => {
    const sound = TestBed.inject(AlertSound);
    sound.setEnabled(false);
    sound.play();
    expect(plays).toEqual([]);
    expect(localStorage.getItem('gps.alertSound')).toBe('off');

    TestBed.resetTestingModule();
    expect(TestBed.inject(AlertSound).enabled()).toBe(false);
  });

  it('plays the test sound even while switched off', () => {
    const sound = TestBed.inject(AlertSound);
    sound.setEnabled(false);
    sound.test();
    expect(plays.length).toBe(1);
  });
});
