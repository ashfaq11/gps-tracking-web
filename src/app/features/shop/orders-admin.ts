import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { ApiService } from '../../core/api.service';
import { formatRupees, formatShortTimestamp } from '../../core/format';
import { Order, OrderStatus, OrderUpdate, Product } from '../../core/models';
import { messageFor } from '../../core/tracking-store';
import { Segmented, SegmentedOption } from '../../shared/ui/segmented';
import { Language } from '../../core/language.service';
import { MatFormField, MatLabel } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { Loading } from '../../shared/ui/loading';
import { Pagination } from '../../shared/ui/pagination';
import { OrderStatusBadge, OrderTimeline } from './order-status';
import { ErrorAlert } from '../../shared/ui/error-alert';
import { Notice } from '../../core/notice.service';
import { FormFocus } from '../../shared/ui/form-focus';

export const ORDER_STATUSES: OrderStatus[] = [
  'placed',
  'confirmed',
  'shipped',
  'delivered',
  'cancelled',
];
const FINAL: ReadonlySet<OrderStatus> = new Set(['delivered', 'cancelled']);
const IMEI = /^\d{8,20}$/;

/** One order's edit form, open at a time. */
interface Draft {
  status: OrderStatus;
  note: string;
  tracking: string;
  adminNote: string;
  imeis: string;
}

/** Split a typed list of IMEIs on commas, spaces or new lines. */
export function parseImeis(text: string): string[] {
  return [...new Set(text.split(/[\s,;]+/).filter(Boolean))];
}

/**
 * Admin: the shop's products and every customer's orders.
 *
 * Products are added, repriced, and hidden (never deleted -- orders refer
 * to them). An order is moved placed -> confirmed -> shipped -> delivered,
 * or cancelled; delivered and cancelled are final. Entering the IMEIs of
 * the trackers sent on a shipped or delivered order adds them to the
 * customer's account -- the API refuses one already owned by someone else.
 */
@Component({
  selector: 'app-orders-admin',
  imports: [FormFocus, ErrorAlert, MatFormField, MatLabel, MatInput, Segmented, FormsModule, TranslatePipe, Loading, Pagination, OrderStatusBadge, OrderTimeline],
  templateUrl: './orders-admin.html',
  styleUrl: './orders-admin.css',
})
export class OrdersAdmin {
  private readonly api = inject(ApiService);
  private readonly notice = inject(Notice);
  private readonly language = inject(Language);

  protected readonly rupees = formatRupees;
  protected readonly when = formatShortTimestamp;
  protected readonly statuses = ORDER_STATUSES;

  protected readonly error = signal<string | null>(null);

  // --- products ---
  protected readonly products = signal<Product[]>([]);
  protected readonly productsPage = signal(1);
  protected readonly productsPageSize = signal(20);
  protected readonly productsLoaded = signal(false);
  protected readonly newName = signal('');
  protected readonly newPrice = signal<number | null>(null);
  protected readonly newDescription = signal('');
  protected readonly savingProduct = signal(false);
  /** The product being edited, and its draft values. */
  protected readonly editingProduct = signal<number | null>(null);
  protected readonly editName = signal('');
  protected readonly editPrice = signal<number | null>(null);
  protected readonly editDescription = signal('');

  protected readonly canAdd = computed(
    () => this.newName().trim().length > 0 && (this.newPrice() ?? -1) >= 0 && !this.savingProduct(),
  );

  // --- orders ---
  protected readonly orders = signal<Order[]>([]);
  protected readonly ordersLoaded = signal(false);
  protected readonly filter = signal<OrderStatus | 'all'>('all');
  protected readonly ordersPage = signal(1);
  protected readonly ordersPageSize = signal(20);
  protected readonly openOrder = signal<number | null>(null);
  protected readonly draft = signal<Draft | null>(null);
  protected readonly savingOrder = signal(false);
  protected readonly orderError = signal<string | null>(null);

  protected readonly counts = computed(() => {
    const counts: Record<string, number> = { all: this.orders().length };
    for (const order of this.orders()) {
      counts[order.status] = (counts[order.status] ?? 0) + 1;
    }
    return counts;
  });

  /** All, then one choice per order status, each with how many orders it holds. */
  protected readonly filterOptions = computed<SegmentedOption[]>(() => [
    { value: 'all', label: this.language.t('shop.admin.all'), count: this.counts()['all'] },
    ...this.statuses.map((status) => ({
      value: status,
      label: this.language.t('shop.status.' + status),
      count: this.counts()[status] ?? 0,
    })),
  ]);

  protected readonly shown = computed(() => {
    const filter = this.filter();
    return filter === 'all' ? this.orders() : this.orders().filter((o) => o.status === filter);
  });
  protected readonly pageOrders = computed(() => {
    const pages = Math.max(1, Math.ceil(this.shown().length / this.ordersPageSize()));
    const page = Math.min(this.ordersPage(), pages);
    const start = (page - 1) * this.ordersPageSize();
    return this.shown().slice(start, start + this.ordersPageSize());
  });
  protected readonly pageProducts = computed(() => {
    const pages = Math.max(1, Math.ceil(this.products().length / this.productsPageSize()));
    const page = Math.min(this.productsPage(), pages);
    const start = (page - 1) * this.productsPageSize();
    return this.products().slice(start, start + this.productsPageSize());
  });

