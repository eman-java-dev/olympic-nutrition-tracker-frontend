import { readLocalPreference, removeLocalPreference, writeLocalPreference } from './browser-storage';
import { Injectable, inject, signal, OnDestroy } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom, of, catchError, tap, timeout } from 'rxjs';
import { environment } from '../../environments/environment';

export type Role = 'ADMIN' | 'COACH' | 'ATHLETE';

export interface User {
  readonly username: string;
  readonly role: Role;
  readonly token: string;
}

interface Session {
  user: User;
  expiresAt: number;
}

type SessionNotice = 'expired' | 'rejected';
type SessionValidation = { session: Session } | { error: 'expired' | 'invalid-response' };
export type LoginError = 'credentials' | 'forbidden' | 'unavailable' | 'failed'
  | 'expired' | 'invalid-response';

function decodeJwtObject(segment: string): Record<string, unknown> {
  const decoded = atob(segment.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = Uint8Array.from(decoded, character => character.charCodeAt(0));
  const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));

  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Invalid JWT object');
  }
  return value;
}

function validateSession(value: unknown): SessionValidation {
  const { username, role, token } = (value ?? {}) as Partial<User>;
  if (typeof username !== 'string' || !username.trim()
    || (role !== 'ADMIN' && role !== 'COACH' && role !== 'ATHLETE')
    || typeof token !== 'string') {
    return { error: 'invalid-response' };
  }

  const segments = token.split('.');
  if (segments.length !== 3 || !segments.every(segment =>
    /^[A-Za-z0-9_-]+$/.test(segment) && segment.length % 4 !== 1)) {
    return { error: 'invalid-response' };
  }

  // Spring Boot verifies the signature. These checks validate the local session.
  try {
    const header = decodeJwtObject(segments[0]);
    const claims = decodeJwtObject(segments[1]);
    if (typeof header['alg'] !== 'string' || !header['alg'] || header['alg'] === 'none'
      || claims['sub'] !== username || typeof claims['exp'] !== 'number') {
      return { error: 'invalid-response' };
    }

    const expiresAt = claims['exp'] * 1000;
    if (!Number.isFinite(expiresAt)) return { error: 'invalid-response' };
    if (expiresAt <= Date.now()) return { error: 'expired' };
    return { session: { user: { username, role, token }, expiresAt } };
  } catch {
    return { error: 'invalid-response' };
  }
}

@Injectable({ providedIn: 'root' })
export class AuthService implements OnDestroy {
  private generation = 0;
  private channel?: BroadcastChannel;
  readonly logoutWarning = signal(false);
  private readonly onChange = () => {
    this.generation++;
    if (this.session()) {
      window.clearTimeout(this.expiryTimer);
      this.session.set(null);
      void this.router.navigateByUrl('/signin');
    }
  };

  ngOnDestroy(): void {
    this.channel?.close();
    window.clearTimeout(this.expiryTimer);
  }

  // This session cookie holds only a random correlation value, never a credential.
  private marker(): string | undefined {
    try {
      return document.cookie.split('; ').find(x => x.startsWith('nt_guard='))?.slice(9);
    } catch { return undefined; }
  }

  private mark(value: string): void {
    try {
      document.cookie = 'nt_guard=' + value + '; Path=/; SameSite=Strict'
        + (location.protocol === 'https:' ? '; Secure' : '') + (value ? '' : '; Max-Age=0');
    } catch { /* No automatic restoration without a matching marker. */ }
  }

  private revoke(user: User): void {
    this.http.post(environment.apiUrl + '/auth/logout', null, {
      headers: { Authorization: 'Bearer ' + user.token }
    }).pipe(timeout(10000)).subscribe({
      error: (e: HttpErrorResponse) => { if (e.status !== 401) this.logoutWarning.set(true); }
    });
  }

  private readonly storeKey = 'nt_session';
  private readonly session = signal<Session | null>(null);
  private readonly notice = signal<SessionNotice | null>(null);
  private expiryTimer?: number;
  readonly sessionNotice = this.notice.asReadonly();

  constructor(
    private router: Router,
    private http: HttpClient
  ) {
    // Older sessions may contain a guessed role or a demo password.
    removeLocalPreference('nt_user');
    try {
      this.channel = new BroadcastChannel('nt-session');
      this.channel.onmessage = this.onChange;
    } catch { /* Server validation still applies when messaging is blocked. */ }
  }

