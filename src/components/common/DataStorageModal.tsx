import React, { useRef, useState } from 'react';
import { CloudOff, Database, Download, RotateCcw, Upload, X } from 'lucide-react';
import { DataServiceInfo } from '../../services/dataService';
import { WorkspaceState } from '../../types/business';
import { formatDateTime } from '../../utils/formatters';
import { GoogleDriveUploadCard } from './GoogleDriveUploadCard';

interface DataStorageModalProps {
  open: boolean;
  info: DataServiceInfo;
  state: WorkspaceState;
  onClose: () => void;
  onExport: () => void;
  onImport: (rawJson: string) => Promise<void>;
  onResetDemo: () => Promise<void>;
  onNotify?: (message: string) => void;
}

export function DataStorageModal({
  open,
  info,
  state,
  onClose,
  onExport,
  onImport,
  onResetDemo,
  onNotify,
}: DataStorageModalProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const totalEntities =
    state.deals.length +
    state.clients.length +
    state.marketingChannels.length +
    state.products.length +
    state.orders.length +
    state.productionJobs.length +
    state.transactions.length +
    state.employees.length +
    state.tasks.length +
    state.documents.length +
    state.customItems.length;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setBusy(true);
    try {
      const text = await file.text();
      await onImport(text);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось импортировать файл JSON.');
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="storage-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-[#2C3445] bg-[#141821] p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#252B37] pb-4">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-amber-500/25 bg-amber-500/10 text-amber-400">
              <Database className="h-5 w-5" />
            </span>
            <div>
              <h2 id="storage-modal-title" className="text-base font-semibold text-[#F1F5F9]">
                Хранение данных (MVP)
              </h2>
              <p className="text-xs text-[#8E98AC]">{info.label}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть настройки данных"
            className="flex h-8 w-8 items-center justify-center rounded-md text-[#7A859A] hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          <p className="text-sm leading-relaxed text-[#A8B2C5]">{info.description}</p>

          <div className="grid grid-cols-3 gap-3 rounded-xl border border-[#252B37] bg-[#0F1218] p-4">
            <div>
              <div className="text-[11px] text-[#7D879C]">Модулей</div>
              <div className="mt-1 font-mono text-base font-semibold tabular-nums text-[#F1F5F9]">
                {state.modules.length}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[#7D879C]">Записей</div>
              <div className="mt-1 font-mono text-base font-semibold tabular-nums text-[#F1F5F9]">
                {totalEntities}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[#7D879C]">Обновлено</div>
              <div className="mt-1 font-mono text-xs font-medium tabular-nums text-[#C5CDDC]">
                {formatDateTime(state.lastUpdatedAt)}
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-[#273041] bg-[#181D27] p-4">
            <div className="flex items-start gap-3">
              <CloudOff className="mt-0.5 h-4 w-4 shrink-0 text-[#8E98AC]" />
              <div>
                <h3 className="text-xs font-semibold text-[#E2E8F0]">
                  {info.provider === 'server_sqlite'
                    ? 'Серверный SQLite (режим dev/demo) · Cloud SQL PostgreSQL не подключён'
                    : 'Офлайн-очередь изменений (сервер временно недоступен)'}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-[#94A3B8]">
                  {info.provider === 'server_sqlite'
                    ? 'Данные сохраняются в локальной серверной БД SQLite (WAL) с версионированием, защитой от конфликтов (HTTP 409) и резервными копиями. Для production multi-instance требуется подключение Cloud SQL PostgreSQL (схема и скрипт миграции подготовлены в server/database/).'
                    : 'Несинхронизированные изменения хранятся в очереди браузера (без токенов сессии) и будут отправлены после восстановления связи.'}
                </p>
              </div>
            </div>
          </div>

          {error && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 pt-1">
            <button
              type="button"
              onClick={onExport}
              className="flex items-center justify-center gap-2 rounded-lg border border-[#2B3445] bg-[#191E29] px-3 py-2 text-xs font-medium text-[#E2E8F0] transition-colors hover:bg-[#222938]"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Экспорт JSON</span>
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() => fileRef.current?.click()}
              className="flex items-center justify-center gap-2 rounded-lg border border-[#2B3445] bg-[#191E29] px-3 py-2 text-xs font-medium text-[#E2E8F0] transition-colors hover:bg-[#222938] disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Импорт JSON</span>
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                await onResetDemo();
                setBusy(false);
                onClose();
              }}
              className="flex items-center justify-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-300 transition-colors hover:bg-amber-500/20 disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Сбросить демо</span>
            </button>
          </div>

          <GoogleDriveUploadCard workspaceState={state} onNotify={onNotify} />

          <input
            ref={fileRef}
            type="file"
            accept="application/json"
            onChange={handleFileChange}
            className="hidden"
          />
        </div>
      </div>
    </div>
  );
}
