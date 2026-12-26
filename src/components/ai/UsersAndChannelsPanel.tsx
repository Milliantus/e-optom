import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, MailCheck, RefreshCw, Shield, UserPlus, Users, XCircle } from 'lucide-react';
import type { AuthUserDto, InvitationDto, MessageDeliveryDto, UserRoleDto } from '../../types/ai';
import {
  createInvitation,
  fetchInvitations,
  fetchUsers,
  revokeUserSessions,
  updateUserRole,
} from '../../services/authClient';
import { fetchChannelDeliveries, verifyAllChannels, verifySmtpChannel } from '../../services/aiAgentService';
import { formatDateTime } from '../../utils/formatters';

interface UsersAndChannelsPanelProps {
  currentUser: AuthUserDto;
  onNotify: (msg: string) => void;
}

const ROLE_LABELS: Record<UserRoleDto, string> = {
  owner: 'Владелец',
  admin: 'Администратор',
  manager: 'Менеджер',
  employee: 'Сотрудник',
};

const DELIVERY_STATUS_META: Record<MessageDeliveryDto['status'], { label: string; className: string }> = {
  queued: { label: 'В очереди', className: 'text-amber-300' },
  sent: { label: 'Отправлено', className: 'text-sky-300' },
  delivered: { label: 'Доставлено', className: 'text-emerald-400' },
  read: { label: 'Прочитано', className: 'text-emerald-300' },
  failed: { label: 'Ошибка', className: 'text-rose-400' },
  local_only: { label: 'Локально (канал не подкл.)', className: 'text-[#8E98AC]' },
};

