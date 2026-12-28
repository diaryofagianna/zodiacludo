import type { CharacterId } from './characters.ts';

/**
 * v1.2 client auth (docs/40 §xác thực, ADR-0032).
 *
 * The access JWT lives only in memory (never localStorage). The opaque refresh
 * token lives exclusively in an httpOnly/secure cookie (SameSite=None when the
 * frontend and Worker are on different sites) owned by the Worker; this module
 * only ever sends `credentials: 'include'`.
 */

export type AuthProvider = 'google' | 'apple';

/** Why an explicit sign-in attempt failed, surfaced in the account panel. */
export type AuthErrorCode = 'popup_blocked' | 'timeout' | 'network' | 'token_failed';

export interface AccountInfo {
  id: string;
  displayName: string;
  mascot: CharacterId | string;
  createdAt: number;
  deleteRequestedAt?: number | null;
}

export interface AuthConfig {
  providers: AuthProvider[];
  signingReady: boolean;
}

export interface AuthState {
  accessToken: string | null;
  account: AccountInfo | null;
  /** False when the device's guest id was already linked to another account. */
  guestLinked?: boolean;
  /** Last explicit sign-in failure; cleared when the next attempt starts or succeeds. */
  error?: AuthErrorCode | null;
}

export interface LeaderboardEntry {
  account_id: string;
  points: number;
  games: number;
  wins: number;
  updated_at: number;
  display_name?: string | null;
  mascot?: string | null;
}

type AuthListener = (state: AuthState) => void;

class AuthClient {
  private apiBaseUrl = '';
  private guestId = '';
  private state: AuthState = { accessToken: null, account: null };
  private expiresAt = 0;
  private listeners = new Set<AuthListener>();
  private loginPromise: Promise<AuthState> | null = null;

  configure(apiBaseUrl: string, guestId: string): void {
    this.apiBaseUrl = apiBaseUrl.replace(/\/+$/, '');
    this.guestId = guestId;
  }

  getState(): AuthState {
    return this.state;
  }

