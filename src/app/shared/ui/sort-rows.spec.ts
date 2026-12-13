import { sortRows } from './sort-rows';

describe('sortRows', () => {
  const rows = [
    { name: 'Bus 10', km: 5 },
    { name: 'bus 2', km: null },
    { name: 'Auto', km: 12 },
  ];
  const by = { name: (r: (typeof rows)[number]) => r.name, km: (r: (typeof rows)[number]) => r.km };

  it('keeps the order with no sort', () => {
    expect(sortRows(rows, null, by)).toEqual(rows);
    expect(sortRows(rows, { active: 'km', direction: '' }, by)).toEqual(rows);
  });

  it('sorts numbers both ways with empty values last', () => {
    expect(sortRows(rows, { active: 'km', direction: 'asc' }, by).map((r) => r.km)).toEqual([5, 12, null]);
    expect(sortRows(rows, { active: 'km', direction: 'desc' }, by).map((r) => r.km)).toEqual([12, 5, null]);
  });

  it('sorts text naturally, ignoring case', () => {
    expect(sortRows(rows, { active: 'name', direction: 'asc' }, by).map((r) => r.name)).toEqual([
      'Auto',
      'bus 2',
      'Bus 10',
    ]);
  });
});
