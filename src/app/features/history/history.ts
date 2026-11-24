import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { DISPLAY_TIMEZONE } from '../../core/format';
import { TrackingStore } from '../../core/tracking-store';
import { RelativeTimePipe } from '../../shared/pipes/relative-time.pipe';
import { Language } from '../../core/language.service';
import { Segmented, SegmentedOption } from '../../shared/ui/segmented';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { DeviceName } from '../../shared/ui/device-name';
import { MarkerPreview } from '../../shared/ui/marker-preview';
import { DeviceIcons } from '../../core/device-icons.service';
import { dayWindow, shiftDate, toDateInput } from '../geofence-report/day-window';
import { MAX_DAYS_BACK } from '../reports/report-window';
import { Loading } from '../../shared/ui/loading';
import { DayPicker } from '../../shared/ui/day-picker';


/**
 * Vehicle history: pick a day, pick a vehicle, watch where it went.
 *
 * The replay itself lives on the vehicle's page (map, play/pause, speed,
 * stops, distance) and always has; what was missing is a way in. Every
 * tracking app puts "History" or "Playback" in its menu, and here it was
 * only reachable by opening a vehicle and knowing that a row of range
 * buttons was the door. This page is that door: it hands the day to the
 * vehicle page as `?day=`, which opens on that day's route ready to play.
 */
@Component({
  selector: 'app-history',
  imports: [DayPicker, Segmented, Loading, RouterLink, TranslatePipe, RelativeTimePipe, DeviceName, MarkerPreview],
  templateUrl: './history.html',
  styleUrl: './history.css',
})
export class History {
  protected readonly store = inject(TrackingStore);
  protected readonly icons = inject(DeviceIcons);

  /** Today in the display zone (IST) -- the newest day there is. */
  protected readonly today = toDateInput(new Date(), DISPLAY_TIMEZONE);
  protected readonly yesterday = shiftDate(this.today, -1);
  protected readonly earliest = shiftDate(this.today, -MAX_DAYS_BACK);
  protected readonly day = signal(this.today);
  private readonly language = inject(Language);
  /** Today / Yesterday; a day picked in the calendar selects neither. */
  protected readonly periods = computed<SegmentedOption[]>(() => [
    { value: this.today, label: this.language.t('report.period.today') },
    { value: this.yesterday, label: this.language.t('report.period.yesterday') },
  ]);

  protected readonly vehicles = computed(() =>
    [...this.store.fleet()].sort((a, b) =>
      (b.device.last_seen ?? '').localeCompare(a.device.last_seen ?? ''),
    ),
  );

  constructor() {
    this.store.refreshIfStale();
  }

  /** A typed date is only taken once it is a real day inside the range. */
  protected pick(value: string): void {
    if (dayWindow(value) && value >= this.earliest && value <= this.today) {
      this.day.set(value);
    }
  }
}
