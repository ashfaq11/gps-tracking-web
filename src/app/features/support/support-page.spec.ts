import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { of, throwError } from 'rxjs';

import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { DeviceNames } from '../../core/device-names.service';
import { SupportTicket, SupportTicketDetail } from '../../core/models';
import { SupportUnread } from '../../core/support-unread.service';
import { TrackingStore } from '../../core/tracking-store';
import { SupportPage } from './support-page';

const ticket = (over: Partial<SupportTicket> = {}): SupportTicket => ({
  id: 1, subject: 'Tracker not reporting', status: 'open', device_id: null, user_id: 7, user_name: 'ravi',
  created_at: '2026-11-22T05:00:00Z', updated_at: '2026-11-22T05:00:00Z', last_message_at: '2026-11-22T05:00:00Z',
  message_count: 1, last_message: 'My van tracker stopped', unread: false, ...over,
});
const detail = (over: Partial<SupportTicketDetail> = {}): SupportTicketDetail => ({
  ...ticket(), app_version: 'web',
  messages: [{ id: 1, author_id: 7, author_role: 'customer', author_name: 'ravi', body: 'My van tracker stopped', created_at: '2026-11-22T05:00:00Z' }],
  ...over,
});

function setup(api: Partial<ApiService>, isAdmin = false, query: Record<string, string> = {}) {
  const refresh = vi.fn();
  TestBed.configureTestingModule({
    providers: [
      { provide: ApiService, useValue: api },
      { provide: AuthService, useValue: { isAdmin: () => isAdmin, isReadOnly: () => false } },
      { provide: DeviceNames, useValue: { labelFor: (id: string) => id } },
      { provide: TrackingStore, useValue: { devices: () => [] } },
      { provide: SupportUnread, useValue: { refresh } },
      { provide: Router, useValue: { navigate: vi.fn() } },
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(query) } } },
    ],
  });
  const fixture = TestBed.createComponent(SupportPage);
  fixture.detectChanges();
  return { fixture, refresh };
}

describe('SupportPage', () => {
  it('lists the account\'s tickets with the unread dot and the preview', () => {
    const { fixture } = setup({ supportTickets: () => of([ticket({ unread: true }), ticket({ id: 2, status: 'closed' })]) });
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelectorAll('.row').length).toBe(2);
    expect(el.querySelectorAll('.dot.on').length).toBe(1);
    expect(el.textContent).toContain('My van tracker stopped');
  });

  it('shows the customer\'s name to an admin only', () => {
    const rows = of([ticket()]);
    expect(setup({ supportTickets: () => rows }, true).fixture.nativeElement.textContent).toContain('ravi ·');
    TestBed.resetTestingModule();
    expect(setup({ supportTickets: () => rows }, false).fixture.nativeElement.textContent).not.toContain('ravi ·');
  });

  it('opens a ticket from ?ticket= and refreshes the unread badge because reading clears it', () => {
    const { fixture, refresh } = setup({ supportTickets: () => of([]), supportTicket: () => of(detail()) }, false, { ticket: '1' });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.bubble').length).toBe(1);
    expect(refresh).toHaveBeenCalled();
  });

  it('sends a reply and reloads the thread', () => {
    const reply = vi.fn(() => of({ id: 2, author_id: 1, author_role: 'customer' as const, author_name: 'ravi', body: 'ok', created_at: '2026-11-22T06:00:00Z' }));
    const open = vi.fn(() => of(detail()));
    const { fixture } = setup({ supportTickets: () => of([]), supportTicket: open, replySupport: reply }, false, { ticket: '1' });
    fixture.detectChanges();
    const page = fixture.componentInstance as unknown as { replyText: string; sendReply(): void };
    page.replyText = '  Still broken  ';
    page.sendReply();
    expect(reply).toHaveBeenCalledWith(1, 'Still broken');
    expect(open).toHaveBeenCalledTimes(2); // opened, then reloaded after the reply
  });

  it('says so when the server has no support route', () => {
    const { fixture } = setup({ supportTickets: () => throwError(() => ({ status: 404 })) });
    expect(fixture.nativeElement.textContent).toContain('Support is not available on this server yet.');
  });
});