  async login(username: string, password: string): Promise<LoginError | null> {
    this.notice.set(null);
    const attempt = ++this.generation;
    username = username.trim();
    if (!username || !password) return 'credentials';

    try {
      const response = await firstValueFrom(
        this.http.post<unknown>(environment.apiUrl + '/auth/login', { username, password })
      );

      const result = validateSession(response);
      if ('error' in result) return result.error;

      if (attempt !== this.generation) {
        this.revoke(result.session.user);
        return 'failed';
      }
      const previous = this.currentUser();
      if (previous && previous.token !== result.session.user.token) this.revoke(previous);
      const marker = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
      this.mark(marker);
      writeLocalPreference(this.storeKey, JSON.stringify({ ...result.session.user, marker }));
      this.channel?.postMessage('changed');
      this.startSession(result.session);
      return null;
    } catch (error) {
      if (error instanceof HttpErrorResponse) {
        if (error.status === 401) return 'credentials';
        if (error.status === 403) return 'forbidden';
        if (error.status === 0 || error.status >= 500) return 'unavailable';
      }
      return 'failed';
    }
  }

  restoreSession() {
    const raw = readLocalPreference(this.storeKey);
    if (!raw) {
      this.mark('');
      return of(null);
    }
    let value: { marker?: string } | null;
    try { value = JSON.parse(raw); } catch { value = null; }
    const result = validateSession(value);
    if ('error' in result || !value?.marker || value.marker !== this.marker()) {
      this.clearSession('error' in result && result.error === 'expired' ? 'expired' : 'rejected');
      return of(null);
    }
    const marker = value.marker;
    const attempt = this.generation;
    const user = result.session.user;
    return this.http.get<Pick<User, 'username' | 'role'>>(environment.apiUrl + '/auth/session', {
      headers: { Authorization: 'Bearer ' + user.token }
    }).pipe(timeout(10000), catchError(() => of(null)), tap(identity => {
      if (attempt !== this.generation || this.marker() !== marker) return;
      if (identity?.username === user.username && identity.role === user.role) {
        this.startSession(result.session);
      } else {
        this.clearSession('rejected');
      }
    }));
  }

  private startSession(session: Session): void {
    window.clearTimeout(this.expiryTimer);
    this.session.set(session);
    this.scheduleExpiry(session);
  }

  private scheduleExpiry(session: Session): void {
    const remaining = session.expiresAt - Date.now();
    if (remaining <= 0) {
      this.endSession('expired');
      return;
    }
    this.expiryTimer = window.setTimeout(() => this.scheduleExpiry(session),
      Math.min(remaining, 2_147_483_647));
  }

  private clearSession(notice: SessionNotice | null): void {
    window.clearTimeout(this.expiryTimer);
    this.generation++;
    this.mark('');
    removeLocalPreference(this.storeKey);
    this.session.set(null);
    this.notice.set(notice);
  }

  private endSession(notice: SessionNotice | null): void {
    this.clearSession(notice);
    void this.router.navigateByUrl('/signin');
  }

  logout(): void {
    const previous = this.currentUser();
    this.endSession(null);
    this.channel?.postMessage('changed');
    if (previous) this.revoke(previous);
  }

  rejectSession(user: User): void {
    const session = this.session();
    if (session?.user !== user) return;

    this.endSession(session.expiresAt <= Date.now() ? 'expired' : 'rejected');
  }

  currentUser(): User | null {
    const session = this.session();
    return session && session.expiresAt > Date.now() ? session.user : null;
  }

  currentRole(): Role | null {
    return this.currentUser()?.role ?? null;
  }

  isAuthenticated(): boolean {
    return !!this.currentUser();
  }

  hasRole(role: Role): boolean {
    return this.currentRole() === role;
  }

  hasAnyRole(roles: Role[]): boolean {
    const role = this.currentRole();
    return !!role && roles.includes(role);
  }
}

export const authGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);

  return auth.isAuthenticated() ? true : router.createUrlTree(['/signin']);
};

export const guestGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);

  return auth.isAuthenticated() ? router.createUrlTree(['/home']) : true;
};
