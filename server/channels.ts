import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import { scrubSensitiveConnectionInfo } from './database/protectedTables.ts';

const TELEGRAM_TOKEN_RE = /^\d+:[A-Za-z0-9_-]{4,128}$/;
const WHATSAPP_PHONE_ID_RE = /^\d{5,30}$/;
const MAX_WHATSAPP_WEBHOOK_BATCH = 50;

function safeErrorText(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : fallback;
  return scrubSensitiveConnectionInfo(raw).slice(0, 240);
}

function containsCrlf(value: string): boolean {
  return /[\r\n\0]/.test(value);
}

export type ChannelId = 'email' | 'telegram' | 'whatsapp' | 'crm_webhook';
export type ChannelConnectionState = 'connected' | 'configured' | 'disconnected' | 'error';

export interface ChannelAdapterStatus {
  id: ChannelId;
  name: string;
  configured: boolean;
  state: ChannelConnectionState;
  details: string;
  lastError?: string;
}

export interface ChannelSendResult {
  delivered: boolean;
  providerConfigured: boolean;
  deliveryStatus: 'sent' | 'failed' | 'local_only';
  externalMessageId?: string;
  error?: string;
  note: string;
}

export interface ParsedInboundMessage {
  channel: ChannelId;
  externalMessageId: string;
  senderExternalId: string;
  senderName?: string;
  text: string;
  clientId?: string;
  rawType?: string;
}

export interface ParsedDeliveryStatus {
  channel: ChannelId;
  externalMessageId: string;
  status: 'sent' | 'delivered' | 'read' | 'failed';
  error?: string;
}

function getSmtpConfig() {
  const host = process.env.SMTP_HOST?.trim();
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS?.trim();
  const port = Number(process.env.SMTP_PORT || 587);
  const secure = process.env.SMTP_SECURE === 'true' || port === 465;
  const from = process.env.SMTP_FROM?.trim() || user || '';
  if (!host || !user || !pass) return null;
  return { host, port, secure, user, pass, from };
}

function getWhatsAppConfig() {
  const token =
    process.env.WHATSAPP_API_TOKEN?.trim() ||
    process.env.WHATSAPP_TOKEN?.trim() ||
    process.env.WHATSAPP_ACCESS_TOKEN?.trim() ||
    '';
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() || '';
  if (!token || !phoneId || !WHATSAPP_PHONE_ID_RE.test(phoneId)) return null;
  return { token, phoneId };
}

let cachedSmtpHealth: { state: ChannelConnectionState; checkedAt: number; error?: string } | null = null;
let cachedTelegramHealth: { state: ChannelConnectionState; checkedAt: number; detail?: string; error?: string } | null = null;
let cachedWhatsAppHealth: { state: ChannelConnectionState; checkedAt: number; detail?: string; error?: string } | null = null;

