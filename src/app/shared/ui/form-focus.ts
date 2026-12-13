import { Directive, ElementRef, inject } from '@angular/core';

/**
 * Put on a `<form>`: when it is sent with something wrong, the cursor goes to the first field
 * marked wrong, or else to the form's error line, so a keyboard or screen reader user lands on
 * the problem instead of hunting for it. `<form appFormFocus (ngSubmit)="save()">`.
 *
 * Runs after the page has had a moment to show its error (the next frame), and only looks
 * inside this form.
 */
@Directive({
  selector: 'form[appFormFocus]',
  host: { '(submit)': 'onSubmit()' },
})
export class FormFocus {
  private readonly form = inject<ElementRef<HTMLFormElement>>(ElementRef).nativeElement;

  protected onSubmit(): void {
    requestAnimationFrame(() => requestAnimationFrame(() => this.focusProblem()));
  }

  private focusProblem(): void {
    const field = this.form.querySelector<HTMLElement>(
      'input[aria-invalid="true"], select[aria-invalid="true"], textarea[aria-invalid="true"], input.ng-invalid, select.ng-invalid, textarea.ng-invalid',
    );
    if (field) {
      field.focus();
      return;
    }
    const alert = this.form.querySelector<HTMLElement>('[role="alert"]');
    if (alert && !alert.contains(document.activeElement)) {
      alert.setAttribute('tabindex', '-1');
      alert.focus();
    }
  }
}
