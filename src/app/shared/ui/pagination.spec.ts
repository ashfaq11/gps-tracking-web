import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { Pagination } from './pagination';

@Component({
  imports: [Pagination],
  template: `
    <app-pagination
      [page]="page()"
      [total]="total"
      [pageSize]="pageSize"
      (pageChange)="page.set($event)"
      (pageSizeChange)="pageSize = $event"
    />
  `,
})
class Host {
  readonly page = signal(2);
  total = 95;
  pageSize = 20;
}

describe('Pagination', () => {
  it('shows the current range and page count', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Showing 21–40 of 95');
    expect(el.textContent).toContain('Page 2 of 5');
  });

  it('moves between pages and disables the boundary buttons', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const buttons = [...el.querySelectorAll('button')];
    expect(buttons[0].disabled).toBe(false);
    expect(buttons[1].disabled).toBe(false);
    buttons[1].click();
    fixture.detectChanges();
    expect(fixture.componentInstance.page()).toBe(3);
    fixture.componentInstance.page.set(1);
    fixture.detectChanges();
    expect((el.querySelectorAll('button')[0] as HTMLButtonElement).disabled).toBe(true);
  });

  it('clamps stale page values when the filtered result count shrinks', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.page.set(9);
    fixture.componentInstance.total = 12;
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Showing 1–12 of 12');
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Page 1 of 1');
    expect((fixture.nativeElement.querySelectorAll('button')[0] as HTMLButtonElement).disabled).toBe(true);
    expect((fixture.nativeElement.querySelectorAll('button')[1] as HTMLButtonElement).disabled).toBe(true);
  });

  it('emits the selected page size', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const select = (fixture.nativeElement as HTMLElement).querySelector('select')!;
    select.value = '50';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(fixture.componentInstance.pageSize).toBe(50);
  });

  it('hides the control when the result set is empty', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.total = 0;
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('nav')).toBeNull();
  });
});
