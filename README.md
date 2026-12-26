# Карта компании — Business OS (Company AI Operating System)

Интерактивная бизнес-система с центральным AI-агентом **Company AI**, обязательной серверной авторизацией и RBAC, строгой изоляцией рабочих пространств, серверным хранилищем **SQLite (WAL, dev/demo)** и **PostgreSQL / Cloud SQL** (через общий async-интерфейс `CompanyStorage` и 15-табличный мигратор), фоновым обработчиком событий с арендой задач и внешними очередями (**EventWorker + Cloud Tasks / Pub/Sub**), гибридным AI-анализатором событий, ограниченным циклом вызова инструментов (**32 инструмента**), 9-состояний машиной одобрений, честными адаптерами внешних каналов и неизменяемым журналом аудита.

## Архитектура

- **Frontend (`src/`)**: React 19 + TypeScript + Vite 8 + Tailwind CSS v4.
  - `src/components/auth/AuthGate.tsx`: экран входа, однократной инициализации владельца и принятия приглашения. Сессионный Bearer-токен хранится **только в оперативной памяти JS** (`src/services/authClient.ts`), без `localStorage` и `sessionStorage`.
  - Интерактивная карта компании (`CompanyMap`), 11 функциональных модулей + пользовательские модули, CRUD, аналитика, граф связей.
  - `src/services/serverDataService.ts`: явные состояния синхронизации (`saved` | `saving` | `conflict` | `failed` | `offline`), **3-way merge** при `409 Conflict` и локальная очередь отложенных изменений (только данные, без токенов).
  - **AI-центр (`AiCenterView`)**: честный статус хранилища (SQLite dev/demo vs PostgreSQL), движка выполнения (`local_in_process_worker` vs Cloud Tasks/Pub/Sub), живые проверки каналов (`POST /api/channels/verify`), 9-состояний одобрений с ручным восстановлением (`owner`/`admin`), панель пользователей/приглашений/SMTP/каналов/доставок (`UsersAndChannelsPanel`), память компании, резервные копии и неизменяемый аудит.
  - **Панель Company AI (`CompanyAiDrawer`)**: диалог с честным отображением жизненного цикла инструментов (`proposed`, `called`, `executed`, `approval_required`, `denied`, `failed`, `delivered_externally`).
- **Backend (`server.ts`, `server/`)**: Express + Node.js `>=22.5.0`.
  - `server/auth.ts`: RBAC (`owner` | `admin` | `manager` | `employee`), `requireAuth`, `requireCapability`, `requireRoles`, `verifyOwnerSetupToken`, rate-limit входа (`POST /api/auth/login`). Публичная регистрация (`POST /api/auth/register`) отключена (`403`).
  - `server/db.ts` и `server/database/postgresStorage.ts`: единый async-контракт `CompanyStorage` с таблицами `workspaces`, `backups`, `company_memory`, `events` (с `lease_owner`/`lease_expires_at`), `workflow_runs`, `approvals` (9 состояний, SHA-256 `payload_hash`, `expires_at`, `executed_once`), `immutable_audit` (триггеры блокируют `UPDATE`/`DELETE`), `idempotency_keys`, `provider_webhooks`, `users` (`scrypt`), `sessions` (SHA-256 + `revoked_at`), `invitations`, `channel_bindings`, `message_deliveries`.
  - `server/database/`: `postgresSchema.sql` (PostgreSQL 15+ с триггерами неизменяемого аудита), `postgresConfig.ts` (структурированные переменные `SQL_HOST`/`SQL_PORT`/`SQL_USER`/`SQL_PASSWORD`/`SQL_DB_NAME`/`CLOUD_SQL_INSTANCE`) и неразрушающий мигратор `migrateSqliteToPostgres.ts`.
  - `server/agentTools.ts`: **32 инструмента** с пробросом `workspaceId`, проверкой `hasCapability()`, идемпотентностью (`${wsId}:${key}`) и записью `message_deliveries`.
  - `server/aiEventAnalyzer.ts`: гибридный детерминированный + Gemini Interactions API анализатор событий со структурированным выводом и явными флагами `insufficientEvidence` / `needsHumanAttention`.
  - `server/orchestrator.ts`: ограниченный и наблюдаемый цикл вызова инструментов Gemini (`maxRounds=5`, `maxToolCalls=10`, защита от зацикливания, точное сохранение `call_id` и `steps`).
  - `server/worker.ts`: `EventWorker` с lease-арендой для предотвращения двойного исполнения и восстановлением просроченных аренд; честно сообщает `local_in_process_worker`, когда Cloud Tasks/Pub/Sub не настроены.
  - `server/channels.ts`: проверка HMAC-подписей по сырым байтам `Buffer`, парсеры Telegram Update, WhatsApp Cloud API (входящие + `statuses[]`), CRM webhook и реальная отправка Email через `nodemailer` (при настроенных `SMTP_*`).
  - `server.ts`: `X-Request-Id`, структурированное JSON-логирование, graceful shutdown, санитизированный `/api/health` и обязательная защита всех бизнес-маршрутов.

