import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';
import { preloadSavedLanguage } from './app/core/language.service';

// A Hindi (or any non-English) user's dictionary is fetched first, so the first
// screen is already in their language; English starts at once as before.
preloadSavedLanguage()
  .finally(() => bootstrapApplication(App, appConfig))
  .catch((err) => console.error(err));