export function getChannelStatuses(): ChannelAdapterStatus[] {
  const smtp = getSmtpConfig();
  const tgOk = Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim());
  const wa = getWhatsAppConfig();
  const crmOk = Boolean(process.env.CRM_WEBHOOK_SECRET?.trim());

  const emailState: ChannelConnectionState = !smtp
    ? 'disconnected'
    : cachedSmtpHealth && Date.now() - cachedSmtpHealth.checkedAt < 10 * 60_000
      ? cachedSmtpHealth.state
      : 'configured';

  const tgState: ChannelConnectionState = !tgOk
    ? 'disconnected'
    : cachedTelegramHealth && Date.now() - cachedTelegramHealth.checkedAt < 10 * 60_000
      ? cachedTelegramHealth.state
      : 'configured';

  const waState: ChannelConnectionState = !wa
    ? 'disconnected'
    : cachedWhatsAppHealth && Date.now() - cachedWhatsAppHealth.checkedAt < 10 * 60_000
      ? cachedWhatsAppHealth.state
      : 'configured';

  return [
    {
      id: 'email',
      name: 'Email (SMTP)',
      configured: Boolean(smtp),
      state: emailState,
      details: !smtp
        ? 'Не заданы SMTP_HOST / SMTP_USER / SMTP_PASS'
        : emailState === 'connected'
          ? `SMTP подключён и проверен (${smtp.host}:${smtp.port})`
          : emailState === 'error'
            ? `Ошибка SMTP: ${cachedSmtpHealth?.error || 'проверьте учётные данные'}`
            : `SMTP настроен (${smtp.host}:${smtp.port}), проверка не выполнялась`,
      lastError: emailState === 'error' ? cachedSmtpHealth?.error : undefined,
    },
    {
      id: 'telegram',
      name: 'Telegram Bot API',
      configured: tgOk,
      state: tgState,
      details: !tgOk
        ? 'Не задан TELEGRAM_BOT_TOKEN'
        : tgState === 'connected' && cachedTelegramHealth?.detail
          ? cachedTelegramHealth.detail
          : tgState === 'error'
            ? `Ошибка Telegram API: ${cachedTelegramHealth?.error || 'проверьте токен'}`
            : process.env.TELEGRAM_WEBHOOK_SECRET?.trim()
              ? 'Токен бота и секрет webhook заданы (живой getMe ещё не выполнен)'
              : 'Токен бота задан (TELEGRAM_WEBHOOK_SECRET не задан — входящий webhook заблокирован)',
      lastError: tgState === 'error' ? cachedTelegramHealth?.error : undefined,
    },
    {
      id: 'whatsapp',
      name: 'WhatsApp Business Cloud API',
      configured: Boolean(wa),
      state: waState,
      details: !wa
        ? 'Не заданы WHATSAPP_API_TOKEN / WHATSAPP_PHONE_NUMBER_ID'
        : waState === 'connected' && cachedWhatsAppHealth?.detail
          ? cachedWhatsAppHealth.detail
          : waState === 'error'
            ? `Ошибка WhatsApp Cloud API: ${cachedWhatsAppHealth?.error || 'проверьте токен и Phone ID'}`
            : process.env.WHATSAPP_APP_SECRET?.trim()
              ? 'Токен, Phone ID и App Secret заданы (проверка Graph API ещё не выполнена)'
              : 'Токен и Phone ID заданы (WHATSAPP_APP_SECRET не задан — входящий webhook заблокирован)',
      lastError: waState === 'error' ? cachedWhatsAppHealth?.error : undefined,
    },
    {
      id: 'crm_webhook',
      name: 'Входящие вебхуки CRM',
      configured: crmOk,
      state: crmOk ? 'configured' : 'disconnected',
      details: crmOk ? 'Секрет подписи задан (raw-body HMAC-SHA256)' : 'Не задан CRM_WEBHOOK_SECRET',
    },
  ];
}

/**
 * Verifies webhook signatures strictly against exact raw HTTP request bytes (Buffer).
 * Never reconstructs bodies via JSON.stringify(req.body).
 */
