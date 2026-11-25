import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { environment } from '../../environments/environment';
import { ApiService } from './api.service';

describe('ApiService.markActive', () => {
  it('says which app is open: the web dashboard and its version', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    TestBed.inject(ApiService).markActive().subscribe();
    const request = TestBed.inject(HttpTestingController).expectOne((r) => r.url.endsWith('/auth/active'));
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ platform: 'web', version: environment.version });
    request.flush(null);
  });
});
