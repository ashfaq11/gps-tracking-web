import {
  MatCell,
  MatCellDef,
  MatColumnDef,
  MatHeaderCell,
  MatHeaderCellDef,
  MatHeaderRow,
  MatHeaderRowDef,
  MatRow,
  MatRowDef,
  MatTable,
} from '@angular/material/table';

/**
 * Everything a `<table mat-table>` template needs, for a component's `imports`:
 * `imports: [...MAT_TABLE]`. Imported by name, so only the table pieces are shipped.
 *
 * A converted table keeps its columns, cell text and row actions; what Material adds is the header
 * that stays put while the rows scroll (`matHeaderRowDef` with `sticky: true`, inside a
 * `.table-scroll` wrapper that bounds the height) and the shared spacing and colours from
 * `material-theme.scss`.
 */
export const MAT_TABLE = [
  MatTable,
  MatColumnDef,
  MatHeaderCell,
  MatHeaderCellDef,
  MatCell,
  MatCellDef,
  MatHeaderRow,
  MatHeaderRowDef,
  MatRow,
  MatRowDef,
] as const;
