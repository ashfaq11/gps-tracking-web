import { historyPieces } from './device-detail';

describe('historyPieces', () => {
  it('leaves a short or open-ended window whole', () => {
    expect(historyPieces('2026-10-11T00:00:00Z', '2026-10-11T02:00:00Z')).toEqual([
      ['2026-10-11T00:00:00Z', '2026-10-11T02:00:00Z'],
    ]);
    expect(historyPieces(undefined, '2026-10-11T02:00:00Z').length).toBe(1);
    expect(historyPieces('2026-10-11T00:00:00Z', undefined).length).toBe(1);
  });

  it('cuts a day into two-hour pieces that meet end to end and cover it all', () => {
    const pieces = historyPieces('2026-10-11T00:00:00.000Z', '2026-10-12T00:00:00.000Z');
    expect(pieces.length).toBe(12);
    expect(pieces[0]).toEqual(['2026-10-11T00:00:00.000Z', '2026-10-11T02:00:00.000Z']);
    expect(pieces[11][1]).toBe('2026-10-12T00:00:00.000Z');
    for (let i = 1; i < pieces.length; i++) {
      expect(pieces[i][0]).toBe(pieces[i - 1][1]);
    }
  });

  it('ends the last piece at the window end when it is not a whole number of pieces', () => {
    const pieces = historyPieces('2026-10-11T00:00:00.000Z', '2026-10-11T05:00:00.000Z');
    expect(pieces.map((p) => p[1])).toEqual([
      '2026-10-11T02:00:00.000Z',
      '2026-10-11T04:00:00.000Z',
      '2026-10-11T05:00:00.000Z',
    ]);
  });
});
