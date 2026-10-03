import { Component, inject, output } from '@angular/core';

import { AlertCenter, AlertEntry } from '../../core/alert-center.service';
import { formatAlertTime } from '../../core/format';
import { VehicleNotifications } from '../../core/vehicle-notifications.service';
import { TranslatePipe } from '../pipes/translate.pipe';

/**
 * The notification panel behind the bell: what the app has announced, each
 * with its time, and -- when the phone or browser is not showing alerts --
 * a warning that says so, with the button that fixes it.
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
  protected readonly formatAlertTime = formatAlertTime;

  readonly closed = output<void>();
  readonly opened = output<AlertEntry>();
}