export function verifyWebhookSignatureRaw(
  channel: ChannelId,
  rawBody: Buffer,
  signatureHeader: string | undefined,
  timestampHeader?: string | undefined,
  maxAgeSec = 300,
): { valid: boolean; reason?: string } {
  const secret =
    channel === 'crm_webhook'
      ? process.env.CRM_WEBHOOK_SECRET?.trim()
      : channel === 'whatsapp'
        ? process.env.WHATSAPP_APP_SECRET?.trim()
        : channel === 'telegram'
          ? process.env.TELEGRAM_WEBHOOK_SECRET?.trim()
          : undefined;

  if (!secret) {
    return { valid: false, reason: `Секрет проверки подписи для канала ${channel} не настроен на сервере.` };
  }
  if (!signatureHeader || !signatureHeader.trim()) {
    return { valid: false, reason: 'Отсутствует заголовок подписи webhook.' };
  }

  // Optional replay-protection window when a webhook sender includes a Unix/ISO timestamp header
  if (timestampHeader && timestampHeader.trim()) {
    const rawTs = timestampHeader.trim();
    const tsMs = /^\d+$/.test(rawTs) ? Number(rawTs) * (rawTs.length <= 10 ? 1000 : 1) : Date.parse(rawTs);
    if (!Number.isFinite(tsMs) || Math.abs(Date.now() - tsMs) > maxAgeSec * 1000) {
      return { valid: false, reason: 'Временная метка webhook устарела или некорректна (replay protection).' };
    }
  }

  if (channel === 'telegram') {
    const a = Buffer.from(signatureHeader.trim(), 'utf8');
    const b = Buffer.from(secret, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { valid: false, reason: 'Неверный секретный токен Telegram webhook.' };
    }
    return { valid: true };
  }

  if (!Buffer.isBuffer(rawBody) || rawBody.length === 0) {
    return { valid: false, reason: 'Пустое raw-тело запроса — проверка HMAC невозможна.' };
  }

  const expectedHex = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const provided = signatureHeader.replace(/^sha256=/i, '').trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(provided)) {
    return { valid: false, reason: 'Некорректный формат HMAC-SHA256 заголовка.' };
  }
  const a = Buffer.from(provided, 'hex');
  const b = Buffer.from(expectedHex, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { valid: false, reason: 'HMAC-подпись webhook не совпала с raw-байтами тела запроса.' };
  }
  return { valid: true };
}

/**
 * Backward-compatible string wrapper that hashes exact UTF-8 bytes.
 */
export function verifyWebhookSignature(
  channel: ChannelId,
  rawBody: string,
  signatureHeader: string | undefined,
): { valid: boolean; reason?: string } {
  return verifyWebhookSignatureRaw(channel, Buffer.from(rawBody, 'utf8'), signatureHeader);
}

export function parseTelegramUpdate(body: Record<string, unknown>): ParsedInboundMessage | null {
  const msg = (body.message || body.edited_message || body.channel_post) as Record<string, unknown> | undefined;
  if (!msg) return null;
  const chat = msg.chat as Record<string, unknown> | undefined;
  const from = msg.from as Record<string, unknown> | undefined;
  const chatId = chat?.id !== undefined ? String(chat.id) : '';
  const msgId = msg.message_id !== undefined ? String(msg.message_id) : '';
  const text = typeof msg.text === 'string'
    ? msg.text.trim()
    : typeof msg.caption === 'string'
      ? msg.caption.trim()
      : '';
  if (!chatId || !msgId) return null;
  const senderName = [from?.first_name, from?.last_name].filter((v) => typeof v === 'string' && v.trim()).join(' ').trim()
    || (typeof from?.username === 'string' ? `@${from.username}` : undefined);
  return {
    channel: 'telegram',
    externalMessageId: `tg:${chatId}:${msgId}`,
    senderExternalId: chatId,
    senderName,
    text: text.slice(0, 2000) || '(вложение без текста)',
    rawType: typeof msg.text === 'string' ? 'text' : 'media',
  };
}

