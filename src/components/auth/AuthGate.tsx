import React, { useState } from 'react';
import { KeyRound, Lock, ShieldCheck, UserPlus } from 'lucide-react';
import type { AuthUserDto } from '../../types/ai';
import { acceptInvite, login, setupOwner } from '../../services/authClient';

interface AuthGateProps {
  hasOwner: boolean;
  requiresSetupToken: boolean;
  onAuthenticated: (user: AuthUserDto) => void;
}

type AuthMode = 'setup' | 'login' | 'invite';

export function AuthGate({ hasOwner, requiresSetupToken, onAuthenticated }: AuthGateProps) {
  const [mode, setMode] = useState<AuthMode>(hasOwner ? 'login' : 'setup');
  const [name, setName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [setupToken, setSetupToken] = useState('');
  const [inviteToken, setInviteToken] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (mode === 'setup') {
        const res = await setupOwner({
          name: name.trim(),
          email: email.trim(),
          password,
          companyName: companyName.trim() || undefined,
          setupToken: setupToken.trim() || undefined,
        });
        onAuthenticated(res.user);
      } else if (mode === 'login') {
        const res = await login({ email: email.trim(), password });
        onAuthenticated(res.user);
      } else {
        const res = await acceptInvite({
          inviteToken: inviteToken.trim(),
          name: name.trim(),
          password,
        });
        onAuthenticated(res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка аутентификации.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#0B0D11] px-4 py-10 text-[#F1F5F9]">
      <div className="w-full max-w-md rounded-2xl border border-[#242B38] bg-[#131720] p-7 shadow-2xl">
        <div className="flex items-center gap-3 border-b border-[#202633] pb-5">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-indigo-500/30 bg-indigo-500/15 text-indigo-300">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-base font-semibold tracking-tight text-[#F8FAFC]">
              Карта компании — Business OS
            </h1>
            <p className="text-xs text-[#8E98AC]">
              {!hasOwner
                ? 'Однократная инициализация владельца системы'
                : 'Защищённый вход в рабочую область компании'}
            </p>
          </div>
        </div>

        {hasOwner && (
          <div className="mt-4 flex gap-1.5 rounded-lg border border-[#232A37] bg-[#0E1118] p-1">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                mode === 'login' ? 'bg-indigo-600 text-white' : 'text-[#94A3B8] hover:text-white'
              }`}
            >
              <Lock className="h-3.5 w-3.5" />
              Вход
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('invite');
                setError(null);
              }}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                mode === 'invite' ? 'bg-indigo-600 text-white' : 'text-[#94A3B8] hover:text-white'
              }`}
            >
              <UserPlus className="h-3.5 w-3.5" />
              По приглашению
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {mode === 'setup' && (
            <>
              <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-xs leading-relaxed text-amber-200">
                Регистрация первого владельца доступна только один раз. После создания аккаунта эта форма навсегда блокируется, и новые пользователи добавляются только по приглашению.
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#CBD5E1]">Имя владельца</label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Алексей Соколов"
                  className="w-full rounded-lg border border-[#2B3344] bg-[#0D1017] px-3 py-2 text-sm text-[#F1F5F9] outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#CBD5E1]">Название компании</label>
                <input
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="Вектор Групп"
                  className="w-full rounded-lg border border-[#2B3344] bg-[#0D1017] px-3 py-2 text-sm text-[#F1F5F9] outline-none focus:border-indigo-500"
                />
              </div>
              {requiresSetupToken && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#CBD5E1]">Токен инициализации (OWNER_SETUP_TOKEN)</label>
                  <input
                    required
                    type="password"
                    value={setupToken}
                    onChange={(e) => setSetupToken(e.target.value)}
                    placeholder="Введите токен из окружения сервера"
                    className="w-full rounded-lg border border-[#2B3344] bg-[#0D1017] px-3 py-2 text-sm text-[#F1F5F9] outline-none focus:border-indigo-500"
                  />
                </div>
              )}
            </>
          )}

          {mode === 'invite' && (
            <>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#CBD5E1]">Токен приглашения</label>
                <input
                  required
                  value={inviteToken}
                  onChange={(e) => setInviteToken(e.target.value)}
                  placeholder="Вставьте одноразовый токен от администратора"
                  className="w-full rounded-lg border border-[#2B3344] bg-[#0D1017] px-3 py-2 font-mono text-xs text-[#F1F5F9] outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#CBD5E1]">Ваше имя</label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Мария Петрова"
                  className="w-full rounded-lg border border-[#2B3344] bg-[#0D1017] px-3 py-2 text-sm text-[#F1F5F9] outline-none focus:border-indigo-500"
                />
              </div>
            </>
          )}

          {mode !== 'invite' && (
            <div>
              <label className="mb-1 block text-xs font-medium text-[#CBD5E1]">Email</label>
              <input
                required
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="owner@company.ru"
                className="w-full rounded-lg border border-[#2B3344] bg-[#0D1017] px-3 py-2 text-sm text-[#F1F5F9] outline-none focus:border-indigo-500"
              />
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-[#CBD5E1]">
              Пароль {mode !== 'login' ? '(минимум 10 символов)' : ''}
            </label>
            <input
              required
              type="password"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              minLength={mode === 'login' ? 1 : 10}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••••"
              className="w-full rounded-lg border border-[#2B3344] bg-[#0D1017] px-3 py-2 text-sm text-[#F1F5F9] outline-none focus:border-indigo-500"
            />
          </div>

          {error && (
            <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-indigo-500 disabled:opacity-50"
          >
            <KeyRound className="h-4 w-4" />
            <span>
              {busy
                ? 'Проверка...'
                : mode === 'setup'
                  ? 'Создать владельца и войти'
                  : mode === 'login'
                    ? 'Войти в систему'
                    : 'Принять приглашение'}
            </span>
          </button>
        </form>

        <p className="mt-5 text-center text-[11px] text-[#64748B]">
          Свободная регистрация отключена. Сессионный токен хранится только в оперативной памяти браузера.
        </p>
      </div>
    </div>
  );
}
