import { watchTopCornerInset } from './top-corner-inset';

describe('watchTopCornerInset', () => {
  afterEach(() => document.documentElement.style.removeProperty('--top-corner-w'));

  it('publishes the corner width, rounded up, as --top-corner-w', () => {
    const corner = document.createElement('div');
    corner.getBoundingClientRect = () => ({ width: 412.4 }) as DOMRect;
    document.body.appendChild(corner);
    const stop = watchTopCornerInset(corner);
    expect(document.documentElement.style.getPropertyValue('--top-corner-w')).toBe('413px');
    stop();
    corner.remove();
  });
});
