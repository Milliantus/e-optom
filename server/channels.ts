import crypto from 'node:crypto';
import nodemailer from 'nodemailer';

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

let cachedSmtpHealth: { state: ChannelConnectionState; checkedAt: number; error?: string } | null = null;

export function getChannelStatuses(): ChannelAdapterStatus[] {
  const smtp = getSmtpConfig();
  const tgOk = Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim());
  const waOk = Boolean(process.env.WHATSAPP_API_TOKEN?.trim() && process.env.WHATSAPP_PHONE_NUMBER_ID?.trim());
  const crmOk = Boolean(process.env.CRM_WEBHOOK_SECRET?.trim());

  const emailState: ChannelConnectionState = !smtp
    ? 'disconnected'
    : cachedSmtpHealth && Date.now() - cachedSmtpHealth.checkedAt < 10 * 60_000
      ? cachedSmtpHealth.state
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
      state: tgOk ? 'configured' : 'disconnected',
      details: tgOk
        ? process.env.TELEGRAM_WEBHOOK_SECRET?.trim()
          ? 'Токен бота и секрет webhook заданы'
          : 'Токен бота задан (TELEGRAM_WEBHOOK_SECRET не задан — входящий webhook заблокирован)'
        : 'Не задан TELEGRAM_BOT_TOKEN',
    },
    {
      id: 'whatsapp',
      name: 'WhatsApp Business Cloud API',
      configured: waOk,
      state: waOk ? 'configured' : 'disconnected',
      details: waOk
        ? process.env.WHATSAPP_APP_SECRET?.trim()
          ? 'Токен, Phone ID и App Secret заданы'
          : 'Токен и Phone ID заданы (WHATSAPP_APP_SECRET не задан — входящий webhook заблокирован)'
        : 'Не заданы WHATSAPP_API_TOKEN / WHATSAPP_PHONE_NUMBER_ID',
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
          const extId = typeof rawSt.id === 'string' ? rawSt.id : '';
          const st = typeof rawSt.status === 'string' ? rawSt.status : '';
          if (!extId || !['sent', 'delivered', 'read', 'failed'].includes(st)) continue;
          const errors = Array.isArray(rawSt.errors) ? (rawSt.errors as Array<Record<string, unknown>>) : [];
          const errMsg = errors[0]?.title || errors[0]?.message;
          statuses.push({
            channel: 'whatsapp',
            externalMessageId: extId,
            status: st as ParsedDeliveryStatus['status'],
            error: typeof errMsg === 'string' ? errMsg : undefined,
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
    const msg = err instanceof Error ? err.message : 'Ошибка проверки SMTP.';
    cachedSmtpHealth = { state: 'error', checkedAt: Date.now(), error: msg };
    return { ok: false, state: 'error', detail: msg };
  }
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
  if (!params.recipient || !params.recipient.includes('@')) {
    return {
      delivered: false,
      providerConfigured: true,
      deliveryStatus: 'failed',
      error: 'Некорректный email получателя.',
      note: 'Отправка email отклонена: укажите корректный адрес получателя.',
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
      to: params.recipient,
      subject: params.subject?.trim() || 'Сообщение от компании',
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
    const msg = err instanceof Error ? err.message : 'Ошибка SMTP-отправки.';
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

export async function sendExternalMessage(params: {
  channel: ChannelId;
  recipient: string;
  subject?: string;
  text: string;
}): Promise<ChannelSendResult> {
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
    try {
      const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: params.recipient, text: params.text }),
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
          error: json.description || `Telegram HTTP ${res.status}`,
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
        error: err instanceof Error ? err.message : 'Сбой сети при обращении к Telegram API.',
        note: 'Доставка в Telegram завершилась ошибкой.',
      };
    }
  }

  if (params.channel === 'whatsapp') {
    const token = process.env.WHATSAPP_API_TOKEN?.trim();
    const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
    if (!token || !phoneId) {
      return {
        delivered: false,
        providerConfigured: false,
        deliveryStatus: 'local_only',
        note: 'Канал WhatsApp Business Cloud API не подключён — отправка не выполнялась.',
      };
    }
    try {
      const res = await fetch(`https://graph.facebook.com/v20.0/${phoneId}/messages`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: params.recipient,
          type: 'text',
          text: { body: params.text },
        }),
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
          error: json.error?.message || `WhatsApp HTTP ${res.status}`,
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
        error: err instanceof Error ? err.message : 'Сбой сети при обращении к WhatsApp API.',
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
