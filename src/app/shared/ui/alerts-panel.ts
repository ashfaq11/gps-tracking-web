import { Component, computed, inject, output } from '@angular/core';

import { AlertCenter } from '../../core/alert-center.service';
import { describeAlert } from '../../core/alert-text';
import { DeviceNames } from '../../core/device-names.service';
import { formatAlertTime, parseTime } from '../../core/format';
import { Language } from '../../core/language.service';
import { ServerAlert } from '../../core/models';
import { VehicleNotifications } from '../../core/vehicle-notifications.service';
import { TranslatePipe } from '../pipes/translate.pipe';

/**
 * The notification panel behind the bell: the newest alerts from the
 * server's history, each with its time, a link to all of it, and -- when
 * the phone or browser is not showing alerts -- a warning that says so,
 * with the button that fixes it. There is no clear: the history is kept.
 *
 * Opening, closing and navigating stay with the shell, which owns the Back
 * gesture and the router; this only says what was tapped.
 */
@Component({
  selector: 'app-alerts-panel',
  imports: [TranslatePipe],
  templateUrl: './alerts-panel.html',
  styleUrl: './alerts-panel.css',
  host: { '(document:keydown.escape)': 'closed.emit()' },
})
export class AlertsPanel {
  protected readonly alerts = inject(AlertCenter);
  protected readonly notifications = inject(VehicleNotifications);
  private readonly names = inject(DeviceNames);
  private readonly language = inject(Language);
  protected readonly formatAlertTime = formatAlertTime;

  /** The newest alerts, worded, with whether this account has read them. */
  protected readonly rows = computed(() =>
    this.alerts.latest().map((alert) => ({
      alert,
      view: describeAlert(alert, this.names.labelFor(alert.device_id), (key, params) =>
        this.language.t(key, params),
      ),
      at: parseTime(alert.occurred_at) ?? 0,
      read: alert.id <= this.alerts.seen(),
    })),
  );

  readonly closed = output<void>();
  readonly opened = output<ServerAlert>();
  readonly history = output<void>();
}