## Быстрый старт

1. Установите зависимости (требуется Node.js `>=22.5.0`):
   ```bash
   npm install
   ```
2. Скопируйте `.env.example` в `.env` и заполните нужные переменные (секреты не коммитятся):
   ```bash
   cp .env.example .env
   ```
   Основные переменные окружения:
   - `GEMINI_API_KEY` — ключ Gemini API (серверная сторона).
   - `OWNER_SETUP_TOKEN` — опциональный одноразовый токен для `POST /api/auth/setup-owner` (рекомендуется в production).
   - `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` — Telegram Bot API (`getMe` probe + отправка) и проверка заголовка `X-Telegram-Bot-Api-Secret-Token`.
   - `WHATSAPP_API_TOKEN` (алиасы `WHATSAPP_TOKEN`, `WHATSAPP_ACCESS_TOKEN`), `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET` — WhatsApp Cloud API и raw-body HMAC-SHA256.
   - `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` — реальный SMTP (`nodemailer`).
   - `CRM_WEBHOOK_SECRET` — CRM inbound webhook (raw-body HMAC-SHA256).
   - `SQL_HOST`, `SQL_PORT`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`, `CLOUD_SQL_INSTANCE` — параметры PostgreSQL / Cloud SQL (по умолчанию не настроены; в `NODE_ENV=development` используется локальный SQLite, в `production` при отсутствии Postgres сервер fail-closed).
   - `CLOUD_TASKS_QUEUE`, `PUBSUB_TOPIC`, `WORKER_PUSH_SECRET` — параметры внешней очереди и HMAC-подпись для `/api/worker/push` (при отсутствии настроек используется `local_in_process_worker`).
3. Запустите dev-сервер:
   ```bash
   npm run dev
   ```
   При первом открытии приложения выполните **однократную инициализацию владельца** (`POST /api/auth/setup-owner`). После создания первого владельца форма навсегда блокируется, и новые пользователи добавляются только по одноразовому приглашению.
4. Проверьте типы, сборку (frontend + backend bundle) и полный набор тестов:
   ```bash
   npm run lint
   npm run build
   npm test
   ```
5. Продакшн-сборка и запуск:
   ```bash
   npm run build        # собирает dist/ (Vite) и dist-server/server.mjs (esbuild)
   npm start            # node dist-server/server.mjs
   ```

## Миграция с SQLite на PostgreSQL / Cloud SQL

1. Примените схему `server/database/postgresSchema.sql` к целевому PostgreSQL 15+ / Cloud SQL.
2. Задайте структурированные переменные окружения (`SQL_HOST`, `SQL_PORT`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`, при необходимости `CLOUD_SQL_INSTANCE`).
3. Выполните неразрушающий перенос данных (`ON CONFLICT DO NOTHING`):
   ```bash
   npx tsx server/database/migrateSqliteToPostgres.ts
   ```

## Безопасность

- Реальные секреты, файлы `.env` и локальная база `data/*.sqlite*` **не входят** в архив проекта и репозиторий.
- Вся авторизация выполняется на сервере; роль, `actorId` и `workspaceId` берутся **только** из проверенной серверной сессии.
- Эндпоинт `GET /api/health` не раскрывает пути, секреты, статистику БД и внутренние ошибки.
- Неизменяемый аудит защищён триггерами `BEFORE UPDATE` и `BEFORE DELETE`.
- Машина одобрений использует 9 состояний (`pending`, `approved`, `executing`, `completed`, `failed`, `rejected`, `expired`, `auto_executed`, `requires_manual_recovery`), SHA-256 `payload_hash`, TTL и атомарный захват исполнения.
