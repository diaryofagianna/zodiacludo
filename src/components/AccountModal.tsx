import React, { useEffect, useRef, useState } from 'react';
import { LogIn, LogOut, Trash2, UserRound, X } from 'lucide-react';
import { authClient, type AuthConfig, type AuthErrorCode, type AuthProvider, type AuthState } from '../game/authClient.ts';
import { I18N, type I18nStrings, type Lang } from '../i18n.ts';
import { useFocusTrap } from '../hooks/useFocusTrap.ts';

function authErrorText(t: I18nStrings, code: AuthErrorCode): string {
  switch (code) {
    case 'popup_blocked':
      return t.accountErrorPopupBlocked;
    case 'timeout':
      return t.accountErrorTimeout;
    case 'network':
      return t.accountErrorNetwork;
    default:
      return t.accountErrorToken;
  }
}

interface AccountModalProps {
  open: boolean;
  lang: Lang;
  onClose: () => void;
  onAccountChange?: (state: AuthState) => void;
}

/** v1.2 account panel: optional OIDC sign-in, guest link status, sign-out and self-service deletion. */
export const AccountModal: React.FC<AccountModalProps> = ({ open, lang, onClose, onAccountChange }) => {
  const t = I18N[lang];
  const [state, setState] = useState<AuthState>(authClient.getState());
  const [config, setConfig] = useState<AuthConfig>({ providers: [], signingReady: false });
  const [busy, setBusy] = useState<AuthProvider | 'delete' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setState(authClient.getState());
    void authClient.getConfig().then((cfg) => {
      if (active) setConfig(cfg);
    });
    void authClient.restore().then((next) => {
      if (active) {
        setState(next);
        onAccountChange?.(next);
      }
    });
    return () => {
      active = false;
    };
  }, [open, onAccountChange]);

  const containerRef = useRef<HTMLDivElement>(null);
  useFocusTrap(open, containerRef);

  if (!open) return null;

  const login = async (provider: AuthProvider) => {
    setBusy(provider);
    setNotice(null);
    setState((prev) => ({ ...prev, error: null }));
    const next = await authClient.login(provider);
    setState(next);
    onAccountChange?.(next);
    if (next.account) {
      setNotice(next.guestLinked === false ? t.accountGuestLinkedElsewhere : t.accountLinked);
    }
    setBusy(null);
  };

  const logout = async () => {
    await authClient.logout();
    const next = authClient.getState();
    setState(next);
    onAccountChange?.(next);
  };

  const deleteAccount = async () => {
    if (!window.confirm(t.accountDeleteConfirm)) return;
    setBusy('delete');
    const ok = await authClient.deleteAccount();
    if (ok) {
      const next = authClient.getState();
      setState(next);
      onAccountChange?.(next);
    }
    setBusy(null);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-modal-title"
      ref={containerRef}
      tabIndex={-1}
      className="absolute inset-0 z-50 flex items-center justify-center safe-frame bg-[#321E14]/60 pointer-events-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md max-h-full flex flex-col bg-[#FAF0DC] border-2 border-[#321E14] rounded-3xl shadow-2xl text-[#321E14] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-b border-[#321E14]/20">
          <h2 id="account-modal-title" className="font-display text-base font-extrabold flex items-center gap-2">
            <UserRound className="w-4 h-4" />
            {t.accountButton}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.replayCloseAria}
            className="w-10 h-10 rounded-xl bg-[#E8EFCF] border border-[#321E14]/30 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-6 space-y-3">
          {state.account ? (
            <>
              <div className="p-3.5 rounded-2xl bg-[#FFF9ED] border border-[#321E14]/25">
                <div className="text-sm font-extrabold normal-case">{state.account.displayName}</div>
                <div className="text-[11px] font-semibold text-[#5B4435]">{t.accountSignedIn}</div>
              </div>
              {notice && <p className="text-xs font-semibold text-[#5B4435]">{notice}</p>}
              <button
                type="button"
                onClick={() => void logout()}
                className="w-full h-11 px-4 rounded-xl bg-[#E8EFCF] border border-[#321E14]/35 text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                {t.accountSignOut}
              </button>
              <button
                type="button"
                disabled={busy === 'delete'}
                onClick={() => void deleteAccount()}
                className="w-full h-11 px-4 rounded-xl bg-[#FFF9ED] border border-[#F15F57]/60 text-[#B93B34] text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-4 h-4" />
                {t.accountDelete}
              </button>
            </>
          ) : (
            <>
              <p className="text-xs font-semibold text-[#5B4435]">{t.accountGuest}</p>
              {state.error && (
                <p
                  role="alert"
                  className="p-3.5 rounded-2xl bg-[#FFF1EF] border border-[#F15F57]/60 text-xs font-semibold text-[#B93B34]"
                >
                  {authErrorText(t, state.error)}
                </p>
              )}
              {config.providers.length === 0 ? (
                <p className="p-3.5 rounded-2xl bg-[#FFF9ED] border border-[#321E14]/20 text-xs font-semibold text-[#5B4435]">
                  {t.accountUnconfigured}
                </p>
              ) : (
                <div className="space-y-2">
                  {config.providers.includes('google') && (
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => void login('google')}
                      className="w-full h-11 px-4 rounded-xl bg-[#321E14] text-[#FAF0DC] text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      <LogIn className="w-4 h-4" />
                      {t.accountSignInGoogle}
                    </button>
                  )}
                  {config.providers.includes('apple') && (
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => void login('apple')}
                      className="w-full h-11 px-4 rounded-xl bg-[#321E14] text-[#FAF0DC] text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      <LogIn className="w-4 h-4" />
                      {t.accountSignInApple}
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default AccountModal;
