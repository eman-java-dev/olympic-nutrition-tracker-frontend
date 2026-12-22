import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { fakeAsync, flushMicrotasks, TestBed } from '@angular/core/testing';
import { NgForm } from '@angular/forms';
import { routes } from './app.routes';
import { NutritionComponent } from './pages/nutrition/nutrition';
import { ApiService, apiErrorKey, singlePage } from './services/api';
import { AuthService, authGuard, guestGuard } from './services/auth';
import { NutritionService } from './services/nutrition';

describe('Record lists', () => {
  let api: ApiService;
  let http: HttpTestingController;
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    api = TestBed.inject(ApiService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('returns to the last available page after deletion', fakeAsync(() => {
    let ids: number[] = [];
    api.getPage<number>('/athletes', 2).then(page => ids = page.items);
    http.expectOne(r => r.params.get('page') === '2').flush({
      number: 2, size: 20, totalPages: 2, content: []
    });
    flushMicrotasks();
    http.expectOne(r => r.params.get('page') === '1').flush({
      number: 1, size: 20, totalPages: 2, content: [17]
    });
    flushMicrotasks();
    expect(ids).toEqual([17]);
  }));

  it('rejects a response for a different page', async () => {
    const result = api.getPage('/athletes', 0);
    http.expectOne(r => r.url.endsWith('/athletes')).flush({
      number: 1, size: 20, totalPages: 2, content: []
    });
    await expectAsync(result).toBeRejectedWithError('Invalid page response');
  });

  it('distinguishes validation errors from access and connection failures', () => {
    for (const [status, key] of [[422, 'invalidData'], [403, 'forbidden'], [0, 'unavailable']] as const) {
      expect(apiErrorKey(new HttpErrorResponse({ status }), 'error.save')).toBe('error.' + key);
    }
  });
});

describe('Nutrition records', () => {
  const form = { invalid: false } as NgForm;
  let page: NutritionComponent;
  let service: jasmine.SpyObj<NutritionService>;
  let allowed: boolean;
  beforeEach(() => {
    allowed = true;
    service = jasmine.createSpyObj('NutritionService', ['create', 'update']);
    TestBed.configureTestingModule({ providers: [
      provideHttpClient(), provideHttpClientTesting(),
      { provide: NutritionService, useValue: service },
      { provide: AuthService, useValue: { hasAnyRole: () => allowed, hasRole: () => false } }
    ] });
    page = TestBed.createComponent(NutritionComponent).componentInstance;
  });

  it('refuses staff writes by an athlete', async () => {
    allowed = false;
    await page.save(form);
    expect(page.error()).toBe('common.coachOnly');
    expect(service.create).not.toHaveBeenCalled();
  });

  it('rejects fractional and overflowing macro values before submission', async () => {
    for (const value of [0.5, 2147483648]) {
      page.model.protein = value;
      await page.save(form);
      expect(page.error()).toBe('validation.nutrition');
    }
    expect(service.create).not.toHaveBeenCalled();
  });

  it('keeps unsaved input and allows retry after a conflict', async () => {
    spyOn(console, 'error');
    page.model.notes = 'Morning session';
    service.create.and.rejectWith(new HttpErrorResponse({ status: 409 }));
    await page.save(form);
    expect(page.error()).toBe('error.conflict');
    expect(page.loading()).toBeFalse();
    expect(page.model.notes).toBe('Morning session');
  });

  it('calculates calories and macros on the displayed page', () => {
    page.page.set(singlePage([
      { ...page.model, calories: 100, protein: 4, carbs: 7, fat: 1 },
      { ...page.model, calories: 250, protein: 5, carbs: 2, fat: 3 }
    ]));
    expect(page.totalCalories).toBe(350);
    expect(page.totals).toEqual({ p: 9, c: 9, f: 4 });
  });
});

describe('Navigation', () => {
  it('loads the six screens with the correct access guards', async () => {
    const screens = routes.filter(route => route.loadComponent);
    expect(screens.map(route => route.path)).toEqual([
      'signin', 'home', 'athletes', 'nutrition', 'consultations', 'coaches'
    ]);
    for (const screen of screens) {
      expect(screen.canActivate).toEqual([screen.path === 'signin' ? guestGuard : authGuard]);
      expect(await screen.loadComponent!()).toBeDefined();
    }
  });
});