export function parseWhatsAppWebhook(body: Record<string, unknown>): {
  messages: ParsedInboundMessage[];
  statuses: ParsedDeliveryStatus[];
} {
  const messages: ParsedInboundMessage[] = [];
  const statuses: ParsedDeliveryStatus[] = [];
  const entries = Array.isArray(body.entry) ? body.entry : [];

  for (const entry of entries) {
    const changes = Array.isArray((entry as Record<string, unknown>)?.changes)
      ? ((entry as Record<string, unknown>).changes as Array<Record<string, unknown>>)
      : [];
    for (const change of changes) {
      const value = change.value as Record<string, unknown> | undefined;
      if (!value) continue;

      const contacts = Array.isArray(value.contacts) ? (value.contacts as Array<Record<string, unknown>>) : [];
      const contactNames = new Map<string, string>();
      for (const c of contacts) {
        const waId = typeof c.wa_id === 'string' ? c.wa_id : '';
        const profileName = (c.profile as Record<string, unknown> | undefined)?.name;
        if (waId && typeof profileName === 'string') {
          contactNames.set(waId, profileName);
        }
      }

      if (Array.isArray(value.messages)) {
        for (const rawMsg of value.messages as Array<Record<string, unknown>>) {
          if (messages.length >= MAX_WHATSAPP_WEBHOOK_BATCH) break;
          const msgId = typeof rawMsg.id === 'string' ? rawMsg.id : '';
          const from = typeof rawMsg.from === 'string' ? rawMsg.from : '';
          const type = typeof rawMsg.type === 'string' ? rawMsg.type : 'text';
          const textBody = (rawMsg.text as Record<string, unknown> | undefined)?.body;
          const buttonText = (rawMsg.button as Record<string, unknown> | undefined)?.text;
          const text = typeof textBody === 'string'
            ? textBody.trim()
            : typeof buttonText === 'string'
              ? buttonText.trim()
              : `[${type}]`;
          if (!msgId || !from) continue;
          messages.push({
            channel: 'whatsapp',
            externalMessageId: msgId,
            senderExternalId: from,
            senderName: contactNames.get(from),
            text: text.slice(0, 2000),
            rawType: type,
          });
        }
      }

      if (Array.isArray(value.statuses)) {
        for (const rawSt of value.statuses as Array<Record<string, unknown>>) {
          if (statuses.length >= MAX_WHATSAPP_WEBHOOK_BATCH) break;
          const extId = typeof rawSt.id === 'string' ? rawSt.id : '';
          const st = typeof rawSt.status === 'string' ? rawSt.status : '';
          if (!extId || !['sent', 'delivered', 'read', 'failed'].includes(st)) continue;
          const errors = Array.isArray(rawSt.errors) ? (rawSt.errors as Array<Record<string, unknown>>) : [];
          const errMsg = errors[0]?.title || errors[0]?.message;
          statuses.push({
            channel: 'whatsapp',
            externalMessageId: extId,
            status: st as ParsedDeliveryStatus['status'],
            error: typeof errMsg === 'string' ? scrubSensitiveConnectionInfo(errMsg).slice(0, 240) : undefined,
          });
        }
      }
    }
  }

  return { messages, statuses };
}

export function parseCrmWebhook(body: Record<string, unknown>): ParsedInboundMessage | null {
  const externalMessageId =
    (typeof body.externalMessageId === 'string' && body.externalMessageId.trim()) ||
    (typeof body.eventId === 'string' && body.eventId.trim()) ||
    (typeof body.id === 'string' && body.id.trim()) ||
    '';
  const text =
    (typeof body.text === 'string' && body.text.trim()) ||
    (typeof body.message === 'string' && body.message.trim()) ||
    (typeof body.summary === 'string' && body.summary.trim()) ||
    '';
  if (!text) return null;
  const senderExternalId =
    (typeof body.senderId === 'string' && body.senderId.trim()) ||
    (typeof body.contactEmail === 'string' && body.contactEmail.trim()) ||
    (typeof body.clientId === 'string' && body.clientId.trim()) ||
    'crm-external';
  return {
    channel: 'crm_webhook',
    externalMessageId: externalMessageId || `crm:${crypto.createHash('sha256').update(JSON.stringify(body)).digest('hex').slice(0, 24)}`,
    senderExternalId,
    senderName: typeof body.senderName === 'string' ? body.senderName.trim() : undefined,
    text: text.slice(0, 2000),
    clientId: typeof body.clientId === 'string' && body.clientId.trim() ? body.clientId.trim() : undefined,
  };
}

