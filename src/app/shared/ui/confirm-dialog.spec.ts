import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';

import { Language } from '../../core/language.service';
import { Confirm } from './confirm-dialog';

describe('Confirm', () => {
  const box = () => document.querySelector('[data-testid="ask"]') as HTMLElement | null;
  const buttons = () => [...(box()?.querySelectorAll('button') ?? [])] as HTMLButtonElement[];
  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  };

  afterEach(() => TestBed.inject(MatDialog).closeAll());

  const open = () => {
    const confirm = TestBed.inject(Confirm);
    const language = TestBed.inject(Language);
    return {
      answer: confirm.ask({
        titleKey: 'antitheft.title',
        messageKey: 'antitheft.confirmOff',
        confirmKey: 'antitheft.turnOff',
        testId: 'ask',
        danger: true,
      }),
      language,
    };
  };

  it('shows the question in an alertdialog with the confirm button first and Cancel second', async () => {
    const { answer, language } = open();
    await settle();
    expect(document.querySelector('[role="alertdialog"]')).not.toBeNull();
    expect(box()?.textContent).toContain(language.t('antitheft.confirmOff'));
    expect(buttons().map((b) => b.textContent?.trim())).toEqual([
      language.t('antitheft.turnOff'),
      language.t('common.cancel'),
    ]);
    buttons()[0].click();
    expect(await answer).toBe(true);
  });

  it('answers false on Cancel', async () => {
    const { answer } = open();
    await settle();
    buttons()[1].click();
    expect(await answer).toBe(false);
  });

  it('answers false when closed without a choice (Escape or a click outside)', async () => {
    const { answer } = open();
    await settle();
    TestBed.inject(MatDialog).closeAll();
    expect(await answer).toBe(false);
  });

  it('marks a destructive confirm button', async () => {
    open();
    await settle();
    expect(buttons()[0].classList.contains('danger')).toBe(true);
  });
});
