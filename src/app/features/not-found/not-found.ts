import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '../../shared/pipes/translate.pipe';

@Component({
  selector: 'app-not-found',
  imports: [RouterLink, TranslatePipe],
  template: `
    <div class="page empty">
      <h3>{{ 'notFound.title' | translate }}</h3>
      <p>{{ 'notFound.body' | translate }}</p>
      <p><a routerLink="/dashboard">{{ 'notFound.back' | translate }}</a></p>
    </div>
  `,
})
export class NotFound {}
