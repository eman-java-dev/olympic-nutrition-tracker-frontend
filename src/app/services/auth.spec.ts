import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { provideRouter, Router, UrlTree } from '@angular/router';
import { environment } from '../../environments/environment';
import { AuthService, authGuard, guestGuard } from './auth';
import { authInterceptor } from './auth.interceptor';

const sessionKey = 'nt_session';
const api = environment.apiUrl;

function session(expiresIn = 60, username = 'fixture-user') {
  const encode = (value: object) => btoa(JSON.stringify(value)).replace(/=+$/, '')
    .replace(/\+/g, '-').replace(/\//g, '_');
  const token = [
    encode({ alg: 'HS256' }),
    encode({ sub: username, exp: Math.floor(Date.now() / 1000) + expiresIn }),
    'c2ln',
  ].join('.');
  return { username, role: 'ATHLETE', token, marker: 'unit' };
}

describe('Authentication and API session handling', () => {
  let httpTesting: HttpTestingController;
  let router: Router;
  let navigate: jasmine.Spy;
  let auth: AuthService | undefined;

  beforeEach(() => {
    localStorage.removeItem(sessionKey);
    document.cookie = 'nt_guard=unit; Path=/';
    auth = undefined;
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    httpTesting = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    navigate = spyOn(router, 'navigateByUrl').and.resolveTo(true);
  });

  afterEach(() => {
    httpTesting.verify();
    document.cookie = 'nt_guard=; Path=/; Max-Age=0';
    localStorage.removeItem(sessionKey);
  });

  function start(): AuthService {
    auth = TestBed.inject(AuthService);
    auth.restoreSession().subscribe();
    for (const check of httpTesting.match(api + '/auth/session')) {
      check.flush({ username: 'fixture-user', role: 'ATHLETE' });
    }
    return auth;
  }

  function guardTarget(guard: typeof authGuard): string | boolean {
    const userState = TestBed.runInInjectionContext(() => guard({} as never, {} as never));
    return userState instanceof UrlTree ? router.serializeUrl(userState) : userState as boolean;
  }

  it('clears malformed persisted sessions and redirects protected routes', () => {
    localStorage.setItem(sessionKey, '{invalid');
    expect(start().currentUser()).toBeNull();
    expect(localStorage.getItem(sessionKey)).toBeNull();
    expect(auth?.sessionNotice()).toBe('rejected');
    expect(guardTarget(authGuard)).toBe('/signin');
    expect(guardTarget(guestGuard)).toBeTrue();
  });

  it('rejects expired persisted sessions and expires valid sessions on schedule', fakeAsync(() => {
    localStorage.setItem(sessionKey, JSON.stringify(session(2)));
    expect(start().isAuthenticated()).toBeTrue();
    expect(guardTarget(authGuard)).toBeTrue();
    expect(guardTarget(guestGuard)).toBe('/home');
    tick(2000);
    expect(auth?.currentUser()).toBeNull();
    expect(auth?.sessionNotice()).toBe('expired');
    expect(navigate).toHaveBeenCalledWith('/signin');
  }));

  it('rejects an already expired persisted session', () => {
    localStorage.setItem(sessionKey, JSON.stringify(session(-10)));
    expect(start().currentUser()).toBeNull();
    expect(auth?.sessionNotice()).toBe('expired');
  });

  it('clears persisted login state on logout', () => {
    localStorage.setItem(sessionKey, JSON.stringify(session()));
    start().logout();
    httpTesting.expectOne(api + '/auth/logout').flush(null, {status:204,statusText:'No Content'});
    expect(auth?.isAuthenticated()).toBeFalse();
    expect(localStorage.getItem(sessionKey)).toBeNull();
    expect(navigate).toHaveBeenCalledWith('/signin');
  });

  it('maps login errors and refuses a malformed successful response', async () => {
    const service = start();
    for (const [status, message] of [[401, 'credentials'], [403, 'forbidden'], [503, 'unavailable']] as const) {
      const result = service.login('fixture-user', 'fixture-password');
      httpTesting.expectOne(api + '/auth/login').flush({}, { status, statusText: 'Synthetic error' });
      expect(await result).toBe(message);
    }
    const result = service.login('fixture-user', 'fixture-password');
    httpTesting.expectOne(api + '/auth/login').flush({ username: 'fixture-user' });
    expect(await result).toBe('invalid-response');
    expect(service.currentUser()).toBeNull();
  });

  it('limits the bearer token to the configured origin and path and excludes authentication endpoints', () => {
    const fixture = session();
    localStorage.setItem(sessionKey, JSON.stringify(fixture));
    start();
    const http = TestBed.inject(HttpClient);
    for (const [url, attached] of [
      [api + '/athletes', true],
      [api + '/auth/login?mode=test', false],
      [api + '/auth/register/', false],
      [api + '-extra/athletes', false],
      ['https://example.invalid/api/athletes', false],
    ] as const) {
      http.get(url).subscribe();
      const request = httpTesting.expectOne(url);
      expect(request.request.headers.get('Authorization')).toBe(attached ? 'Bearer ' + fixture.token : null);
      request.flush([]);
    }
  });

  it('preserves the session on authorization and validation failures but clears it on rejection', () => {
    localStorage.setItem(sessionKey, JSON.stringify(session()));
    const service = start();
    const http = TestBed.inject(HttpClient);
    const url = api + '/nutrition-entries';
    for (const status of [403, 400, 401]) {
      const rejected = jasmine.createSpy('request error');
      http.post(url, {}).subscribe({ error: rejected });
      httpTesting.expectOne(url).flush(
        { message: 'Synthetic error', fields: { date: 'required' } },
        { status, statusText: 'Synthetic error' },
      );
      expect(rejected).toHaveBeenCalledWith(jasmine.objectContaining({ status }));
      expect(service.isAuthenticated()).toBe(status !== 401);
    }
    expect(service.sessionNotice()).toBe('rejected');
  });

  it('keeps a newer session when a pending request reports an older session as rejected', async () => {
    localStorage.setItem(sessionKey, JSON.stringify(session()));
    const service = start();
    const http = TestBed.inject(HttpClient);
    const url = api + '/athletes';
    http.get(url).subscribe({ error: () => undefined });
    const previous = httpTesting.expectOne(url);

    service.logout();
    httpTesting.expectOne(api + '/auth/logout').flush(null, {status:204,statusText:'No Content'});
    const login = service.login('new-fixture', 'fixture-password');
    httpTesting.expectOne(api + '/auth/login').flush(session(60, 'new-fixture'));
    expect(await login).toBeNull();

    previous.flush({}, { status: 401, statusText: 'Unauthorized' });
    expect(service.currentUser()?.username).toBe('new-fixture');
  });

  it('allows sign-in and logout in memory when the browser denies storage access', async () => {
    const blocked = spyOnProperty(window, 'localStorage', 'get').and.callFake(() => {
      throw new DOMException('Storage blocked for regression test', 'SecurityError');
    });
    try {
      const service = start();
      expect(service.currentUser()).toBeNull();
      const login = service.login('fixture-user', 'fixture-password');
      httpTesting.expectOne(api + '/auth/login').flush(session());
      expect(await login).toBeNull();
      expect(guardTarget(authGuard)).toBeTrue();
      service.logout();
      httpTesting.expectOne(api + '/auth/logout').flush(null, {status:204,statusText:'No Content'});
      expect(service.currentUser()).toBeNull();
      expect(guardTarget(authGuard)).toBe('/signin');
    } finally {
      blocked.and.callThrough();
    }
  });

  it('keeps a valid login in memory when a storage write exceeds quota', async () => {
    const service = start();
    localStorage.setItem(sessionKey, JSON.stringify(session(60, 'previous-user')));
    spyOn(Storage.prototype, 'setItem').and.callFake(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    });
    const login = service.login('fixture-user', 'fixture-password');
    httpTesting.expectOne(api + '/auth/login').flush(session());
    expect(await login).toBeNull();
    expect(service.currentUser()?.username).toBe('fixture-user');
    expect(localStorage.getItem(sessionKey)).toBeNull();
  });

  it('clears the active session even if removing its stored copy fails', () => {
    localStorage.setItem(sessionKey, JSON.stringify(session()));
    const service = start();
    const remove = spyOn(Storage.prototype, 'removeItem').and.throwError('Storage blocked');
    try {
      service.logout();
      httpTesting.expectOne(api + '/auth/logout').flush(null, {status:204,statusText:'No Content'});
      expect(service.isAuthenticated()).toBeFalse();
      expect(navigate).toHaveBeenCalledWith('/signin');
      expect(localStorage.getItem(sessionKey)).toBeFalsy();
    } finally {
      remove.and.callThrough();
    }
  });

  it('rejects a stale session when the server refuses restoration', () => {
    localStorage.setItem(sessionKey, JSON.stringify(session()));
    auth = TestBed.inject(AuthService);
    auth.restoreSession().subscribe();
    expect(auth.currentUser()).toBeNull();
    httpTesting.expectOne(api + '/auth/session').flush(null, {status:401, statusText:'Unauthorized'});
    expect(auth.currentUser()).toBeNull();
    expect(localStorage.getItem(sessionKey)).toBeNull();
  });

  it('does not trust an elevated role from browser storage', () => {
    localStorage.setItem(sessionKey, JSON.stringify({...session(), role:'ADMIN'}));
    expect(start().currentUser()).toBeNull();
  });

  it('prevents restoration after logout even if both storage writes fail', () => {
    const original = JSON.stringify(session());
    localStorage.setItem(sessionKey, original);
    const service = start();
    const remove = spyOn(Storage.prototype,'removeItem').and.throwError('denied');
    const write = spyOn(Storage.prototype,'setItem').and.throwError('denied');
    service.logout();
    const request = httpTesting.expectOne(api + '/auth/logout');
    expect(request.request.headers.get('Authorization')).toBe('Bearer ' + JSON.parse(original).token);
    request.flush(null,{status:503,statusText:'Unavailable'});
    expect(service.logoutWarning()).toBeTrue();
    remove.and.callThrough();
    write.and.callThrough();
    expect(localStorage.getItem(sessionKey)).toBe(original);
    service.restoreSession().subscribe();
    expect(service.currentUser()).toBeNull();
    httpTesting.expectNone(api + '/auth/session');
  });

  it('revokes A on replacement and refuses to restore A when storage returns', async () => {
    const a = session();
    localStorage.setItem(sessionKey,JSON.stringify(a));
    const service=start();
    const blocked=spyOnProperty(window,'localStorage','get').and.throwError('denied');
    const pending=service.login('new-fixture','fixture-password');
    httpTesting.expectOne(api+'/auth/login').flush(session(60,'new-fixture'));
    expect(await pending).toBeNull();
    const revoked=httpTesting.expectOne(api+'/auth/logout');
    expect(revoked.request.headers.get('Authorization')).toBe('Bearer '+a.token);
    revoked.flush(null,{status:204,statusText:'No Content'});
    expect(service.currentUser()?.username).toBe('new-fixture');
    blocked.and.callThrough();
    expect(JSON.parse(localStorage.getItem(sessionKey)!).username).toBe(a.username);
    service.restoreSession().subscribe();
    expect(service.isAuthenticated()).toBeFalse();
    httpTesting.expectNone(api+'/auth/session');
  });

  it('does not resume a login that completed after logout', async () => {
    const service = start();
    const pending = service.login('fixture-user','fixture-password');
    service.logout();
    httpTesting.expectOne(api+'/auth/login').flush(session());
    expect(await pending).toBe('failed');
    httpTesting.expectOne(api+'/auth/logout').flush(null,{status:204,statusText:'No Content'});
    expect(service.isAuthenticated()).toBeFalse();
  });
});