export async function verifySmtpConnection(): Promise<{ ok: boolean; state: ChannelConnectionState; detail: string }> {
  const smtp = getSmtpConfig();
  if (!smtp) {
    cachedSmtpHealth = { state: 'disconnected', checkedAt: Date.now() };
    return { ok: false, state: 'disconnected', detail: 'SMTP не настроен (SMTP_HOST / SMTP_USER / SMTP_PASS).' };
  }
  try {
    const transporter = nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      auth: { user: smtp.user, pass: smtp.pass },
      connectionTimeout: 10_000,
    });
    await transporter.verify();
    cachedSmtpHealth = { state: 'connected', checkedAt: Date.now() };
    return { ok: true, state: 'connected', detail: `SMTP-соединение подтверждено (${smtp.host}:${smtp.port}).` };
  } catch (err) {
    const msg = safeErrorText(err, 'Ошибка проверки SMTP.');
    cachedSmtpHealth = { state: 'error', checkedAt: Date.now(), error: msg };
    return { ok: false, state: 'error', detail: msg };
  }
}

export async function verifyTelegramConnection(
  fetchFn: typeof fetch = fetch,
): Promise<{ ok: boolean; state: ChannelConnectionState; detail: string }> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) {
    cachedTelegramHealth = { state: 'disconnected', checkedAt: Date.now() };
    return { ok: false, state: 'disconnected', detail: 'Telegram Bot API не настроен (TELEGRAM_BOT_TOKEN).' };
  }
  if (!TELEGRAM_TOKEN_RE.test(token)) {
    const msg = 'Некорректный формат TELEGRAM_BOT_TOKEN.';
    cachedTelegramHealth = { state: 'error', checkedAt: Date.now(), error: msg };
    return { ok: false, state: 'error', detail: msg };
  }
  try {
    const res = await fetchFn(`https://api.telegram.org/bot${token}/getMe`, {
      signal: AbortSignal.timeout(8_000),
    });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      result?: { username?: string };
      description?: string;
    };
    if (!res.ok || !json.ok) {
      const msg = safeErrorText(json.description, `Telegram HTTP ${res.status}`);
      cachedTelegramHealth = { state: 'error', checkedAt: Date.now(), error: msg };
      return { ok: false, state: 'error', detail: msg };
    }
    const detail = `Telegram Bot API подключён (@${json.result?.username || 'bot'}).`;
    cachedTelegramHealth = { state: 'connected', checkedAt: Date.now(), detail };
    return { ok: true, state: 'connected', detail };
  } catch (err) {
    const msg = safeErrorText(err, 'Сбой сети при проверке Telegram API.');
    cachedTelegramHealth = { state: 'error', checkedAt: Date.now(), error: msg };
    return { ok: false, state: 'error', detail: msg };
  }
}

export async function verifyWhatsAppConnection(
  fetchFn: typeof fetch = fetch,
): Promise<{ ok: boolean; state: ChannelConnectionState; detail: string }> {
  const wa = getWhatsAppConfig();
  if (!wa) {
    cachedWhatsAppHealth = { state: 'disconnected', checkedAt: Date.now() };
    return {
      ok: false,
      state: 'disconnected',
      detail: 'WhatsApp Cloud API не настроен (WHATSAPP_API_TOKEN / WHATSAPP_PHONE_NUMBER_ID).',
    };
  }
  try {
    const res = await fetchFn(
      `https://graph.facebook.com/v20.0/${wa.phoneId}?fields=id,display_phone_number`,
      {
        headers: { Authorization: `Bearer ${wa.token}` },
        signal: AbortSignal.timeout(8_000),
      },
    );
    const json = (await res.json().catch(() => ({}))) as {
      id?: string;
      display_phone_number?: string;
      error?: { message?: string };
    };
    if (!res.ok) {
      const msg = safeErrorText(json.error?.message, `WhatsApp Graph API HTTP ${res.status}`);
      cachedWhatsAppHealth = { state: 'error', checkedAt: Date.now(), error: msg };
      return { ok: false, state: 'error', detail: msg };
    }
    const detail = `WhatsApp Cloud API подключён (${json.display_phone_number || json.id || wa.phoneId}).`;
    cachedWhatsAppHealth = { state: 'connected', checkedAt: Date.now(), detail };
    return { ok: true, state: 'connected', detail };
  } catch (err) {
    const msg = safeErrorText(err, 'Сбой сети при проверке WhatsApp API.');
    cachedWhatsAppHealth = { state: 'error', checkedAt: Date.now(), error: msg };
    return { ok: false, state: 'error', detail: msg };
  }
}

