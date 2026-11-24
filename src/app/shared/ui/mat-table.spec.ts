import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { MAT_TABLE } from './mat-table';

interface Row {
  id: number;
  name: string;
}

@Component({
  imports: [...MAT_TABLE],
  template: `
    <div class="table-wrap table-scroll">
      <table mat-table [dataSource]="rows()">
        <ng-container matColumnDef="id">
          <th mat-header-cell *matHeaderCellDef>Id</th>
          <td mat-cell *matCellDef="let row">{{ row.id }}</td>
        </ng-container>
        <ng-container matColumnDef="name">
          <th mat-header-cell *matHeaderCellDef>Name</th>
          <td mat-cell *matCellDef="let row" class="faint">{{ row.name }}</td>
        </ng-container>
        <tr mat-header-row *matHeaderRowDef="columns(); sticky: true"></tr>
        <tr mat-row *matRowDef="let row; columns: columns()" [class.bad]="row.id === 2"></tr>
      </table>
    </div>
  `,
})
class Host {
  readonly rows = signal<Row[]>([
    { id: 1, name: 'one' },
    { id: 2, name: 'two' },
  ]);
  readonly columns = signal(['id', 'name']);
}

describe('MAT_TABLE', () => {
  const setup = () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  };
  const text = (el: Element) => el.textContent?.replace(/\s+/g, ' ').trim();

  it('renders a header and a row per item inside thead and tbody, as the plain tables had', () => {
    const { el } = setup();
    expect([...el.querySelectorAll('thead th')].map(text)).toEqual(['Id', 'Name']);
    expect([...el.querySelectorAll('tbody tr')].map(text)).toEqual(['1one', '2two']);
  });

  it('keeps the header sticky and the wrapper bounded so it can stay put', () => {
    const { el } = setup();
    expect(el.querySelector('.table-scroll')).not.toBeNull();
    expect(el.querySelector('thead th')?.classList.contains('mat-mdc-table-sticky')).toBe(true);
  });

  it('keeps cell and row classes (the screens style them) and follows the data and columns', () => {
    const { fixture, el } = setup();
    expect(el.querySelector('td.faint')).not.toBeNull();
    expect(el.querySelectorAll('tbody tr')[1].classList.contains('bad')).toBe(true);
    fixture.componentInstance.columns.set(['name']);
    fixture.componentInstance.rows.update((rows) => [...rows, { id: 3, name: 'three' }]);
    fixture.detectChanges();
    expect([...el.querySelectorAll('thead th')].map(text)).toEqual(['Name']);
    expect(el.querySelectorAll('tbody tr').length).toBe(3);
  });
});