  protected setOrderFilter(filter: OrderStatus | 'all'): void {
    this.filter.set(filter);
    this.ordersPage.set(1);
  }
  protected goToOrdersPage(page: number): void {
    const pages = Math.max(1, Math.ceil(this.shown().length / this.ordersPageSize()));
    this.ordersPage.set(Math.min(Math.max(1, page), pages));
  }
  protected setOrdersPageSize(size: number): void {
    this.ordersPageSize.set(size);
    this.ordersPage.set(1);
  }
  protected goToProductsPage(page: number): void {
    const pages = Math.max(1, Math.ceil(this.products().length / this.productsPageSize()));
    this.productsPage.set(Math.min(Math.max(1, page), pages));
  }
  protected setProductsPageSize(size: number): void {
    this.productsPageSize.set(size);
    this.productsPage.set(1);
  }

  protected readonly draftImeisBad = computed(() => {
    const draft = this.draft();
    return draft ? parseImeis(draft.imeis).filter((id) => !IMEI.test(id)) : [];
  });

  constructor() {
    this.loadProducts();
    this.loadOrders();
  }

  protected loadProducts(): void {
    this.productsPage.set(1);
    this.api.products().subscribe({
      next: (products) => {
        this.products.set(products);
        this.productsLoaded.set(true);
      },
      error: (error: unknown) => {
        this.productsLoaded.set(true);
        this.error.set(messageFor(error));
      },
    });
  }

  protected loadOrders(): void {
    this.ordersPage.set(1);
    this.api.orders().subscribe({
      next: (orders) => {
        this.orders.set(orders);
        this.ordersLoaded.set(true);
      },
      error: (error: unknown) => {
        this.ordersLoaded.set(true);
        this.error.set(messageFor(error));
      },
    });
  }

  protected refresh(): void {
    this.loadProducts();
    this.loadOrders();
  }

  // --- products ---

  protected addProduct(): void {
    if (!this.canAdd()) {
      return;
    }
    this.savingProduct.set(true);
    this.api
      .createProduct({
        name: this.newName().trim(),
        price: Number(this.newPrice()),
        description: this.newDescription().trim() || null,
      })
      .subscribe({
        next: (product) => {
          this.savingProduct.set(false);
          this.products.update((list) => [...list, product].sort((a, b) => a.price - b.price));
          this.newName.set('');
          this.newPrice.set(null);
          this.newDescription.set('');
          this.notice.saved();
        },
        error: (error: unknown) => {
          this.savingProduct.set(false);
          this.error.set(messageFor(error));
          this.notice.failed(messageFor(error));
        },
      });
  }

  protected editProduct(product: Product): void {
    this.editingProduct.set(product.id);
    this.editName.set(product.name);
    this.editPrice.set(product.price);
    this.editDescription.set(product.description ?? '');
  }

  protected saveProduct(product: Product): void {
    const name = this.editName().trim();
    const price = Number(this.editPrice());
    if (!name || !(price >= 0)) {
      return;
    }
    this.patchProduct(product.id, {
      name,
      price,
      description: this.editDescription().trim() || null,
    });
  }

  protected toggleActive(product: Product): void {
    this.patchProduct(product.id, { active: !product.active });
  }

  private patchProduct(id: number, body: Partial<Product>): void {
    this.savingProduct.set(true);
    this.api.updateProduct(id, body).subscribe({
      next: (updated) => {
        this.savingProduct.set(false);
        this.editingProduct.set(null);
        this.products.update((list) =>
          list.map((p) => (p.id === updated.id ? updated : p)).sort((a, b) => a.price - b.price),
        );
        this.notice.saved();
      },
      error: (error: unknown) => {
        this.savingProduct.set(false);
        this.error.set(messageFor(error));
        this.notice.failed(messageFor(error));
      },
    });
  }

  // --- orders ---

  protected toggleOrder(order: Order): void {
    if (this.openOrder() === order.id) {
      this.openOrder.set(null);
      this.draft.set(null);
      return;
    }
    this.openOrder.set(order.id);
    this.orderError.set(null);
    this.draft.set({
      status: order.status,
      note: '',
      tracking: order.tracking ?? '',
      adminNote: order.admin_note ?? '',
      imeis: order.device_ids.join(', '),
    });
  }

  protected updateDraft(patch: Partial<Draft>): void {
    this.draft.update((d) => (d ? { ...d, ...patch } : d));
  }

  /** "Bengaluru, Karnataka", or just the city when no state was given. */
  protected cityLine(order: Order): string {
    return order.state ? `${order.city}, ${order.state}` : order.city;
  }

  /** Statuses an order can move to from where it is; a final one stays. */
  protected statusOptions(order: Order): OrderStatus[] {
    return FINAL.has(order.status) ? [order.status] : ORDER_STATUSES;
  }

  protected saveOrder(order: Order): void {
    const draft = this.draft();
    if (!draft || this.savingOrder() || this.draftImeisBad().length) {
      return;
    }
    const body: OrderUpdate = {};
    if (draft.status !== order.status) {
      body.status = draft.status;
      body.note = draft.note.trim() || null;
    }
    if (draft.tracking.trim() !== (order.tracking ?? '')) {
      body.tracking = draft.tracking.trim() || null;
    }
    if (draft.adminNote.trim() !== (order.admin_note ?? '')) {
      body.admin_note = draft.adminNote.trim() || null;
    }
    const imeis = parseImeis(draft.imeis);
    if (imeis.join(',') !== order.device_ids.join(',')) {
      body.device_ids = imeis;
    }
    if (!Object.keys(body).length) {
      this.toggleOrder(order);
      return;
    }
    this.savingOrder.set(true);
    this.orderError.set(null);
    this.api.updateOrder(order.id, body).subscribe({
      next: (updated) => {
        this.savingOrder.set(false);
        this.orders.update((list) => list.map((o) => (o.id === updated.id ? updated : o)));
        this.openOrder.set(null);
        this.draft.set(null);
        this.notice.saved();
      },
      error: (error: unknown) => {
        this.savingOrder.set(false);
        this.orderError.set(messageFor(error));
      },
    });
  }
}