export function UsersAndChannelsPanel({ currentUser, onNotify }: UsersAndChannelsPanelProps) {
  const canManageUsers = currentUser.role === 'owner' || currentUser.role === 'admin';
  const [users, setUsers] = useState<AuthUserDto[]>([]);
  const [invitations, setInvitations] = useState<InvitationDto[]>([]);
  const [deliveries, setDeliveries] = useState<MessageDeliveryDto[]>([]);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<Exclude<UserRoleDto, 'owner'>>('manager');
  const [latestInviteToken, setLatestInviteToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [smtpResult, setSmtpResult] = useState<{ ok: boolean; detail: string } | null>(null);
  const [channelProbeResults, setChannelProbeResults] = useState<Record<
    string,
    { ok: boolean; state: string; detail: string }
  > | null>(null);

  const loadData = useCallback(async () => {
    try {
      const deliv = await fetchChannelDeliveries();
      setDeliveries(deliv);
      if (canManageUsers) {
        const [u, inv] = await Promise.all([fetchUsers(), fetchInvitations()]);
        setUsers(u);
        setInvitations(inv);
      }
    } catch {
      // Handled gracefully
    }
  }, [canManageUsers]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim()) return;
    setBusy(true);
    try {
      const res = await createInvitation({ email: inviteEmail.trim(), role: inviteRole });
      setLatestInviteToken(res.inviteToken);
      setInviteEmail('');
      onNotify(`Создано одноразовое приглашение для ${res.invitation.email}.`);
      await loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ошибка создания приглашения.');
    } finally {
      setBusy(false);
    }
  };

  const handleRoleChange = async (userId: string, nextRole: Exclude<UserRoleDto, 'owner'>) => {
    try {
      await updateUserRole(userId, nextRole);
      onNotify('Роль пользователя обновлена и записана в аудит.');
      await loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ошибка изменения роли.');
    }
  };

  const handleRevoke = async (userId: string, email: string) => {
    try {
      const count = await revokeUserSessions(userId);
      onNotify(`Отозвано сессий для ${email}: ${count}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ошибка отзыва сессий.');
    }
  };

  const handleVerifySmtp = async () => {
    setBusy(true);
    try {
      const res = await verifySmtpChannel();
      setSmtpResult({ ok: res.ok, detail: res.detail });
      onNotify(res.detail);
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyAllChannels = async () => {
    setBusy(true);
    try {
      const res = await verifyAllChannels();
      setChannelProbeResults(res.results);
      const okCount = Object.values(res.results).filter((item) => item.ok).length;
      const total = Object.keys(res.results).length;
      onNotify(`Проверка каналов завершена: подключено ${okCount} из ${total}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ошибка проверки каналов.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {canManageUsers && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-indigo-400" />
              <h2 className="text-sm font-semibold text-[#F1F5F9]">Пользователи, роли и приглашения</h2>
            </div>
            <button
              type="button"
              onClick={() => void loadData()}
              className="inline-flex items-center gap-1 rounded-md border border-[#2C3546] bg-[#161B24] px-2.5 py-1 text-[11px] font-medium text-[#CBD5E1] hover:text-white"
            >
              <RefreshCw className="h-3 w-3" />
              Обновить
            </button>
          </div>

          <form
            onSubmit={handleInvite}
            className="grid gap-2 rounded-xl border border-[#252B37] bg-[#12151B] p-3.5 text-xs md:grid-cols-12"
          >
            <input
              type="email"
              required
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="email сотрудника для приглашения…"
              className="rounded-lg border border-[#252B37] bg-[#0F1218] px-3 py-1.5 text-[#E6E9EF] placeholder-[#687387] focus:border-blue-500 focus:outline-none md:col-span-6"
            />
            <select
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as Exclude<UserRoleDto, 'owner'>)}
              className="rounded-lg border border-[#252B37] bg-[#0F1218] px-2.5 py-1.5 text-[#E6E9EF] focus:border-blue-500 focus:outline-none md:col-span-3"
            >
              <option value="employee">Сотрудник</option>
              <option value="manager">Менеджер</option>
              {currentUser.role === 'owner' && <option value="admin">Администратор</option>}
            </select>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 font-medium text-white hover:bg-indigo-500 disabled:opacity-50 md:col-span-3"
            >
              <UserPlus className="h-3.5 w-3.5" />
              Создать приглашение
            </button>
          </form>

          {latestInviteToken && (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-200">
              <p className="font-medium">Одноразовый токен приглашения (показывается один раз):</p>
              <code className="mt-1 block break-all rounded bg-[#0B0D11] px-2.5 py-1.5 font-mono text-[11px] text-emerald-300">
                {latestInviteToken}
              </code>
            </div>
          )}

          <div className="overflow-hidden rounded-xl border border-[#252B37] bg-[#12151B]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#252B37] bg-[#0F1218] text-[11px] text-[#7D879B]">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Пользователь</th>
                  <th className="px-4 py-2.5 font-medium">Роль</th>
                  <th className="px-4 py-2.5 text-right font-medium">Сессии</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E2430]">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="px-4 py-2.5">
                      <p className="font-medium text-[#E6E9EF]">{u.name}</p>
                      <p className="text-[11px] text-[#7D879B]">{u.email}</p>
                    </td>
                    <td className="px-4 py-2.5">
                      {u.role === 'owner' ? (
                        <span className="inline-flex items-center gap-1 font-medium text-amber-300">
                          <Shield className="h-3 w-3" />
                          {ROLE_LABELS[u.role]}
                        </span>
                      ) : (
                        <select
                          value={u.role}
                          disabled={currentUser.role === 'admin' && u.role === 'admin'}
                          onChange={(e) => void handleRoleChange(u.id, e.target.value as Exclude<UserRoleDto, 'owner'>)}
                          className="rounded border border-[#2B3344] bg-[#0F1218] px-2 py-1 text-[11px] text-[#E6E9EF] disabled:opacity-50"
                        >
                          <option value="employee">Сотрудник</option>
                          <option value="manager">Менеджер</option>
                          {currentUser.role === 'owner' && <option value="admin">Администратор</option>}
                        </select>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {u.id !== currentUser.id && u.role !== 'owner' && (
                        <button
                          type="button"
                          onClick={() => void handleRevoke(u.id, u.email)}
                          className="rounded border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-[11px] font-medium text-rose-300 hover:bg-rose-500/20"
                        >
                          Отозвать сессии
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {invitations.length > 0 && (
            <div className="rounded-xl border border-[#252B37] bg-[#12151B] p-3 text-xs">
              <p className="mb-2 text-[11px] font-medium text-[#8E98AC]">Последние приглашения ({invitations.length})</p>
              <div className="space-y-1.5">
                {invitations.slice(0, 6).map((inv, idx) => (
                  <div key={`${inv.email}-${idx}`} className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="text-[#CBD5E1]">{inv.email} · {ROLE_LABELS[inv.role]}</span>
                    <span className={inv.usedAt ? 'text-emerald-400' : 'text-amber-300'}>
                      {inv.usedAt ? 'Использовано' : `Активно до ${formatDateTime(inv.expiresAt)}`}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <MailCheck className="h-4 w-4 text-sky-400" />
            <h2 className="text-sm font-semibold text-[#F1F5F9]">Доставки внешних сообщений и проверка SMTP</h2>
          </div>
          {canManageUsers && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleVerifySmtp()}
                className="rounded-md border border-[#2C3546] bg-[#161B24] px-2.5 py-1 text-[11px] font-medium text-[#CBD5E1] hover:text-white disabled:opacity-50"
              >
                Проверить SMTP
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleVerifyAllChannels()}
                className="rounded-md border border-[#2C3546] bg-[#161B24] px-2.5 py-1 text-[11px] font-medium text-[#CBD5E1] hover:text-white disabled:opacity-50"
              >
                Проверить все каналы
              </button>
            </div>
          )}
        </div>

        {smtpResult && (
          <div
            className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs ${
              smtpResult.ok
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                : 'border-amber-500/30 bg-amber-500/10 text-amber-200'
            }`}
          >
            {smtpResult.ok ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <XCircle className="h-4 w-4 shrink-0" />}
            <span>{smtpResult.detail}</span>
          </div>
        )}

        {channelProbeResults && (
          <div className="grid gap-2 sm:grid-cols-2">
            {Object.entries(channelProbeResults).map(([channelKey, probe]) => (
              <div
                key={channelKey}
                className={`rounded-lg border px-3 py-2 text-xs ${
                  probe.ok
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                    : probe.state === 'error'
                      ? 'border-rose-500/30 bg-rose-500/10 text-rose-200'
                      : 'border-[#252B37] bg-[#12151B] text-[#9AA4B8]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-semibold uppercase">{channelKey}</span>
                  <span className="text-[11px]">{probe.state}</span>
                </div>
                <p className="mt-1 text-[11px] opacity-90">{probe.detail}</p>
              </div>
            ))}
          </div>
        )}

        {deliveries.length === 0 ? (
          <div className="rounded-xl border border-[#252B37] bg-[#12151B] p-4 text-xs text-[#8E98AC]">
            Журнал доставок пуст. Отправленные (или сохранённые локально) ответы клиентам появятся здесь.
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-[#252B37] bg-[#12151B]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#252B37] bg-[#0F1218] text-[11px] text-[#7D879B]">
                <tr>
                  <th className="px-4 py-2 font-medium">Канал</th>
                  <th className="px-4 py-2 font-medium">Получатель</th>
                  <th className="px-4 py-2 font-medium">Статус</th>
                  <th className="px-4 py-2 text-right font-medium">Время</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E2430]">
                {deliveries.slice(0, 12).map((d) => {
                  const st = DELIVERY_STATUS_META[d.status];
                  return (
                    <tr key={d.id}>
                      <td className="px-4 py-2 font-mono text-[11px] text-[#CBD5E1]">{d.channel}</td>
                      <td className="px-4 py-2 text-[11px] text-[#9AA4B8]">{d.recipient}</td>
                      <td className="px-4 py-2">
                        <span className={`text-[11px] font-medium ${st.className}`}>{st.label}</span>
                        {d.error && <p className="text-[10px] text-rose-300">{d.error}</p>}
                      </td>
                      <td className="px-4 py-2 text-right text-[11px] text-[#6E788B]">
                        {formatDateTime(d.updatedAt)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