export async function verifyChannelConnections(
  channel?: ChannelId,
  fetchFn: typeof fetch = fetch,
): Promise<{
  checkedAt: string;
  results: Record<ChannelId, { ok: boolean; state: ChannelConnectionState; detail: string }>;
  channels: ChannelAdapterStatus[];
}> {
  const results = {} as Record<ChannelId, { ok: boolean; state: ChannelConnectionState; detail: string }>;
  if (!channel || channel === 'email') {
    results.email = await verifySmtpConnection();
  }
  if (!channel || channel === 'telegram') {
    results.telegram = await verifyTelegramConnection(fetchFn);
  }
  if (!channel || channel === 'whatsapp') {
    results.whatsapp = await verifyWhatsAppConnection(fetchFn);
  }
  if (!channel || channel === 'crm_webhook') {
    const crmOk = Boolean(process.env.CRM_WEBHOOK_SECRET?.trim());
    results.crm_webhook = {
      ok: crmOk,
      state: crmOk ? 'configured' : 'disconnected',
      detail: crmOk
        ? 'Секрет CRM_WEBHOOK_SECRET задан (входящий HMAC-SHA256 активен).'
        : 'CRM_WEBHOOK_SECRET не задан.',
    };
  }
  return {
    checkedAt: new Date().toISOString(),
    results,
    channels: getChannelStatuses(),
  };
}

export async function sendEmailSmtp(params: {
  recipient: string;
  subject?: string;
  text: string;
}): Promise<ChannelSendResult> {
  const smtp = getSmtpConfig();
  if (!smtp) {
    return {
      delivered: false,
      providerConfigured: false,
      deliveryStatus: 'local_only',
      note: 'SMTP не настроен на сервере — письмо сохранено только локально в CRM.',
    };
  }
  if (!params.recipient || containsCrlf(params.recipient) || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(params.recipient.trim())) {
    return {
      delivered: false,
      providerConfigured: true,
      deliveryStatus: 'failed',
      error: 'Некорректный email получателя.',
      note: 'Отправка email отклонена: укажите корректный адрес получателя.',
    };
  }
  const safeSubject = (params.subject ?? '').trim();
  if (containsCrlf(safeSubject)) {
    return {
      delivered: false,
      providerConfigured: true,
      deliveryStatus: 'failed',
      error: 'Недопустимые управляющие символы в теме письма.',
      note: 'Отправка email отклонена из-за попытки инъекции заголовков.',
    };
  }
  try {
    const transporter = nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      auth: { user: smtp.user, pass: smtp.pass },
      connectionTimeout: 10_000,
    });
    const info = await transporter.sendMail({
      from: smtp.from,
      to: params.recipient.trim(),
      subject: safeSubject || 'Сообщение от компании',
      text: params.text,
    });
    cachedSmtpHealth = { state: 'connected', checkedAt: Date.now() };
    return {
      delivered: true,
      providerConfigured: true,
      deliveryStatus: 'sent',
      externalMessageId: info.messageId,
      note: `Письмо передано SMTP-серверу (${info.messageId}).`,
    };
  } catch (err) {
    const msg = safeErrorText(err, 'Ошибка SMTP-отправки.');
    cachedSmtpHealth = { state: 'error', checkedAt: Date.now(), error: msg };
    return {
      delivered: false,
      providerConfigured: true,
      deliveryStatus: 'failed',
      error: msg,
      note: 'SMTP-провайдер вернул ошибку отправки.',
    };
  }
}

