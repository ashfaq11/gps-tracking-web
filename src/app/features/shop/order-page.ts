import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { formatRupees, formatShortTimestamp } from '../../core/format';
import { Order, Product } from '../../core/models';
import { messageFor } from '../../core/tracking-store';
import { MatError, MatFormField, MatLabel } from '@angular/material/form-field';
import { MatInput } from '@angular/material/input';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';
import { Loading } from '../../shared/ui/loading';
import { OrderStatusBadge, OrderTimeline } from './order-status';
import { ErrorAlert } from '../../shared/ui/error-alert';
import { FormFocus } from '../../shared/ui/form-focus';

const PHONE = /^\+?[0-9][0-9 -]{6,18}$/;
const PINCODE = /^[0-9]{6}$/;
const MAX_QUANTITY = 10;

/**
 * Order a tracker: pick one on sale, give a delivery address, pay cash when
 * it arrives. Below, the account's own orders with their progress, and a
 * cancel button while an order is still only placed.
 *
 * Open to every signed-in account. Once an admin ships the order with the
 * tracker's IMEI, the tracker appears in this account by itself.
 */
@Component({
  selector: 'app-order-page',
  imports: [FormFocus, ErrorAlert, MatError, MatFormField, MatLabel, MatInput, FormsModule, RouterLink, TranslatePipe, Loading, OrderStatusBadge, OrderTimeline],
  templateUrl: './order-page.html',
  styleUrl: './order-page.css',
})
export class OrderPage {
  private readonly api = inject(ApiService);
  protected readonly auth = inject(AuthService);

  protected readonly rupees = formatRupees;
  protected readonly when = formatShortTimestamp;
  protected readonly maxQuantity = MAX_QUANTITY;

  protected readonly products = signal<Product[]>([]);
  protected readonly productsLoaded = signal(false);
  protected readonly orders = signal<Order[]>([]);
  protected readonly ordersLoaded = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly selectedId = signal<number | null>(null);
  protected readonly quantity = signal(1);
  protected readonly contactName = signal('');
  protected readonly phone = signal('');
  protected readonly address = signal('');
  protected readonly city = signal('');
  protected readonly state = signal('');
  protected readonly pincode = signal('');
  protected readonly notes = signal('');
  protected readonly placing = signal(false);
  protected readonly formError = signal<string | null>(null);
  /** The order just placed, for the thank-you line. */
  protected readonly placed = signal<Order | null>(null);

  protected readonly cancelling = signal<number | null>(null);
  protected readonly confirmingCancel = signal<number | null>(null);

  /** Only products on sale -- an admin's list also holds hidden ones. */
  protected readonly onSale = computed(() => this.products().filter((p) => p.active));
  protected readonly selected = computed(
    () => this.onSale().find((p) => p.id === this.selectedId()) ?? null,
  );
  protected readonly total = computed(() => (this.selected()?.price ?? 0) * this.quantity());

  protected readonly phoneValid = computed(() => PHONE.test(this.phone().trim()));
  protected readonly pincodeValid = computed(() => PINCODE.test(this.pincode().trim()));
  protected readonly canPlace = computed(
    () =>
      !!this.selected() &&
      !this.placing() &&
      this.contactName().trim().length > 0 &&
      this.phoneValid() &&
      this.address().trim().length >= 3 &&
      this.city().trim().length > 0 &&
      this.pincodeValid(),
  );

  constructor() {
    this.loadProducts();
    this.loadOrders();
    // Fill in what the account already knows; nothing is overwritten once
    // typed, since this answers before anyone has had time to type.
    this.api.me().subscribe({
      next: (user) => {
        if (!this.contactName()) {
          this.contactName.set(user.full_name ?? '');
        }
        if (!this.phone()) {
          this.phone.set(user.mobile ?? '');
        }
      },
      error: () => undefined,
    });
  }

  protected retry(): void {
    this.loadProducts();
    this.loadOrders();
  }

  protected loadProducts(): void {
    this.api.products().subscribe({
      next: (products) => {
        this.products.set(products);
        this.productsLoaded.set(true);
        const onSale = products.filter((p) => p.active);
        if (onSale.length === 1 && this.selectedId() === null) {
          this.selectedId.set(onSale[0].id);
        }
      },
      error: (error: unknown) => {
        this.productsLoaded.set(true);
        this.error.set(messageFor(error));
      },
    });
  }

  protected loadOrders(): void {
    this.api.orders().subscribe({
      next: (orders) => {
        // An admin's list holds everyone's; this page shows only their own.
        const mine = orders.filter((o) => o.user_id === this.auth.userId());
        this.orders.set(mine);
        // A repeat order most likely goes to the same place.
        const last = mine[0];
        if (last && !this.address() && !this.city() && !this.pincode()) {
          this.address.set(last.address);
          this.city.set(last.city);
          this.state.set(last.state ?? '');
          this.pincode.set(last.pincode);
        }
        this.ordersLoaded.set(true);
      },
      error: (error: unknown) => {
        this.ordersLoaded.set(true);
        this.error.set(messageFor(error));
      },
    });
  }

  protected choose(product: Product): void {
    this.selectedId.set(product.id);
    this.placed.set(null);
  }

  protected changeQuantity(by: number): void {
    this.quantity.update((q) => Math.min(MAX_QUANTITY, Math.max(1, q + by)));
  }

  protected place(): void {
    const product = this.selected();
    if (!product || !this.canPlace()) {
      return;
    }
    this.placing.set(true);
    this.formError.set(null);
    this.api
      .placeOrder({
        product_id: product.id,
        quantity: this.quantity(),
        contact_name: this.contactName().trim(),
        phone: this.phone().trim(),
        address: this.address().trim(),
        city: this.city().trim(),
        state: this.state().trim() || null,
        pincode: this.pincode().trim(),
        notes: this.notes().trim() || null,
      })
      .subscribe({
        next: (order) => {
          this.placing.set(false);
          this.placed.set(order);
          this.orders.update((list) => [order, ...list]);
          this.quantity.set(1);
          this.notes.set('');
        },
        error: (error: unknown) => {
          this.placing.set(false);
          this.formError.set(messageFor(error));
        },
      });
  }

  protected cancel(order: Order): void {
    if (this.confirmingCancel() !== order.id) {
      this.confirmingCancel.set(order.id);
      return;
    }
    this.confirmingCancel.set(null);
    this.cancelling.set(order.id);
    this.api.cancelOrder(order.id).subscribe({
      next: (updated) => {
        this.cancelling.set(null);
        this.orders.update((list) => list.map((o) => (o.id === updated.id ? updated : o)));
      },
      error: (error: unknown) => {
        this.cancelling.set(null);
        this.error.set(messageFor(error));
        this.loadOrders();
      },
    });
  }
}
