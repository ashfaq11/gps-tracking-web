/**
 * Phone card view for every data table, without touching each page (the same
 * approach as the StudioDesk app). Each cell gets its column's name as
 * `data-label`, and styles.css turns `table.cardable` into one card per row on
 * phone-width screens. Tables already laid out for phones (`phone-cards`) and
 * any table marked `plain` are left alone.
 */
const TABLES = '.table-wrap > table';

function headRow(table: HTMLTableElement): HTMLTableRowElement | undefined {
  return Array.from(table.rows).find((r) => r.querySelector('th') && !r.querySelector('td'));
}

function label(table: HTMLTableElement): void {
  if (table.classList.contains('phone-cards') || table.classList.contains('plain')) return;
  const head = headRow(table);
  if (!head) return;
  const names: string[] = [];
  for (const cell of Array.from(head.cells)) {
    const name = (cell.textContent ?? '').replace(/[⇅▲▼]/g, '').replace(/\s+/g, ' ').trim();
    for (let i = 0; i < (cell.colSpan || 1); i++) names.push(name);
  }
  if (!table.classList.contains('cardable')) table.classList.add('cardable');
  for (const row of Array.from(table.rows)) {
    if (row === head) continue;
    let col = 0;
    for (const cell of Array.from(row.cells)) {
      const name = names[col] ?? '';
      if (cell.getAttribute('data-label') !== name) cell.setAttribute('data-label', name);
      col += cell.colSpan || 1;
    }
  }
}

/** Labels every table now and again whenever the page changes. */
export function startTableCards(root: HTMLElement = document.body): void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let busy = false;
  const run = () => {
    busy = true;
    root.querySelectorAll<HTMLTableElement>(TABLES).forEach(label);
    // Our own attribute writes must not trigger another pass.
    setTimeout(() => (busy = false));
  };
  new MutationObserver(() => {
    if (busy) return;
    clearTimeout(timer);
    timer = setTimeout(run, 80);
  }).observe(root, { childList: true, subtree: true, characterData: true });
  run();
}