  subscribe(listener: AuthListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private setState(next: AuthState, expiresAt: number = this.expiresAt): void {
    this.state = next;
    this.expiresAt = expiresAt;
    for (const listener of this.listeners) listener(next);
  }

  private url(path: string): string {
    return `${this.apiBaseUrl}${path}`;
  }

  async getConfig(): Promise<AuthConfig> {
    try {
      const res = await fetch(this.url('/api/auth/config'), { credentials: 'include' });
      if (!res.ok) return { providers: [], signingReady: false };
      const body = (await res.json()) as Partial<AuthConfig>;
      return {
        providers: Array.isArray(body.providers) ? body.providers : [],
        signingReady: body.signingReady === true,
      };
    } catch {
      return { providers: [], signingReady: false };
    }
  }

  /** Silent sign-in from the httpOnly refresh cookie (called on app boot). */
  async restore(): Promise<AuthState> {
    return this.exchange({ grant_type: 'refresh_token' });
  }

  private failSignIn(reportError: boolean, code: AuthErrorCode): AuthState {
    const error = reportError ? code : (this.state.error ?? null);
    this.setState({ accessToken: null, account: null, ...(error ? { error } : {}) }, 0);
    return this.state;
  }

  private async exchange(body: Record<string, unknown>, reportError = false): Promise<AuthState> {
    try {
      const res = await fetch(this.url('/api/auth/token'), {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      // 204 = anonymous visitor with no session to restore (DIA-193). Not an error:
      // clear any stale auth state and stay on the guest path without a console error.
      if (res.status === 204) {
        this.setState({ accessToken: null, account: null }, 0);
        return this.state;
      }
      if (!res.ok) return this.failSignIn(reportError, 'token_failed');
      const data = (await res.json()) as { accessToken?: string; account?: AccountInfo; guestLinked?: boolean };
      if (!data.accessToken || !data.account) return this.failSignIn(reportError, 'token_failed');
      // The server only reports `guestLinked` on the authorization-code grant; keep
      // the previous value on refresh so a conflict notice state is not overwritten.
      const guestLinked =
        typeof data.guestLinked === 'boolean' ? data.guestLinked : (this.state.guestLinked ?? true);
      this.setState(
        {
          accessToken: data.accessToken,
          account: data.account,
          guestLinked,
        },
        Date.now() + 14 * 60 * 1000,
      );
      return this.state;
    } catch {
      return this.failSignIn(reportError, 'network');
    }
  }

  /** OAuth/OIDC authorization code + PKCE via a popup; resolves once the code is exchanged. */
  async login(provider: AuthProvider): Promise<AuthState> {
    if (this.loginPromise) return this.loginPromise;
    if (this.state.error) this.setState({ ...this.state, error: null });
    this.loginPromise = this.loginInternal(provider).finally(() => {
      this.loginPromise = null;
    });
    return this.loginPromise;
  }

  private loginInternal(provider: AuthProvider): Promise<AuthState> {
    return new Promise<AuthState>((resolve) => {
      if (typeof window === 'undefined') {
        resolve(this.state);
        return;
      }
      const startUrl = new URL(this.url('/api/auth/start'));
      startUrl.searchParams.set('provider', provider);
      startUrl.searchParams.set('redirect', window.location.origin);
      if (this.guestId) startUrl.searchParams.set('guestId', this.guestId);

      const popup = window.open(startUrl.toString(), 'zodiacludo_oauth', 'width=480,height=680');
      if (!popup) {
        resolve(this.failSignIn(true, 'popup_blocked'));
        return;
      }

      const timeout = window.setTimeout(() => {
        cleanup();
        resolve(this.failSignIn(true, 'timeout'));
      }, 5 * 60 * 1000);

      // The `/api/auth/complete` page is served by the Worker, so `event.origin`
      // is the API origin (different from the static Pages origin in production).
      // Accept messages from the configured Worker origin or same-origin dev, and
      // require the message to come from our popup window.
      let apiOrigin = window.location.origin;
      try {
        apiOrigin = new URL(this.apiBaseUrl, window.location.origin).origin;
      } catch {
        /* keep page origin */
      }
      const onMessage = (event: MessageEvent) => {
        if (event.source !== popup) return;
        if (event.origin !== window.location.origin && event.origin !== apiOrigin) return;
        const data = event.data as { type?: string; code?: string } | null;
        if (!data || data.type !== 'zodiacludo:auth' || !data.code) return;
        cleanup();
        void this.exchange({ grant_type: 'authorization_code', code: data.code }, true).then(resolve);
      };

      const cleanup = () => {
        window.clearTimeout(timeout);
        window.removeEventListener('message', onMessage);
        try {
          popup.close();
        } catch {
          /* already closed */
        }
      };
      window.addEventListener('message', onMessage);
    });
  }

  /** Returns a valid in-memory access token, refreshing silently when expired. */
  async getAccessToken(): Promise<string | null> {
    if (this.state.accessToken && Date.now() < this.expiresAt - 60_000) {
      return this.state.accessToken;
    }
    return (await this.restore()).accessToken;
  }

  /** Single-use 60-second ticket for `hello.accountTicket` (browser WS cannot set headers). */
  async getWsTicket(): Promise<string | null> {
    const token = await this.getAccessToken();
    if (!token) return null;
    try {
      const res = await fetch(this.url('/api/auth/ws-ticket'), {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      });
      if (!res.ok) return null;
      const body = (await res.json()) as { ticket?: string };
      return body.ticket ?? null;
    } catch {
      return null;
    }
  }

  async linkGuest(guestId: string): Promise<boolean> {
    const token = await this.getAccessToken();
    if (!token) return false;
    try {
      const res = await fetch(this.url('/api/auth/link-guest'), {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ guestId }),
      });
      if (!res.ok) return false;
      const body = (await res.json()) as { guestLinked?: boolean };
      if (body.guestLinked === false) {
        this.setState({ ...this.state, guestLinked: false });
      }
      return body.guestLinked !== false;
    } catch {
      return false;
    }
  }

  async deleteAccount(): Promise<boolean> {
    const token = await this.getAccessToken();
    if (!token) return false;
    try {
      const res = await fetch(this.url('/api/auth/delete'), {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: '{}',
      });
      if (res.ok) this.setState({ accessToken: null, account: null }, 0);
      return res.ok;
    } catch {
      return false;
    }
  }

  async logout(): Promise<void> {
    try {
      await fetch(this.url('/api/auth/logout'), {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      });
    } catch {
      /* network down — clear in-memory state anyway */
    }
    this.setState({ accessToken: null, account: null }, 0);
  }
}

export const authClient = new AuthClient();