export async function sendExternalMessage(
  params: {
    channel: ChannelId;
    recipient: string;
    subject?: string;
    text: string;
  },
  fetchFn: typeof fetch = fetch,
): Promise<ChannelSendResult> {
  if (params.channel === 'email') {
    return sendEmailSmtp(params);
  }

  if (params.channel === 'telegram') {
    const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
    if (!token) {
      return {
        delivered: false,
        providerConfigured: false,
        deliveryStatus: 'local_only',
        note: 'Канал Telegram Bot API не подключён — отправка не выполнялась.',
      };
    }
    if (!TELEGRAM_TOKEN_RE.test(token)) {
      return {
        delivered: false,
        providerConfigured: true,
        deliveryStatus: 'failed',
        error: 'Некорректный формат TELEGRAM_BOT_TOKEN.',
        note: 'Отправка в Telegram отклонена из-за неверного формата токена.',
      };
    }
    try {
      const res = await fetchFn(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: params.recipient, text: params.text }),
        signal: AbortSignal.timeout(8_000),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        result?: { message_id?: number };
        description?: string;
      };
      if (!res.ok || !json.ok) {
        return {
          delivered: false,
          providerConfigured: true,
          deliveryStatus: 'failed',
          error: safeErrorText(json.description, `Telegram HTTP ${res.status}`),
          note: 'Провайдер Telegram вернул ошибку доставки.',
        };
      }
      return {
        delivered: true,
        providerConfigured: true,
        deliveryStatus: 'sent',
        externalMessageId: String(json.result?.message_id ?? ''),
        note: 'Доставлено через Telegram Bot API.',
      };
    } catch (err) {
      return {
        delivered: false,
        providerConfigured: true,
        deliveryStatus: 'failed',
        error: safeErrorText(err, 'Сбой сети при обращении к Telegram API.'),
        note: 'Доставка в Telegram завершилась ошибкой.',
      };
    }
  }

  if (params.channel === 'whatsapp') {
    const wa = getWhatsAppConfig();
    if (!wa) {
      return {
        delivered: false,
        providerConfigured: false,
        deliveryStatus: 'local_only',
        note: 'Канал WhatsApp Business Cloud API не подключён — отправка не выполнялась.',
      };
    }
    try {
      const res = await fetchFn(`https://graph.facebook.com/v20.0/${wa.phoneId}/messages`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${wa.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: params.recipient,
          type: 'text',
          text: { body: params.text },
        }),
        signal: AbortSignal.timeout(8_000),
      });
      const json = (await res.json().catch(() => ({}))) as {
        messages?: Array<{ id?: string }>;
        error?: { message?: string };
      };
      if (!res.ok) {
        return {
          delivered: false,
          providerConfigured: true,
          deliveryStatus: 'failed',
          error: safeErrorText(json.error?.message, `WhatsApp HTTP ${res.status}`),
          note: 'Провайдер WhatsApp вернул ошибку доставки.',
        };
      }
      return {
        delivered: true,
        providerConfigured: true,
        deliveryStatus: 'sent',
        externalMessageId: json.messages?.[0]?.id,
        note: 'Отправлено через WhatsApp Business Cloud API (ожидается callback статуса доставки).',
      };
    } catch (err) {
      return {
        delivered: false,
        providerConfigured: true,
        deliveryStatus: 'failed',
        error: safeErrorText(err, 'Сбой сети при обращении к WhatsApp API.'),
        note: 'Доставка в WhatsApp завершилась ошибкой.',
      };
    }
  }

  return {
    delivered: false,
    providerConfigured: false,
    deliveryStatus: 'local_only',
    note: `Канал ${params.channel} работает только на приём — сообщение сохранено локально в CRM.`,
  };
}
