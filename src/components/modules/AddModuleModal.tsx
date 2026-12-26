import React, { useState } from 'react';
import { X } from 'lucide-react';
import { ModuleId, ModuleNodeDefinition } from '../../types/business';
import { ACCENT_CHOICES, getModuleIcon, ICON_CHOICES } from '../../utils/moduleMeta';
import { generateId } from '../../utils/formatters';

interface AddModuleModalProps {
  open: boolean;
  existingModules: ModuleNodeDefinition[];
  onClose: () => void;
  onCreate: (node: ModuleNodeDefinition, connectToId: ModuleId, edgeLabel: string) => void;
}

export function AddModuleModal({
  open,
  existingModules,
  onClose,
  onCreate,
}: AddModuleModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [icon, setIcon] = useState('truck');
  const [accent, setAccent] = useState('#3B82F6');
  const [connectTo, setConnectTo] = useState<ModuleId>('orders');
  const [edgeLabel, setEdgeLabel] = useState('Процесс');
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Укажите название нового модуля.');
      return;
    }
    const id = generateId('mod');
    const customCount = existingModules.filter((m) => m.isCustom).length;
    const node: ModuleNodeDefinition = {
      id,
      name: trimmed,
      shortName: trimmed.length > 18 ? `${trimmed.slice(0, 17)}…` : trimmed,
      description: description.trim() || `Пользовательский бизнес-модуль «${trimmed}» с поддержкой записей и связей.`,
      icon,
      accent,
      x: 560 + (customCount % 3) * 230,
      y: 885 + Math.floor(customCount / 3) * 165,
      isCore: false,
      isCustom: true,
      category: 'operations',
    };
    onCreate(node, connectTo, edgeLabel.trim() || 'Связь');
    setName('');
    setDescription('');
    setError(null);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-module-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-[#2C3445] bg-[#141821] p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#252B37] pb-4">
          <h2 id="add-module-title" className="text-base font-semibold text-[#F1F5F9]">
            Новый бизнес-модуль
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть окно создания модуля"
            className="flex h-8 w-8 items-center justify-center rounded-md text-[#8590A5] hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {error && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </div>
          )}

          <div>
            <label htmlFor="new-mod-name" className="mb-1.5 block text-xs font-medium text-[#A7B1C4]">
              Название модуля *
            </label>
            <input
              id="new-mod-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Например: Логистика, Закупки, Поддержка"
              className="h-9 w-full rounded-lg border border-[#2B3445] bg-[#0B0D11] px-3 text-sm text-[#E6E9EF] placeholder:text-[#667085] focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="new-mod-desc" className="mb-1.5 block text-xs font-medium text-[#A7B1C4]">
              Назначение модуля
            </label>
            <textarea
              id="new-mod-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Какие объекты и процессы будет учитывать этот блок..."
              className="w-full rounded-lg border border-[#2B3445] bg-[#0B0D11] px-3 py-2 text-sm text-[#E6E9EF] placeholder:text-[#667085] focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <span className="mb-1.5 block text-xs font-medium text-[#A7B1C4]">Иконка</span>
            <div className="grid grid-cols-4 gap-2">
              {ICON_CHOICES.map((choice) => {
                const Icon = getModuleIcon(choice.key);
                const active = icon === choice.key;
                return (
                  <button
                    key={choice.key}
                    type="button"
                    onClick={() => setIcon(choice.key)}
                    className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-xs transition-colors ${
                      active
                        ? 'border-blue-500 bg-blue-500/15 text-white'
                        : 'border-[#252B37] bg-[#0F1218] text-[#9AA5B9] hover:border-[#39455B]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{choice.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <span className="mb-1.5 block text-xs font-medium text-[#A7B1C4]">Акцент</span>
            <div className="flex flex-wrap items-center gap-2">
              {ACCENT_CHOICES.map((c) => (
                <button
                  key={c.color}
                  type="button"
                  onClick={() => setAccent(c.color)}
                  aria-label={`Цвет ${c.label}`}
                  className={`flex h-7 w-7 items-center justify-center rounded-full border-2 transition-transform ${
                    accent === c.color ? 'border-white scale-110' : 'border-transparent'
                  }`}
                  style={{ backgroundColor: c.color }}
                />
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="new-mod-link" className="mb-1.5 block text-xs font-medium text-[#A7B1C4]">
                Связать с модулем
              </label>
              <select
                id="new-mod-link"
                value={connectTo}
                onChange={(e) => setConnectTo(e.target.value)}
                className="h-9 w-full rounded-lg border border-[#2B3445] bg-[#0B0D11] px-3 text-sm text-[#E6E9EF]"
              >
                {existingModules
                  .filter((m) => m.id !== 'company')
                  .map((m) => (
                    <option key={m.id} value={m.id}>{m.shortName}</option>
                  ))}
              </select>
            </div>
            <div>
              <label htmlFor="new-mod-edge" className="mb-1.5 block text-xs font-medium text-[#A7B1C4]">
                Подпись связи
              </label>
              <input
                id="new-mod-edge"
                value={edgeLabel}
                onChange={(e) => setEdgeLabel(e.target.value)}
                placeholder="Например: Доставка"
                className="h-9 w-full rounded-lg border border-[#2B3445] bg-[#0B0D11] px-3 text-sm text-[#E6E9EF]"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-[#252B37] pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[#2B3445] bg-[#191E29] px-4 py-2 text-xs font-medium text-[#CBD5E1] hover:bg-[#222938]"
            >
              Отмена
            </button>
            <button
              type="submit"
              className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500"
            >
              Добавить на карту
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
