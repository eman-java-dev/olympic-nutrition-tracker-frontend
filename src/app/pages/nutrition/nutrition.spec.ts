import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../services/auth';
import { NutritionComponent } from './nutrition';

describe('Personal meal registration', () => {
  let page: NutritionComponent;
  let http: HttpTestingController;
  let athlete: boolean;
  const meal = { date: '2026-12-22', notes: 'Riz', protein: 20, carbs: 50, fat: 10 };

  beforeEach(() => {
    athlete = true;
    TestBed.configureTestingModule({
      imports: [NutritionComponent, HttpClientTestingModule],
      providers: [{ provide: AuthService, useValue: {
        hasRole: (role: string) => athlete && role === 'ATHLETE',
        hasAnyRole: () => !athlete
      } }]
    });
    http = TestBed.inject(HttpTestingController);
    page = TestBed.createComponent(NutritionComponent).componentInstance;
    page.meal = { ...meal };
  });

  afterEach(() => http.verify());

  it('previews kcal, sends only meal data once and returns to the first page', async () => {
    expect(page.estimate).toBe(370);
    spyOn(page, 'loadPageData').and.resolveTo();
    const pending = page.registerMeal();
    await page.registerMeal();
    const req = http.expectOne(r => r.url.endsWith('/nutrition-entries/meals'));
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual(meal);
    req.flush({ ...meal, calories: 370 });
    await pending;
    expect(page.loadPageData).toHaveBeenCalledWith(0);
    expect(page.meal.notes).toBe('');
    expect(page.meal.date).toBe(meal.date);
  });

  it('blocks invalid meals before HTTP', async () => {
    for (const change of [{ fat: -1 }, { carbs: 0.1 }, { notes: ' ' }, { date: '' },
      { protein: 0, carbs: 0, fat: 0 }, { fat: 999999999 }]) {
      page.meal = { ...meal, ...change };
      await page.registerMeal();
      expect(page.error()).toBe('meal.invalid');
    }
  });

  it('keeps unsaved input when the profile is missing', async () => {
    const pending = page.registerMeal();
    http.expectOne(r => r.url.endsWith('/meals')).flush({}, { status: 403, statusText: 'Forbidden' });
    await pending;
    expect(page.error()).toBe('meal.profile');
    expect(page.meal).toEqual(meal);
    expect(page.loading()).toBeFalse();
  });

  it('does not send personal meals for staff', async () => {
    athlete = false;
    await page.registerMeal();
  });
});