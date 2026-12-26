import React from 'react';
import { ArrowUpRight } from 'lucide-react';
import { ModuleKpiSummary, ModuleNodeDefinition } from '../../types/business';
import { getModuleIcon } from '../../utils/moduleMeta';

interface MapNodeCardProps {
  node: ModuleNodeDefinition;
  kpi: ModuleKpiSummary;
  companyName?: string;
  isSelected: boolean;
  isConnected: boolean;
  isDimmed: boolean;
  onPointerDown: (e: React.PointerEvent<HTMLDivElement>, node: ModuleNodeDefinition) => void;
  onSelect: (nodeId: string) => void;
  onOpen: (nodeId: string) => void;
}

const STATUS_TEXT_COLOR: Record<ModuleKpiSummary['status'], string> = {
  active: 'text-emerald-400',
  attention: 'text-amber-400',
  risk: 'text-rose-400',
};

export const NODE_WIDTH = 228;
export const COMPANY_NODE_WIDTH = 260;
export const NODE_HEIGHT = 124;
export const COMPANY_NODE_HEIGHT = 144;

export function MapNodeCard({
  node,
  kpi,
  companyName,
  isSelected,
  isConnected,
  isDimmed,
  onPointerDown,
  onSelect,
  onOpen,
}: MapNodeCardProps) {
  const Icon = getModuleIcon(node.icon);
  const isCenter = node.id === 'company';
  const width = isCenter ? COMPANY_NODE_WIDTH : NODE_WIDTH;
  const height = isCenter ? COMPANY_NODE_HEIGHT : NODE_HEIGHT;

  return (
    <div
      data-testid={`map-node-${node.id}`}
      style={{
        transform: `translate(${node.x}px, ${node.y}px)`,
        width: `${width}px`,
        minHeight: `${height}px`,
      }}
      onPointerDown={(e) => onPointerDown(e, node)}
      className={[
        'group absolute top-0 left-0 select-none rounded-xl border transition-[opacity,border-color,background-color] duration-150 cursor-grab active:cursor-grabbing',
        isCenter
          ? 'bg-[#141923] border-blue-500/45 shadow-[0_12px_40px_-18px_rgba(59,130,246,0.35)]'
          : 'bg-[#13171F] border-[#262D3B] hover:border-[#394356]',
        isSelected ? 'ring-2 ring-blue-500/80 border-blue-400 z-30' : isConnected ? 'border-[#41516B] z-20' : 'z-10',
        isDimmed ? 'opacity-30' : 'opacity-100',
      ].join(' ')}
    >
      <div className="flex h-full flex-col justify-between p-4">
        <div className="flex items-start justify-between gap-2">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onSelect(node.id);
            }}
            onPointerDown={(e) => e.stopPropagation()}
            aria-label={`Выбрать модуль ${node.name}`}
            className="flex min-w-0 flex-1 items-center gap-2.5 text-left rounded-md focus-visible:outline-2 focus-visible:outline-blue-500"
          >
            <span
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-[#1B212D]"
              style={{ color: node.accent }}
            >
              <Icon className="h-4 w-4" />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-[13px] font-semibold tracking-tight text-[#EDF0F6]">
                {node.shortName}
              </span>
              {isCenter && companyName ? (
                <span className="block truncate text-[11px] text-[#8E98AC]">
                  {companyName}
                </span>
              ) : (
                <span className={`block truncate text-[11px] font-medium ${STATUS_TEXT_COLOR[kpi.status]}`}>
                  {kpi.statusLabel}
                </span>
              )}
            </span>
          </button>

          {!isCenter && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpen(node.id);
              }}
              onPointerDown={(e) => e.stopPropagation()}
              aria-label={`Открыть модуль ${node.name}`}
              title={`Открыть «${node.name}»`}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[#8590A5] transition-colors hover:bg-white/10 hover:text-white"
            >
              <ArrowUpRight className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="mt-3 border-t border-white/[0.06] pt-2.5">
          <div className="flex items-baseline justify-between gap-2.5">
            <span className="min-w-0 truncate text-[11px] text-[#8590A5]">{kpi.primaryLabel}</span>
            <span className="shrink-0 whitespace-nowrap font-mono text-[13px] font-semibold tabular-nums text-[#F1F5F9]">
              {kpi.primaryValue}
            </span>
          </div>
          <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-[#7D879C]">
            <span className="truncate whitespace-nowrap">
              {isCenter ? `${kpi.activeCount} модулей` : `Активно: ${kpi.activeCount} из ${kpi.totalCount}`}
            </span>
            <span className="shrink-0 whitespace-nowrap font-mono tabular-nums text-[#A7B1C4]">{kpi.secondaryValue}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
