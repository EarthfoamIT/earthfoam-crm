import React, { useEffect, useMemo, useRef, useState } from 'react';
import { geoNaturalEarth1, geoPath } from 'd3-geo';
import { feature } from 'topojson-client';
import { RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import worldData from 'world-atlas/countries-110m.json';
import { Card, StatusChip } from '@/components/ui';
import { colors } from '@/theme/tokens';

type MetricKey = 'company_count' | 'potential_count' | 'current_count' | 'open_opp_usd';

const NAME_ALIASES: Record<string, string> = {
  'united states of america': 'united states',
  'united kingdom': 'united kingdom',
  'russian federation': 'russia',
  'korea, republic of': 'south korea',
  'viet nam': 'vietnam',
};

function normCountry(name: string) {
  const s = String(name || '').trim().toLowerCase();
  return NAME_ALIASES[s] || s;
}

interface WorldMapCardProps {
  byCountry: any[];
  onSelectCountry: (country: string) => void;
}

export const WorldMapCard: React.FC<WorldMapCardProps> = ({ byCountry, onSelectCountry }) => {
  const [metric, setMetric] = useState<MetricKey>('company_count');
  const [hovered, setHovered] = useState<any | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ x: number; y: number; panX: number; panY: number; moved: boolean } | null>(
    null,
  );

  const features = useMemo(() => {
    const fc: any = feature(worldData as any, (worldData as any).objects.countries);
    return (fc.features || []).filter((f: any) => f.properties?.name !== 'Antarctica');
  }, []);

  const projection = useMemo(
    () => geoNaturalEarth1().scale(150).translate([420, 215]),
    [],
  );
  const pathGen = useMemo(() => geoPath().projection(projection), [projection]);

  const dataByCountryName = useMemo(() => {
    const map = new Map<string, any>();
    for (const row of byCountry || []) {
      map.set(normCountry(row.country), row);
    }
    return map;
  }, [byCountry]);

  const fillFor = (row: any) => {
    if (!row) return colors.surfaceMuted;
    const val = Number(row[metric] || 0);
    return val > 0 ? colors.brand : colors.surfaceMuted;
  };

  const clampZoom = (z: number) => Math.min(6, Math.max(1, Number(z.toFixed(2))));

  const handleReset = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const factor = Math.exp(-e.deltaY * 0.01);
      setZoom((prev) => {
        const next = clampZoom(prev * factor);
        if (next === 1) setPan({ x: 0, y: 0 });
        return next;
      });
    };

    const onGesture = (e: Event) => {
      e.preventDefault();
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('gesturestart', onGesture, { passive: false });
    el.addEventListener('gesturechange', onGesture, { passive: false });

    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('gesturestart', onGesture);
      el.removeEventListener('gesturechange', onGesture);
    };
  }, []);

  return (
    <Card
      title="Global CRM Map"
      subtitle="Pinch / Ctrl+scroll or use +/- to zoom · Drag to pan · Click any highlighted country"
      headerAction={
        <div className="flex flex-wrap items-center gap-1 bg-surface-muted p-0.5 rounded-full border border-border-subtle">
          {[
            { id: 'company_count', label: 'Accounts' },
            { id: 'potential_count', label: 'Potential' },
            { id: 'current_count', label: 'Current' },
            { id: 'open_opp_usd', label: 'Pipeline $' },
          ].map((m) => (
            <button
              key={m.id}
              onClick={() => setMetric(m.id as MetricKey)}
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                metric === m.id ? 'bg-brand-solid text-white' : 'text-muted hover:text-ink'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      }
      bodyClassName="p-2"
    >
      <div
        ref={containerRef}
        style={{ touchAction: zoom > 1 ? 'none' : 'pan-y' }}
        className={`relative overflow-hidden rounded-lg select-none ${
          zoom > 1 ? (dragging ? 'cursor-grabbing' : 'cursor-grab') : ''
        }`}
        onMouseDown={(e) => {
          if (zoom <= 1) return;
          setDragging(true);
          dragRef.current = {
            x: e.clientX,
            y: e.clientY,
            panX: pan.x,
            panY: pan.y,
            moved: false,
          };
        }}
        onMouseMove={(e) => {
          if (!dragging || !dragRef.current) return;
          const dx = e.clientX - dragRef.current.x;
          const dy = e.clientY - dragRef.current.y;
          if (Math.abs(dx) > 3 || Math.abs(dy) > 3) dragRef.current.moved = true;
          setPan({ x: dragRef.current.panX + dx, y: dragRef.current.panY + dy });
        }}
        onMouseUp={() => setDragging(false)}
        onMouseLeave={() => setDragging(false)}
      >
        {/* Zoom Controls */}
        <div className="absolute top-2 right-2 z-10 flex items-center gap-1 bg-white/95 border border-border rounded-lg p-1 shadow-sm">
          <button
            type="button"
            onClick={() => setZoom((z) => clampZoom(z * 1.35))}
            title="Zoom in"
            className="p-1 rounded hover:bg-surface-muted text-ink"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() =>
              setZoom((z) => {
                const next = clampZoom(z / 1.35);
                if (next === 1) setPan({ x: 0, y: 0 });
                return next;
              })
            }
            title="Zoom out"
            className="p-1 rounded hover:bg-surface-muted text-ink"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          {zoom > 1 ? (
            <>
              <span className="text-[10px] font-bold text-muted px-1">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={handleReset}
                title="Reset zoom"
                className="p-1 rounded hover:bg-surface-muted text-muted hover:text-ink"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </>
          ) : null}
        </div>

        <svg viewBox="0 0 840 400" className="w-full h-auto max-h-[320px]">
          <g transform={`translate(${420 + pan.x}, ${200 + pan.y}) scale(${zoom}) translate(-420, -200)`}>
            {features.map((f: any, idx: number) => {
              const name = f.properties?.name || '';
              const row = dataByCountryName.get(normCountry(name));
              const d = pathGen(f) || '';
              return (
                <path
                  key={f.id || idx}
                  d={d}
                  fill={fillFor(row)}
                  stroke={colors.border}
                  strokeWidth={0.5 / zoom}
                  onMouseEnter={() => setHovered(row || { country: name, empty: true })}
                  onMouseLeave={() => setHovered(null)}
                  onClick={() => {
                    if (dragRef.current?.moved) return;
                    if (row?.country) onSelectCountry(row.country);
                  }}
                  className={row ? 'cursor-pointer transition-opacity hover:opacity-80' : ''}
                />
              );
            })}
          </g>
        </svg>

        {hovered ? (
          <div className="absolute bottom-2 left-2 bg-white/95 border border-border rounded-xl px-3 py-2 shadow-md text-xs pointer-events-none">
            <div className="font-bold text-ink">{hovered.country}</div>
            {hovered.empty ? (
              <div className="text-[11px] text-muted">No CRM accounts yet</div>
            ) : (
              <div className="flex items-center gap-2 mt-1 flex-wrap">
                <StatusChip label={`${hovered.company_count} Accounts`} tone="neutral" />
                <StatusChip label={`${hovered.current_count} Current`} tone="success" />
                <StatusChip label={`${hovered.potential_count} Potential`} tone="brand" />
                <span className="text-[11px] font-bold text-ink">
                  ${Number(hovered.open_opp_usd || 0).toLocaleString()}
                </span>
              </div>
            )}
          </div>
        ) : null}
      </div>
    </Card>
  );
};
