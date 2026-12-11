import { startTableCards } from './table-cards';

/** A matchMedia that answers for a screen of the given width. */
function screen(width: number): void {
  const matches = (query: string) => {
    const max = /max-width:\s*(\d+)px/.exec(query);
    const min = /min-width:\s*(\d+)px/.exec(query);
    return (!max || width <= +max[1]) && (!min || width >= +min[1]);
  };
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: (query: string) => ({ matches: matches(query), addEventListener: () => undefined }),
  });
}

function table(columns: string[], marked: string[] = []): HTMLElement {
  const root = document.createElement('div');
  const head = columns.map((c) => `<th${marked.includes(c) ? ' data-card' : ''}>${c}</th>`).join('');
  const cells = columns.map((c) => `<td>${c} value</td>`).join('');
  root.innerHTML = `<div class="table-wrap"><table><thead><tr>${head}</tr></thead><tbody><tr>${cells}</tr></tbody></table></div>`;
  document.body.appendChild(root);
  return root;
}

describe('table cards', () => {
  const original = Object.getOwnPropertyDescriptor(window, 'matchMedia');
  afterEach(() => {
    document.body.innerHTML = '';
    // Other spec files may share this window: put the real matchMedia back.
    if (original) Object.defineProperty(window, 'matchMedia', original);
    else delete (window as { matchMedia?: unknown }).matchMedia;
  });

  it('turns every table into cards on a phone, labelling each cell', () => {
    screen(375);
    const root = table(['Name', 'Role', 'Status']);
    startTableCards(undefined, root);
    const t = root.querySelector('table')!;
    expect(t.classList.contains('card-mode')).toBe(true);
    expect(t.querySelector('td:nth-child(2)')!.getAttribute('data-label')).toBe('Role');
    // Three columns: nothing to hide, so no Details button.
    expect(t.querySelector('.card-more')).toBeNull();
  });

  it('on a tablet, makes cards of wide tables only', () => {
    screen(768);
    const narrow = table(['A', 'B', 'C', 'D']);
    startTableCards(undefined, narrow);
    expect(narrow.querySelector('table')!.classList.contains('card-mode')).toBe(false);
    const wide = table(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']);
    startTableCards(undefined, wide);
    expect(wide.querySelector('table')!.classList.contains('card-mode')).toBe(true);
  });

  it('keeps a table a table on a desktop', () => {
    screen(1280);
    const root = table(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']);
    startTableCards(undefined, root);
    expect(root.querySelector('table')!.classList.contains('card-mode')).toBe(false);
  });

  it('hides the less important columns behind a Details button', () => {
    screen(375);
    const root = table(['Name', 'Role', 'Status', 'Devices', 'Signed in', 'Active', 'App']);
    startTableCards(() => ({ more: 'Details', less: 'Less' }), root);
    const row = root.querySelector('tbody tr') as HTMLTableRowElement;
    const extra = Array.from(row.cells).filter((c) => c.hasAttribute('data-extra')).map((c) => c.getAttribute('data-label'));
    expect(extra).toEqual(['Signed in', 'Active', 'App']);
    const button = row.querySelector('.card-more') as HTMLButtonElement;
    expect(button.textContent).toContain('Details');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    button.click();
    expect(row.classList.contains('card-open')).toBe(true);
    expect(button.textContent).toContain('Less');
    expect(button.getAttribute('aria-expanded')).toBe('true');
  });

  it('shows the columns a page marks with data-card', () => {
    screen(375);
    const root = table(['Vehicle', 'Owner', 'Distance', 'Running', 'Top', 'Halts'], ['Distance', 'Top']);
    startTableCards(undefined, root);
    const extra = Array.from(root.querySelectorAll('tbody td[data-extra]')).map((c) => c.getAttribute('data-label'));
    expect(extra).toEqual(['Owner', 'Running', 'Halts']);
  });
});
