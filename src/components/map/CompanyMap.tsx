import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Database,
  Maximize2,
  Minus,
  Plus,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import {
  ModuleEdgeDefinition,
  ModuleId,
  ModuleNodeDefinition,
  WorkspaceState,
} from '../../types/business';
import { getEdgeFlowSummary, getModuleKpi } from '../../utils/calculations';
import { getModuleIcon } from '../../utils/moduleMeta';
import {
  COMPANY_NODE_HEIGHT,
  COMPANY_NODE_WIDTH,
  MapNodeCard,
  NODE_HEIGHT,
  NODE_WIDTH,
} from './MapNodeCard';

interface CompanyMapProps {
  state: WorkspaceState;
  onMoveNode: (nodeId: ModuleId, x: number, y: number) => void;
  onResetLayout: () => void;
  onOpenModule: (moduleId: ModuleId) => void;
  onAddModule: () => void;
  onOpenStorageModal: () => void;
  onOpenAnalytics: () => void;
}

function getNodeCenter(node: ModuleNodeDefinition): { cx: number; cy: number } {
  const isCenter = node.id === 'company';
  return {
    cx: node.x + (isCenter ? COMPANY_NODE_WIDTH : NODE_WIDTH) / 2,
    cy: node.y + (isCenter ? COMPANY_NODE_HEIGHT : NODE_HEIGHT) / 2,
  };
}

function buildCurvePath(
  from: { cx: number; cy: number },
  to: { cx: number; cy: number },
): { d: string; mx: number; my: number } {
  const dx = to.cx - from.cx;
  const dy = to.cy - from.cy;
  const dist = Math.hypot(dx, dy) || 1;
  const offset = Math.min(48, dist * 0.14);
  const nx = -dy / dist;
  const ny = dx / dist;
  const cpx = (from.cx + to.cx) / 2 + nx * offset * 0.45;
  const cpy = (from.cy + to.cy) / 2 + ny * offset * 0.45;
  const mx = 0.25 * from.cx + 0.5 * cpx + 0.25 * to.cx;
  const my = 0.25 * from.cy + 0.5 * cpy + 0.25 * to.cy;
  return {
    d: `M ${from.cx} ${from.cy} Q ${cpx} ${cpy} ${to.cx} ${to.cy}`,
    mx,
    my,
  };
}

