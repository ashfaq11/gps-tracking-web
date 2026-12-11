/**
 * Card view for data tables on narrow screens, without touching each page (the
 * same approach as the StudioDesk app). Each cell gets its column's name as
 * `data-label`, and styles.css turns `table.card-mode` into one card per row.
 * Tables already laid out for phones (`phone-cards`) and any table marked
 * `plain` are left alone.
 *
 * Which tables become cards:
 * - phones (up to 600px): every table;
 * - tablets (601-860px): only wide ones (more than WIDE columns), which would
 *   otherwise scroll sideways; narrow ones still fit as a table.
 *
 * A card shows its title (the first column), a few key columns and its
 * actions; the rest hide behind a "Details" button, so a row with many
 * columns is not a card ten lines tall. A page picks the key columns by
 * putting `data-card` on their header cells; without any, the first KEEP
 * columns after the title are shown.
 */
const TABLES = '.table-wrap > table';
const WIDE = 6;
const KEEP = 3;

const PHONE = '(max-width: 600px)';
const TABLET = '(min-width: 601px) and (max-width: 860px)';

export interface TableCardLabels {
  more: string;
  less: string;
}

interface Media {
  phone: boolean;
  tablet: boolean;
}

function headRow(table: HTMLTableElement): HTMLTableRowElement | undefined {
  return Array.from(table.rows).find((r) => r.querySelector('th') && !r.querySelector('td'));
}

/** A cell holding the row's buttons or links: always shown, at the card's foot. */
function isActions(cell: HTMLTableCellElement): boolean {
  return !!cell.querySelector('button:not(.card-more), a, select, input');
}

function label(table: HTMLTableElement, labels: () => TableCardLabels, media: Media): void {
  if (table.classList.contains('phone-cards') || table.classList.contains('plain')) return;
  const head = headRow(table);
  if (!head) return;
  const names: string[] = [];
  const marked: boolean[] = [];
  for (const cell of Array.from(head.cells)) {
    const name = (cell.textContent ?? '').replace(/[⇅▲▼]/g, '').replace(/\s+/g, ' ').trim();
    for (let i = 0; i < (cell.colSpan || 1); i++) {
      names.push(name);
      marked.push(cell.hasAttribute('data-card'));
    }
  }
  const anyMarked = marked.some(Boolean);
  const cards = media.phone || (media.tablet && names.length > WIDE);
  if (!table.classList.contains('cardable')) table.classList.add('cardable');
  if (table.classList.contains('card-mode') !== cards) table.classList.toggle('card-mode', cards);

  for (const row of Array.from(table.rows)) {
    if (row === head) continue;
    const cells = Array.from(row.cells);
    const extras: HTMLTableCellElement[] = [];
    let col = 0;
    cells.forEach((cell, i) => {
      const name = names[col] ?? '';
      if (cell.getAttribute('data-label') !== name) cell.setAttribute('data-label', name);
      const last = i > 0 && i === cells.length - 1;
      const keep = col === 0 || (anyMarked ? marked[col] : col <= KEEP) || (last && isActions(cell));
      if (keep || !cell.textContent?.trim()) cell.removeAttribute('data-extra');
      else extras.push(cell);
      col += cell.colSpan || 1;
    });

    // One hidden line is not worth a button; two or more are.
    const toggle = cells[0]?.querySelector<HTMLButtonElement>(':scope > .card-more');
    if (cells.length < 2 || extras.length < 2) {
      extras.forEach((cell) => cell.removeAttribute('data-extra'));
      toggle?.remove();
      row.classList.remove('card-open');
      continue;
    }
    extras.forEach((cell) => cell.hasAttribute('data-extra') || cell.setAttribute('data-extra', ''));
    if (!toggle) cells[0].appendChild(moreButton(row, labels));
  }
}

function moreButton(row: HTMLTableRowElement, labels: () => TableCardLabels): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'card-more';
  const paint = () => {
    const open = row.classList.contains('card-open');
    const text = labels();
    button.textContent = `${open ? text.less : text.more} ${open ? '▴' : '▾'}`;
    button.setAttribute('aria-expanded', String(open));
  };
  // Rows often open something on click; this button only shows the rest of the card.
  button.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    row.classList.toggle('card-open');
    paint();
  });
  paint();
  return button;
}

/** Labels every table now, again whenever the page changes, and when the screen crosses a breakpoint. */
export function startTableCards(
  labels: () => TableCardLabels = () => ({ more: 'Details', less: 'Less' }),
  root: HTMLElement = document.body,
): void {
  const phone = matchMedia(PHONE);
  const tablet = matchMedia(TABLET);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let busy = false;
  const run = () => {
    busy = true;
    const media = { phone: phone.matches, tablet: tablet.matches };
    root.querySelectorAll<HTMLTableElement>(TABLES).forEach((table) => label(table, labels, media));
    // Our own writes must not trigger another pass.
    setTimeout(() => (busy = false));
  };
  new MutationObserver(() => {
    if (busy) return;
    clearTimeout(timer);
    timer = setTimeout(run, 80);
  }).observe(root, { childList: true, subtree: true, characterData: true });
  phone.addEventListener('change', run);
  tablet.addEventListener('change', run);
  run();
}
