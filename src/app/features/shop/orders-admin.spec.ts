import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';

import { ApiFailure } from '../../core/api-error.interceptor';
import { ApiService } from '../../core/api.service';
import { Language } from '../../core/language.service';
import { Order, OrderUpdate, Product, ProductIn } from '../../core/models';
import { OrdersAdmin, parseImeis } from './orders-admin';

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

describe('parseImeis', () => {
  it('splits on commas, spaces and new lines, once each', () => {
    expect(parseImeis('111111111, 222222222\n333333333 111111111')).toEqual([
      '111111111',
      '222222222',
      '333333333',
    ]);
    expect(parseImeis('  ')).toEqual([]);
  });
});

describe('Orders admin page', () => {
  let updates: [number, OrderUpdate][];
  let created: ProductIn[];
  let patched: [number, Partial<ProductIn>][];

  async function setup(api: Partial<Record<string, unknown>> = {}) {
    updates = [];
    created = [];
    patched = [];
    const fakeApi = {
      products: () => of([product(1, 2499), product(2, 999, false)]),
      orders: () =>
        of([order(5), order(4, { status: 'shipped' }), order(3, { status: 'delivered' })]),
      updateOrder: (id: number, body: OrderUpdate) => {
        updates.push([id, body]);
        return of(
          order(id, { status: body.status ?? 'placed', device_ids: body.device_ids ?? [] }),
        );
      },
      createProduct: (body: ProductIn) => {
        created.push(body);
        return of({ ...product(9, body.price), name: body.name });
      },
      updateProduct: (id: number, body: Partial<ProductIn>) => {
        patched.push([id, body]);
        return of({ ...product(id, 2499), ...body });
      },
      ...api,
    };
    await TestBed.configureTestingModule({
      imports: [OrdersAdmin],
      providers: [
        { provide: ApiService, useValue: fakeApi },
        { provide: Language, useValue: { t: (key: string) => key, lang: () => 'en' } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(OrdersAdmin);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  /** Open an order's panel and let ngModel write the draft in first. */
  async function open(
    fixture: { nativeElement: HTMLElement; detectChanges(): void; whenStable(): Promise<unknown> },
    index = 0,
  ) {
    (fixture.nativeElement.querySelectorAll('.order-row')[index] as HTMLButtonElement).click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function el(fixture: { nativeElement: HTMLElement }, selector: string) {
    return fixture.nativeElement.querySelector(selector) as HTMLInputElement;
  }

  function type(fixture: { nativeElement: HTMLElement }, name: string, value: string) {
    const input = el(fixture, `[name="${name}"]`);
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }

  it('filters orders by status, with counts', async () => {
    const fixture = await setup();
    expect(fixture.nativeElement.querySelectorAll('.order').length).toBe(3);
    const shipped = [...fixture.nativeElement.querySelectorAll('.filters button')].find((b) =>
      (b as HTMLElement).textContent?.includes('shop.status.shipped'),
    ) as HTMLButtonElement;
    expect(shipped.textContent).toContain('1');
    shipped.click();
    fixture.detectChanges();
    const rows = fixture.nativeElement.querySelectorAll('.order');
    expect(rows.length).toBe(1);
    expect(rows[0].textContent).toContain('#4');
  });

  it('ships an order with the IMEIs sent', async () => {
    const fixture = await setup();
    await open(fixture);
    const select = el(fixture, 'select[name="status"]') as unknown as HTMLSelectElement;
    select.value = 'shipped';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    type(fixture, 'note', 'Sent by DTDC');
    type(fixture, 'tracking', 'D123456');
    type(fixture, 'imeis', '868120303372449, 868120303370000');
    fixture.detectChanges();
    (
      fixture.nativeElement.querySelector('.edit button[type="submit"]') as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    expect(updates).toEqual([
      [
        5,
        {
          status: 'shipped',
          note: 'Sent by DTDC',
          tracking: 'D123456',
          device_ids: ['868120303372449', '868120303370000'],
        },
      ],
    ]);
    expect(fixture.nativeElement.querySelector('.details')).toBeNull();
  });

  it('will not save an IMEI that is not digits', async () => {
    const fixture = await setup();
    await open(fixture);
    type(fixture, 'imeis', '86812-abc');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('shop.admin.imeisBad');
    const save = fixture.nativeElement.querySelector(
      '.edit button[type="submit"]',
    ) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
  });

  it('shows the API refusing an IMEI owned by someone else', async () => {
    const fixture = await setup({
      updateOrder: () =>
        throwError(
          () => new ApiFailure('868120303372449 is already registered to another account.', 409),
        ),
    });
    await open(fixture);
    type(fixture, 'imeis', '868120303372449');
    fixture.detectChanges();
    (
      fixture.nativeElement.querySelector('.edit button[type="submit"]') as HTMLButtonElement
    ).click();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('already registered to another account');
    expect(fixture.nativeElement.querySelector('.details')).not.toBeNull();
  });

  it('offers no other status for a delivered order', async () => {
    const fixture = await setup();
    await open(fixture, 2);
    const options = fixture.nativeElement.querySelectorAll('select[name="status"] option');
    expect([...options].map((o) => (o as HTMLOptionElement).value)).toEqual(['delivered']);
  });

  it('adds a product and hides one', async () => {
    const fixture = await setup();
    type(fixture, 'newName', 'GT06 with relay');
    type(fixture, 'newPrice', '2999');
    fixture.detectChanges();
    (
      fixture.nativeElement.querySelector('form.add button[type="submit"]') as HTMLButtonElement
    ).click();
    fixture.detectChanges();
    expect(created).toEqual([{ name: 'GT06 with relay', price: 2999, description: null }]);

    const hide = [...fixture.nativeElement.querySelectorAll('td.actions button')].find((b) =>
      (b as HTMLElement).textContent?.includes('shop.admin.hide'),
    ) as HTMLButtonElement;
    hide.click();
    fixture.detectChanges();
    expect(patched).toEqual([[1, { active: false }]]);
  });
});