export function CompanyMap({
  state,
  onMoveNode,
  onResetLayout,
  onOpenModule,
  onAddModule,
  onOpenStorageModal,
  onOpenAnalytics,
}: CompanyMapProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(0.92);
  const [pan, setPan] = useState({ x: 30, y: 12 });
  const [edgeMode, setEdgeMode] = useState<'process' | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedNodeId, setSelectedNodeId] = useState<ModuleId | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [hoveredNodeId, setHoveredNodeId] = useState<ModuleId | null>(null);
  const [localPositions, setLocalPositions] = useState<Record<string, { x: number; y: number }>>({});

  const panDragRef = useRef<{ startX: number; startY: number; origPanX: number; origPanY: number } | null>(null);
  const nodeDragRef = useRef<{
    nodeId: ModuleId;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);

  const mergedNodes = useMemo(() => {
    return state.modules.map((m) => {
      const override = localPositions[m.id];
      return override ? { ...m, x: override.x, y: override.y } : m;
    });
  }, [state.modules, localPositions]);

  const nodeById = useMemo(() => {
    const map = new Map<ModuleId, ModuleNodeDefinition>();
    mergedNodes.forEach((n) => map.set(n.id, n));
    return map;
  }, [mergedNodes]);

  const kpiByNodeId = useMemo(() => {
    const map = new Map<ModuleId, ReturnType<typeof getModuleKpi>>();
    state.modules.forEach((m) => map.set(m.id, getModuleKpi(state, m.id)));
    return map;
  }, [state]);

  const fitView = useCallback(() => {
    const el = viewportRef.current;
    if (!el || state.modules.length === 0) return;
    const rect = el.getBoundingClientRect();
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    state.modules.forEach((m) => {
      const w = m.id === 'company' ? COMPANY_NODE_WIDTH : NODE_WIDTH;
      const h = m.id === 'company' ? COMPANY_NODE_HEIGHT : NODE_HEIGHT;
      minX = Math.min(minX, m.x);
      minY = Math.min(minY, m.y);
      maxX = Math.max(maxX, m.x + w);
      maxY = Math.max(maxY, m.y + h);
    });

    const contentW = Math.max(1, maxX - minX);
    const contentH = Math.max(1, maxY - minY);
    const reservedRight = selectedNodeId || selectedEdgeId ? (rect.width >= 1024 ? 320 : 0) : 0;
    const availW = Math.max(320, rect.width - reservedRight - 64);
    const availH = Math.max(320, rect.height - 110);
    const nextScale = Math.max(0.42, Math.min(1.05, Math.min(availW / contentW, availH / contentH)));
    const nextX = (rect.width - reservedRight - contentW * nextScale) / 2 - minX * nextScale;
    const nextY = (rect.height - contentH * nextScale) / 2 - minY * nextScale + 18;

    setScale(Number(nextScale.toFixed(3)));
    setPan({ x: Math.round(nextX), y: Math.round(nextY) });
  }, [state.modules, selectedEdgeId, selectedNodeId]);

  useEffect(() => {
    fitView();
    // Run fit on mount and resize only
    const onResize = () => fitView();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const visibleEdges = useMemo(() => {
    return state.edges.filter((edge) => {
      if (edgeMode === 'process' && edge.kind === 'hub') return false;
      return nodeById.has(edge.from) && nodeById.has(edge.to);
    });
  }, [state.edges, edgeMode, nodeById]);

  const matchingIds = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return null;
    const set = new Set<ModuleId>();
    state.modules.forEach((m) => {
      if (
        m.name.toLowerCase().includes(q) ||
        m.shortName.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q)
      ) {
        set.add(m.id);
      }
    });
    return set;
  }, [searchQuery, state.modules]);

  const focusNodeId = hoveredNodeId ?? selectedNodeId;

  const connectedToFocus = useMemo(() => {
    const set = new Set<ModuleId>();
    if (!focusNodeId) return set;
    set.add(focusNodeId);
    visibleEdges.forEach((e) => {
      if (e.from === focusNodeId) set.add(e.to);
      if (e.to === focusNodeId) set.add(e.from);
    });
    return set;
  }, [focusNodeId, visibleEdges]);

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('[data-map-controls="true"]')) return;
    panDragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origPanX: pan.x,
      origPanY: pan.y,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleNodePointerDown = (e: React.PointerEvent<HTMLDivElement>, node: ModuleNodeDefinition) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    nodeDragRef.current = {
      nodeId: node.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: node.x,
      origY: node.y,
      moved: false,
    };
    viewportRef.current?.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (nodeDragRef.current) {
      const drag = nodeDragRef.current;
      const dx = (e.clientX - drag.startClientX) / scale;
      const dy = (e.clientY - drag.startClientY) / scale;
      if (Math.hypot(dx, dy) > 3) drag.moved = true;
      setLocalPositions((prev) => ({
        ...prev,
        [drag.nodeId]: {
          x: Math.round(drag.origX + dx),
          y: Math.round(drag.origY + dy),
        },
      }));
      return;
    }

    if (panDragRef.current) {
      const drag = panDragRef.current;
      setPan({
        x: Math.round(drag.origPanX + (e.clientX - drag.startX)),
        y: Math.round(drag.origPanY + (e.clientY - drag.startY)),
      });
    }
  };

  const handlePointerUp = () => {
    if (nodeDragRef.current) {
      const drag = nodeDragRef.current;
      const finalPos = localPositions[drag.nodeId];
      if (drag.moved && finalPos) {
        onMoveNode(drag.nodeId, finalPos.x, finalPos.y);
      } else if (!drag.moved) {
        setSelectedNodeId(drag.nodeId);
        setSelectedEdgeId(null);
      }
      setLocalPositions((prev) => {
        const next = { ...prev };
        delete next[drag.nodeId];
        return next;
      });
      nodeDragRef.current = null;
    }
    panDragRef.current = null;
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('[data-map-inspector="true"]')) return;
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.08 : 0.92;
    setScale((prev) => Number(Math.max(0.4, Math.min(1.65, prev * factor)).toFixed(3)));
  };

  const selectedNode = selectedNodeId ? state.modules.find((m) => m.id === selectedNodeId) ?? null : null;
  const selectedNodeKpi = selectedNode ? kpiByNodeId.get(selectedNode.id) : null;
  const selectedNodeEdges = useMemo(() => {
    if (!selectedNode) return [];
    return state.edges.filter((e) => e.from === selectedNode.id || e.to === selectedNode.id);
  }, [selectedNode, state.edges]);

  const selectedEdge: ModuleEdgeDefinition | null = selectedEdgeId
    ? state.edges.find((e) => e.id === selectedEdgeId) ?? null
    : null;

  const adjustZoom = (delta: number) => {
    setScale((prev) => Number(Math.max(0.4, Math.min(1.65, prev + delta)).toFixed(3)));
  };

  return (
    <section
      aria-label="Интерактивная карта компании"
      className="relative flex h-full w-full overflow-hidden map-grid-bg"
    >
      {/* Interactive Canvas */}
      <div
        ref={viewportRef}
        data-testid="company-map-canvas"
        onPointerDown={handleCanvasPointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onWheel={handleWheel}
        className="relative h-full flex-1 overflow-hidden cursor-grab active:cursor-grabbing touch-none"
      >
        {/* Top-left Map Toolbar */}
        <div
          data-map-controls="true"
          className="absolute top-4 left-4 right-4 z-40 flex flex-wrap items-center justify-between gap-2 pointer-events-none"
        >
          <div className="pointer-events-auto flex max-w-full flex-nowrap items-center gap-1.5 overflow-x-auto rounded-xl border border-[#252B37] bg-[#12151B]/95 p-1.5 backdrop-blur-sm sm:gap-2">
            <label className="relative flex shrink-0 items-center">
              <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[#7A859A]" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Поиск модуля..."
                aria-label="Поиск модуля на карте"
                className="h-8 w-32 rounded-lg border border-[#252B37] bg-[#0B0D11] pl-8 pr-2.5 text-xs text-[#E6E9EF] placeholder:text-[#667085] focus:border-blue-500 focus:outline-none sm:w-52 sm:pr-3"
              />
            </label>

            <div className="flex shrink-0 items-center rounded-lg bg-[#0B0D11] p-0.5" role="group" aria-label="Режим отображения связей">
              <button
                type="button"
                onClick={() => setEdgeMode('all')}
                className={`whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium transition-colors sm:px-2.5 ${
                  edgeMode === 'all'
                    ? 'bg-[#1D2330] text-white'
                    : 'text-[#8590A5] hover:text-[#E6E9EF]'
                }`}
              >
                Все связи
              </button>
              <button
                type="button"
                onClick={() => setEdgeMode('process')}
                className={`whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium transition-colors sm:px-2.5 ${
                  edgeMode === 'process'
                    ? 'bg-[#1D2330] text-white'
                    : 'text-[#8590A5] hover:text-[#E6E9EF]'
                }`}
              >
                Процессы
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                onResetLayout();
                setTimeout(fitView, 40);
              }}
              aria-label="Сбросить расположение узлов"
              className="flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#252B37] bg-[#171B23] px-2 text-xs font-medium text-[#C5CDDC] transition-colors hover:bg-[#1E2430] hover:text-white sm:px-2.5"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Сбросить</span>
            </button>
          </div>

          {/* Right Zoom Controls */}
          <div className="pointer-events-auto flex items-center gap-1 rounded-xl border border-[#252B37] bg-[#12151B]/95 p-1 backdrop-blur-sm">
            <button
              type="button"
              onClick={() => adjustZoom(-0.12)}
              aria-label="Уменьшить масштаб"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[#9AA5B9] transition-colors hover:bg-white/10 hover:text-white"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <span className="w-11 text-center font-mono text-xs tabular-nums text-[#C5CDDC]">
              {Math.round(scale * 100)}%
            </span>
            <button
              type="button"
              onClick={() => adjustZoom(0.12)}
              aria-label="Увеличить масштаб"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[#9AA5B9] transition-colors hover:bg-white/10 hover:text-white"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={fitView}
              aria-label="Вписать карту в экран"
              title="Вписать в экран"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[#9AA5B9] transition-colors hover:bg-white/10 hover:text-white"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Transformed World Plane */}
        <div
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${scale})`,
            transformOrigin: '0 0',
          }}
          className="absolute top-0 left-0 h-[1000px] w-[1500px]"
        >
          {/* SVG Edges Layer */}
          <svg
            width="1800"
            height="1200"
            className="pointer-events-none absolute -top-20 -left-20 overflow-visible"
            aria-hidden="false"
          >
            <defs>
              <marker
                id="arrow-process"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#4B6B9B" />
              </marker>
              <marker
                id="arrow-active"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#3B82F6" />
              </marker>
            </defs>

            <g transform="translate(80, 80)">
              {visibleEdges.map((edge) => {
                const fromNode = nodeById.get(edge.from);
                const toNode = nodeById.get(edge.to);
                if (!fromNode || !toNode) return null;
                const from = getNodeCenter(fromNode);
                const to = getNodeCenter(toNode);
                const { d, mx, my } = buildCurvePath(from, to);

                const isEdgeSelected = selectedEdgeId === edge.id;
                const isTouchingFocus =
                  focusNodeId !== null && (edge.from === focusNodeId || edge.to === focusNodeId);
                const isHighlighted = isEdgeSelected || isTouchingFocus;
                const isHub = edge.kind === 'hub';
                const stroke = isEdgeSelected
                  ? '#3B82F6'
                  : isTouchingFocus
                    ? '#60A5FA'
                    : isHub
                      ? '#252E3F'
                      : '#36445C';

                return (
                  <g key={edge.id} className="pointer-events-auto cursor-pointer">
                    {/* Wide invisible hit target */}
                    <path
                      d={d}
                      fill="none"
                      stroke="transparent"
                      strokeWidth={16}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedEdgeId(edge.id);
                        setSelectedNodeId(null);
                      }}
                    />
                    <path
                      d={d}
                      fill="none"
                      stroke={stroke}
                      strokeWidth={isHighlighted ? 2.2 : isHub ? 1 : 1.5}
                      strokeDasharray={isHub && !isHighlighted ? '4 5' : undefined}
                      strokeOpacity={
                        isHighlighted ? 0.95 : focusNodeId ? 0.16 : isHub ? 0.55 : 0.78
                      }
                      markerEnd={!isHub ? (isHighlighted ? 'url(#arrow-active)' : 'url(#arrow-process)') : undefined}
                      className="transition-[stroke,stroke-opacity,stroke-width] duration-150"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedEdgeId(edge.id);
                        setSelectedNodeId(null);
                      }}
                    />
                    {!isHub && (isHighlighted || !focusNodeId) && (() => {
                      const labelW = Math.max(58, Math.round(edge.label.length * 6.4 + 18));
                      return (
                        <g
                          transform={`translate(${mx}, ${my})`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedEdgeId(edge.id);
                            setSelectedNodeId(null);
                          }}
                        >
                          <rect
                            x={-labelW / 2}
                            y={-10}
                            width={labelW}
                            height={20}
                            rx={5}
                            fill="#0F131A"
                            stroke={isHighlighted ? '#3B82F6' : '#262F3F'}
                            strokeWidth={1}
                            opacity={isHighlighted ? 1 : 0.94}
                          />
                          <text
                            textAnchor="middle"
                            dominantBaseline="central"
                            fill={isHighlighted ? '#DBEAFE' : '#A7B4CA'}
                            fontSize="9.5"
                            fontFamily="Manrope, sans-serif"
                            fontWeight="500"
                          >
                            {edge.label}
                          </text>
                        </g>
                      );
                    })()}
                  </g>
                );
              })}
            </g>
          </svg>

          {/* HTML Nodes Layer */}
          {mergedNodes.map((node) => {
            const kpi = kpiByNodeId.get(node.id);
            if (!kpi) return null;
            const isDimmedBySearch = matchingIds !== null && !matchingIds.has(node.id);
            const isDimmedByFocus =
              matchingIds === null &&
              hoveredNodeId !== null &&
              !connectedToFocus.has(node.id);

            return (
              <div
                key={node.id}
                onMouseEnter={() => setHoveredNodeId(node.id)}
                onMouseLeave={() => setHoveredNodeId(null)}
              >
                <MapNodeCard
                  node={node}
                  kpi={kpi}
                  companyName={state.company.name}
                  isSelected={selectedNodeId === node.id}
                  isConnected={selectedNodeId !== null && connectedToFocus.has(node.id) && selectedNodeId !== node.id}
                  isDimmed={isDimmedBySearch || isDimmedByFocus}
                  onPointerDown={handleNodePointerDown}
                  onSelect={(id) => {
                    setSelectedNodeId(id);
                    setSelectedEdgeId(null);
                  }}
                  onOpen={onOpenModule}
                />
              </div>
            );
          })}
        </div>

        {/* Bottom-left Transparent Demo Data / Hint Strip */}
        <div
          data-map-controls="true"
          className="absolute bottom-4 left-4 z-40 flex flex-wrap items-center gap-2"
        >
          <button
            type="button"
            onClick={onOpenStorageModal}
            className="flex items-center gap-2 rounded-lg border border-[#2A3242] bg-[#12151B]/95 px-3 py-1.5 text-xs text-[#B3BCD0] backdrop-blur-sm transition-colors hover:border-[#3E4960] hover:text-white"
          >
            <Database className="h-3.5 w-3.5 text-amber-400" />
            <span>Тестовые данные · SQLite (сервер)</span>
          </button>
          <span className="hidden rounded-lg border border-[#1E2430] bg-[#0F1218]/90 px-2.5 py-1.5 text-[11px] text-[#7A859A] lg:inline">
            Перетаскивайте узлы, колесо мыши — масштаб
          </span>
        </div>
      </div>

      {/* Right-hand Node / Edge Inspector Panel */}
      {(selectedNode || selectedEdge) && (
        <aside
          data-map-inspector="true"
          aria-label="Панель сведений выбранного элемента"
          className="hidden h-full w-[320px] shrink-0 flex-col border-l border-[#252B37] bg-[#12151B] lg:flex"
        >
          {selectedNode && selectedNodeKpi && (
            <div className="flex h-full flex-col">
              <div className="flex items-start justify-between gap-3 border-b border-[#252B37] p-5">
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-[#181D27]"
                    style={{ color: selectedNode.accent }}
                  >
                    {React.createElement(getModuleIcon(selectedNode.icon), { className: 'h-5 w-5' })}
                  </span>
                  <div className="min-w-0">
                    <h2 className="truncate text-base font-semibold text-[#F1F5F9]">
                      {selectedNode.name}
                    </h2>
                    <p className="text-xs text-[#8E98AC]">
                      {selectedNode.id === 'company'
                        ? state.company.industry
                        : selectedNode.isCustom
                          ? 'Пользовательский модуль'
                          : selectedNodeKpi.statusLabel}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedNodeId(null)}
                  aria-label="Закрыть панель сведений"
                  className="flex h-7 w-7 items-center justify-center rounded-md text-[#7A859A] hover:bg-white/10 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-5 space-y-5">
                <p className="text-sm leading-relaxed text-[#A7B1C4]">
                  {selectedNode.id === 'company'
                    ? `${state.company.name} — ${state.company.tagline}. ${state.company.city}.`
                    : selectedNode.description}
                </p>

                <div className="grid grid-cols-2 gap-3 border-y border-[#252B37] py-4">
                  <div>
                    <div className="text-[11px] text-[#7D879C]">{selectedNodeKpi.primaryLabel}</div>
                    <div className="mt-1 font-mono text-base font-semibold tabular-nums text-[#F1F5F9]">
                      {selectedNodeKpi.primaryValue}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#7D879C]">{selectedNodeKpi.secondaryLabel}</div>
                    <div className="mt-1 font-mono text-base font-semibold tabular-nums text-[#F1F5F9]">
                      {selectedNodeKpi.secondaryValue}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#7D879C]">Активных записей</div>
                    <div className="mt-1 font-mono text-sm font-medium tabular-nums text-[#C5CDDC]">
                      {selectedNodeKpi.activeCount}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[#7D879C]">Всего в модуле</div>
                    <div className="mt-1 font-mono text-sm font-medium tabular-nums text-[#C5CDDC]">
                      {selectedNodeKpi.totalCount}
                    </div>
                  </div>
                </div>

                <div>
                  <h3 className="text-xs font-semibold text-[#C5CDDC]">
                    Связи модуля ({selectedNodeEdges.length})
                  </h3>
                  <div className="mt-2.5 space-y-1.5">
                    {selectedNodeEdges.map((edge) => {
                      const isOutgoing = edge.from === selectedNode.id;
                      const otherId = isOutgoing ? edge.to : edge.from;
                      const otherNode = state.modules.find((m) => m.id === otherId);
                      if (!otherNode) return null;
                      const flow = getEdgeFlowSummary(state, edge);
                      return (
                        <button
                          key={edge.id}
                          type="button"
                          onClick={() => {
                            setSelectedNodeId(otherId);
                            setSelectedEdgeId(null);
                          }}
                          className="flex w-full items-center justify-between gap-2 rounded-lg border border-[#222836] bg-[#161A23] px-3 py-2 text-left transition-colors hover:border-[#374258] hover:bg-[#1B202B]"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 text-xs font-medium text-[#E2E8F0]">
                              <span className="truncate">{otherNode.shortName}</span>
                              <span className="text-[#6F7A91]">·</span>
                              <span className="truncate text-[11px] font-normal text-[#94A3B8]">
                                {edge.label}
                              </span>
                            </div>
                            <div className="mt-0.5 text-[11px] text-[#7A859A]">
                              {isOutgoing ? 'Исходящая' : 'Входящая'} · {flow.metric}
                            </div>
                          </div>
                          <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#7A859A]" />
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="border-t border-[#252B37] p-4 space-y-2">
                {selectedNode.id === 'company' ? (
                  <>
                    <button
                      type="button"
                      onClick={onOpenAnalytics}
                      className="flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-blue-500"
                    >
                      <span>Открыть сводную аналитику</span>
                      <ArrowUpRight className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={onAddModule}
                      className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#2B3445] bg-[#171B23] px-4 py-2 text-xs font-medium text-[#D5DCE8] transition-colors hover:bg-[#1E2430]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Добавить новый модуль</span>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => onOpenModule(selectedNode.id)}
                    className="flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-blue-500"
                  >
                    <span>Открыть модуль</span>
                    <ArrowUpRight className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          )}

          {selectedEdge && (() => {
            const fromNode = state.modules.find((m) => m.id === selectedEdge.from);
            const toNode = state.modules.find((m) => m.id === selectedEdge.to);
            const flow = getEdgeFlowSummary(state, selectedEdge);
            if (!fromNode || !toNode) return null;
            return (
              <div className="flex h-full flex-col">
                <div className="flex items-start justify-between gap-2 border-b border-[#252B37] p-5">
                  <div>
                    <div className="text-xs text-[#8E98AC]">Связь между модулями</div>
                    <h2 className="mt-1 text-base font-semibold text-[#F1F5F9]">
                      {selectedEdge.label}
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedEdgeId(null)}
                    aria-label="Закрыть инспектор связи"
                    className="flex h-7 w-7 items-center justify-center rounded-md text-[#7A859A] hover:bg-white/10 hover:text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="flex-1 p-5 space-y-5">
                  <div className="rounded-xl border border-[#252B37] bg-[#161A23] p-4">
                    <div className="flex items-center justify-between gap-2 text-sm font-medium text-[#E2E8F0]">
                      <span>{fromNode.shortName}</span>
                      <ArrowRight className="h-4 w-4 text-blue-400" />
                      <span>{toNode.shortName}</span>
                    </div>
                    <div className="mt-3 border-t border-white/[0.06] pt-3">
                      <div className="text-[11px] text-[#7D879C]">Текущий поток данных</div>
                      <div className="mt-1 font-mono text-sm font-semibold text-[#F1F5F9]">
                        {flow.metric}
                      </div>
                    </div>
                  </div>

                  <p className="text-xs leading-relaxed text-[#94A3B8]">
                    Тип связи: {selectedEdge.kind === 'process' ? 'операционный бизнес-процесс' : selectedEdge.kind === 'data' ? 'поток данных и аналитики' : 'контур управления компанией'}.
                  </p>

                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={() => onOpenModule(fromNode.id)}
                      className="flex w-full items-center justify-between rounded-lg border border-[#2B3445] bg-[#171B23] px-3.5 py-2.5 text-xs font-medium text-[#DCE2EE] hover:bg-[#1E2430]"
                    >
                      <span>Открыть «{fromNode.shortName}»</span>
                      <ArrowUpRight className="h-4 w-4 text-[#8590A5]" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenModule(toNode.id)}
                      className="flex w-full items-center justify-between rounded-lg border border-[#2B3445] bg-[#171B23] px-3.5 py-2.5 text-xs font-medium text-[#DCE2EE] hover:bg-[#1E2430]"
                    >
                      <span>Открыть «{toNode.shortName}»</span>
                      <ArrowUpRight className="h-4 w-4 text-[#8590A5]" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })()}
        </aside>
      )}
    </section>
  );
}
