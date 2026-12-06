import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';

import { ApiService } from '../../core/api.service';
import { GatewayHealth, SystemHealth } from '../../core/models';
import { SystemHealthPage } from './system-health';

const BASE: SystemHealth = {
  db_bytes: 1000,
  last_fix_at: new Date().toISOString(),
  fixes_last_hour: 10,
  trackers_reporting: 2,
  trackers_known: 2,
  total_fixes: 100,
  backup_at: null,
  backup_bytes: null,
  backup_count: 0,
  errors_this_week: 0,
  uptime_seconds: 60,
  checked_at: new Date().toISOString(),
};

function gateway(over: Partial<GatewayHealth>): GatewayHealth {
  const now = new Date().toISOString();
  return {
    running: true,
    started_at: new Date(Date.now() - 2 * 3600_000).toISOString(),
    updated_at: now,
    connected: 4,
    packets_per_min: 12,
    packets_total: 900,
    last_packet_at: now,
    ...over,
  };
}

describe('SystemHealthPage gateway rows', () => {
  function rowsFor(health: SystemHealth) {
    TestBed.configureTestingModule({
      providers: [
        {
          provide: ApiService,
          useValue: {
            systemHealth: () => of(health),
            systemUsage: () => of({ day: '', accounts: [] }),
            systemSlow: () => of({ since: '', slow_ms: 0, routes: [] }),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(SystemHealthPage);
    fixture.detectChanges();
    return [...(fixture.nativeElement as HTMLElement).querySelectorAll('dl.health > div')].map((r) => ({
      text: r.textContent ?? '',
      bad: r.classList.contains('bad'),
    }));
  }

  it('shows a running gateway with its trackers and uptime', () => {
    const rows = rowsFor({ ...BASE, gateway: gateway({}) });
    expect(rows[0].text).toContain('Running');
    expect(rows[0].bad).toBe(false);
    expect(rows[1].text).toContain('4 · 12');
    expect(rows[2].text).toContain('2h');
  });

  it('flags a gateway that stopped reporting', () => {
    const rows = rowsFor({
      ...BASE,
      gateway: gateway({ running: false, updated_at: new Date(Date.now() - 10 * 60_000).toISOString() }),
    });
    expect(rows[0].text).toContain('Not running');
    expect(rows[0].bad).toBe(true);
  });

  it('shows a dash when no gateway has reported yet', () => {
    const rows = rowsFor({ ...BASE, gateway: null });
    expect(rows[0].text).toContain('--');
    expect(rows[0].bad).toBe(false);
  });

  it('shows the recorded maintenance timestamp when the backup directory is not visible', () => {
    const maintenanceAt = new Date(Date.now() - 4 * 60 * 60_000).toISOString();
    const rows = rowsFor({ ...BASE, maintenance_at: maintenanceAt, maintenance_backup_ok: true });
    const backup = rows.find((row) => row.text.includes('Last backup'));
    expect(backup?.text).toContain('Backup completed');
    expect(backup?.text).not.toContain('--');
    expect(backup?.bad).toBe(false);
  });

  it('marks a failed maintenance backup as unhealthy without local backup metadata', () => {
    const maintenanceAt = new Date(Date.now() - 2 * 60 * 60_000).toISOString();
    const rows = rowsFor({ ...BASE, maintenance_at: maintenanceAt, maintenance_backup_ok: false });
    const backup = rows.find((row) => row.text.includes('Last backup'));
    expect(backup?.text).toContain('Backup failed');
    expect(backup?.bad).toBe(true);
  });
});
