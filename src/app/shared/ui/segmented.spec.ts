import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { Segmented, SegmentedOption } from './segmented';

@Component({
  imports: [Segmented],
  template: `<app-segmented
    [options]="options"
    [value]="value()"
    label="Period"
    [disabled]="off()"
    (picked)="pick($event)"
  />`,
})
class Host {
  readonly options: SegmentedOption[] = [
    { value: 'today', label: 'Today' },
    { value: 'yesterday', label: 'Yesterday', count: 3 },
    { value: 'week', label: '7 days', disabled: true },
  ];
  readonly value = signal<string | null>('today');
  readonly off = signal(false);
  picks = 0;
  pick(value: string): void {
    this.picks += 1;
    this.value.set(value);
  }
}

describe('Segmented', () => {
  const setup = () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const buttons = () => [
      ...el.querySelectorAll<HTMLButtonElement>('button.mat-button-toggle-button'),
    ];
    return { fixture, el, buttons };
  };

  it('shows every option and marks the selected one', () => {
    const { buttons } = setup();
    expect(buttons().map((b) => b.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      'Today',
      'Yesterday 3',
      '7 days',
    ]);
    expect(buttons().map((b) => b.getAttribute('aria-checked'))).toEqual([
      'true',
      'false',
      'false',
    ]);
  });

  it('names the group for screen readers', () => {
    const { el } = setup();
    expect(el.querySelector('mat-button-toggle-group')?.getAttribute('aria-label')).toBe('Period');
  });

  it('emits the value of the option a person picks, and the parent moves the selection', () => {
    const { fixture, buttons } = setup();
    buttons()[1].click();
    fixture.detectChanges();
    expect(fixture.componentInstance.value()).toBe('yesterday');
    expect(buttons().map((b) => b.getAttribute('aria-checked'))).toEqual([
      'false',
      'true',
      'false',
    ]);
  });

  it('does not emit when the parent changes the value itself', () => {
    const { fixture, buttons } = setup();
    fixture.componentInstance.value.set('yesterday');
    fixture.detectChanges();
    expect(buttons()[1].getAttribute('aria-checked')).toBe('true');
    expect(fixture.componentInstance.picks).toBe(0);
  });

  it('keeps a disabled option from being picked', () => {
    const { fixture, buttons } = setup();
    expect(buttons()[2].disabled).toBe(true);
    buttons()[2].click();
    fixture.detectChanges();
    expect(fixture.componentInstance.value()).toBe('today');
  });

  it('disables the whole group', () => {
    const { fixture, buttons } = setup();
    fixture.componentInstance.off.set(true);
    fixture.detectChanges();
    expect(buttons().every((b) => b.disabled)).toBe(true);
  });
});
