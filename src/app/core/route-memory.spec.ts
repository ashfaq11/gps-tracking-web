import { Fix } from './models';
import { RouteMemory } from './route-memory';

describe('RouteMemory', () => {
  const fix = (id: number) => ({ id }) as Fix;

  it('gives back the last route stored for a key', () => {
    const memory = new RouteMemory();
    memory.set('dev|1h', [fix(1)]);
    memory.set('dev|1h', [fix(2)]);
    expect(memory.get('dev|1h')).toEqual([fix(2)]);
    expect(memory.get('dev|12h')).toBeUndefined();
  });

  it('keeps only the most recently used routes', () => {
    const memory = new RouteMemory();
    for (let i = 0; i < 13; i++) {
      memory.set(`dev${i}|1h`, [fix(i)]);
    }
    expect(memory.get('dev0|1h')).toBeUndefined();
    expect(memory.get('dev12|1h')).toEqual([fix(12)]);
  });

  it('forgets everything on clear (the signed-in account changed)', () => {
    const memory = new RouteMemory();
    memory.set('dev|1h', [fix(1)]);
    memory.clear();
    expect(memory.get('dev|1h')).toBeUndefined();
  });
});
