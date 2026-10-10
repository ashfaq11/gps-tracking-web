import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';

import { ApiFailure } from '../../core/api-error.interceptor';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { Language } from '../../core/language.service';
import { Order, OrderCreate, Product } from '../../core/models';
import { OrderPage } from './order-page';

const NOW = '2026-10-10T05:00:00Z';

function product(id: number, price: number, active = true): Product {
  return { id, name: `Tracker ${id}`, description: null, price, active, created_at: NOW };
}

function order(id: number, overrides: Partial<Order> = {}): Order {
  return {
    id,
    user_id: 7,
    username: 'ravi',
    product_id: 1,
    product_name: 'Tracker 1',
    unit_price: 2499,
    quantity: 1,
    total: 2499,
    contact_name: 'Ravi',
    phone: '9845012345',
    address: '12, 4th Cross',
    city: 'Bengaluru',
    state: null,
    pincode: '560038',
    notes: null,
    payment_method: 'cod',
    status: 'placed',
    tracking: null,
    admin_note: null,
    device_ids: [],
    created_at: NOW,
    updated_at: NOW,
    events: [{ status: 'placed', note: null, changed_by: 'ravi', changed_at: NOW }],
    ...overrides,
  };
}

describe('Order page', () => {
  let placed: OrderCreate[];
  let cancelled: number[];

  async function setup(api: Partial<Record<string, unknown>> = {}) {
    placed = [];
    cancelled = [];
    const fakeApi = {
      products: () => of([product(1, 2499), product(2, 999, false)]),
      orders: () => of([order(3), order(4, { user_id: 99 })]),
      me: () => of({ full_name: 'Ravi Kumar', mobile: '+919845012345' }),
      placeOrder: (body: OrderCreate) => {
        placed.push(body);
        return of(order(10, { quantity: body.quantity, total: 2499 * body.quantity }));
      },
      cancelOrder: (id: number) => {
        cancelled.push(id);
        return of(order(id, { status: 'cancelled' }));
      },
      ...api,
    };
    await TestBed.configureTestingModule({
      imports: [OrderPage],
      providers: [
        provideRouter([]),
        { provide: ApiService, useValue: fakeApi },
        { provide: AuthService, useValue: { isAdmin: () => false, userId: () => 7 } },
        { provide: Language, useValue: { t: (key: string) => key, lang: () => 'en' } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(OrderPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  function type(fixture: { nativeElement: HTMLElement }, name: string, value: string) {
    const input = fixture.nativeElement.querySelector(`[name="${name}"]`) as
      HTMLInputElement | HTMLTextAreaElement;
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }

  function submitButton(fixture: { nativeElement: HTMLElement }): HTMLButtonElement {
    return fixture.nativeElement.querySelector('button[type="submit"]') as HTMLButtonElement;
  }

  it('offers only products on sale, picking the only one', async () => {
    const fixture = await setup();
    const cards = fixture.nativeElement.querySelectorAll('.product');
    expect(cards.length).toBe(1);
    expect(cards[0].textContent).toContain('Tracker 1');
    expect(cards[0].textContent).toContain('₹2,499');
    expect(cards[0].getAttribute('aria-checked')).toBe('true');
  });

  it('fills the contact from the account and shows only my orders', async () => {
    const fixture = await setup();
    const name = fixture.nativeElement.querySelector('[name="contactName"]') as HTMLInputElement;
    await fixture.whenStable();
    expect(name.value).toBe('Ravi Kumar');
    const orders = fixture.nativeElement.querySelectorAll('.order');
    expect(orders.length).toBe(1);
    expect(orders[0].textContent).toContain('#3');
  });

  it('places an order once the address is complete', async () => {
    const fixture = await setup({ orders: () => of([]) });
    expect(submitButton(fixture).disabled).toBe(true);

    (fixture.nativeElement.querySelector('[aria-label="shop.more"]') as HTMLButtonElement).click();
    type(fixture, 'address', '12, 4th Cross, Indiranagar');
    type(fixture, 'city', 'Bengaluru');
    type(fixture, 'pincode', '5600');
    fixture.detectChanges();
    expect(submitButton(fixture).disabled).toBe(true);
    expect(fixture.nativeElement.textContent).toContain('shop.field.pincodeBad');

    type(fixture, 'pincode', '560038');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.total').textContent).toContain('₹4,998');
    submitButton(fixture).click();
    fixture.detectChanges();

    expect(placed).toEqual([
      {
        product_id: 1,
        quantity: 2,
        contact_name: 'Ravi Kumar',
        phone: '+919845012345',
        address: '12, 4th Cross, Indiranagar',
        city: 'Bengaluru',
        state: null,
        pincode: '560038',
        notes: null,
      },
    ]);
    expect(fixture.nativeElement.textContent).toContain('shop.placed');
    expect(fixture.nativeElement.querySelectorAll('.order').length).toBe(1);
  });

  it('fills the address in from the last order', async () => {
    const fixture = await setup();
    await fixture.whenStable();
    const value = (name: string) =>
      (fixture.nativeElement.querySelector(`[name="${name}"]`) as HTMLInputElement).value;
    expect([value('address'), value('city'), value('pincode')]).toEqual([
      '12, 4th Cross',
      'Bengaluru',
      '560038',
    ]);
  });

  it('shows why an order was refused', async () => {
    const fixture = await setup({
      placeOrder: () => throwError(() => new ApiFailure('That product is not on sale', 404)),
    });
    type(fixture, 'address', '12, 4th Cross');
    type(fixture, 'city', 'Bengaluru');
    type(fixture, 'pincode', '560038');
    fixture.detectChanges();
    submitButton(fixture).click();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('That product is not on sale');
  });

  it('cancels a placed order on a second tap', async () => {
    const fixture = await setup();
    const cancel = () =>
      [...fixture.nativeElement.querySelectorAll('.order button')].find((b) =>
        (b as HTMLButtonElement).textContent?.includes('shop.cancel'),
      ) as HTMLButtonElement;
    cancel().click();
    fixture.detectChanges();
    expect(cancelled).toEqual([]);
    expect(cancel().textContent).toContain('shop.cancelConfirm');
    cancel().click();
    fixture.detectChanges();
    expect(cancelled).toEqual([3]);
    expect(fixture.nativeElement.querySelector('.order').textContent).toContain(
      'shop.status.cancelled',
    );
  });

  it('says when nothing is on sale', async () => {
    const fixture = await setup({ products: () => of([]) });
    expect(fixture.nativeElement.textContent).toContain('shop.noProducts');
    expect(fixture.nativeElement.querySelector('form')).toBeNull();
  });
});
