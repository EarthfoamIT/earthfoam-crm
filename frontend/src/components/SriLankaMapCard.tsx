import React, { useMemo, useState } from 'react';
import { geoMercator, geoPath } from 'd3-geo';
import sriLankaGeo from '@/data/sriLankaGeo.json';
import { Card, StatusChip } from '@/components/ui';
import { colors } from '@/theme/tokens';

type MetricKey = 'company_count' | 'potential_count' | 'current_count' | 'open_opp_usd';

interface CityHub {
  label: string;
  coords: [number, number]; // [lng, lat]
  patterns: RegExp[];
}

const SRI_LANKA_HUBS: CityHub[] = [
  { label: 'Colombo & Suburbs', coords: [79.8612, 6.9271], patterns: [/^colombo/i, /dehiwala/i, /mount lavinia/i, /rajagiriya/i, /nugegoda/i, /pannipitiya/i, /maharagama/i, /kotte/i, /nawala/i, /battaramulla/i, /malabe/i, /moratuwa/i, /kaduwela/i, /wattala/i, /kelaniya/i, /ja-ela/i, /boralesgamuwa/i, /wellawatta/i, /bambalapitiya/i, /kollupitiya/i] },
  { label: 'Negombo / Katunayake', coords: [79.8358, 7.2008], patterns: [/negombo/i, /katunayake/i, /seeduwa/i, /kochchikade/i] },
  { label: 'Gampaha', coords: [79.9999, 7.084], patterns: [/gampaha/i, /kadawatha/i, /kiribathgoda/i, /minuwangoda/i, /veyangoda/i] },
  { label: 'Kalutara / Bentota', coords: [79.9593, 6.5854], patterns: [/kalutara/i, /bentota/i, /beruwala/i, /wadduwa/i, /panadura/i, /aluthgama/i] },
  { label: 'Galle / Hikkaduwa', coords: [80.221, 6.0535], patterns: [/galle/i, /hikkaduwa/i, /unawatuna/i, /ahangama/i, /koggala/i, /habaraduwa/i, /ambalangoda/i] },
  { label: 'Weligama / Matara', coords: [80.548, 5.9485], patterns: [/matara/i, /weligama/i, /mirissa/i, /dikwella/i, /tangalle/i] },
  { label: 'Hambantota / Yala', coords: [81.1185, 6.1246], patterns: [/hambantota/i, /yala/i, /tissamaharama/i] },
  { label: 'Kandy', coords: [80.6337, 7.2906], patterns: [/kandy/i, /peradeniya/i, /katugastota/i] },
  { label: 'Nuwara Eliya / Ella', coords: [80.7891, 6.9497], patterns: [/nuwara\s*eliya/i, /ella/i, /hatton/i, /bandarawela/i, /badulla/i, /haputale/i] },
  { label: 'Dambulla / Sigiriya', coords: [80.6517, 7.8742], patterns: [/dambulla/i, /sigiriya/i, /habarana/i, /matale/i] },
  { label: 'Kurunegala', coords: [80.3623, 7.4863], patterns: [/kurunegala/i, /kuliyapitiya/i] },
  { label: 'Puttalam / Chilaw', coords: [79.8283, 8.0362], patterns: [/puttalam/i, /chilaw/i, /marawila/i, /kalpitiya/i] },
  { label: 'Anuradhapura', coords: [80.4037, 8.3114], patterns: [/anuradhapura/i] },
  { label: 'Polonnaruwa', coords: [81.0003, 7.9403], patterns: [/polonnaruwa/i] },
  { label: 'Trincomalee', coords: [81.2152, 8.5874], patterns: [/trincomalee/i, /nilaveli/i, /pasikudah/i] },
  { label: 'Batticaloa', coords: [81.6924, 7.717], patterns: [/batticaloa/i, /arugam/i] },
  { label: 'Ratnapura', coords: [80.3992, 6.6828], patterns: [/ratnapura/i, /avissawella/i] },
  { label: 'Jaffna', coords: [80.0255, 9.6615], patterns: [/jaffna/i] },
];

interface SriLankaMapCardProps {
  byCity: any[];
  totalSriLanka: number;
  onSelectCity: (city?: string) => void;
}

export const SriLankaMapCard: React.FC<SriLankaMapCardProps> = ({
  byCity,
  totalSriLanka,
  onSelectCity,
}) => {
  const [metric, setMetric] = useState<MetricKey>('company_count');
  const [hovered, setHovered] = useState<any | null>(null);

  const { pathD, projection } = useMemo(() => {
    const proj = geoMercator().fitExtent(
      [
        [36, 18],
        [324, 382],
      ],
      sriLankaGeo as any,
    );
    const gen = geoPath().projection(proj);
    return {
      pathD: gen(sriLankaGeo as any) || '',
      projection: proj,
    };
  }, []);

  const pins = useMemo(() => {
    const agg = new Map<
      string,
      {
        label: string;
        coords: [number, number];
        company_count: number;
        potential_count: number;
        current_count: number;
        open_opp_usd: number;
        topCity: string;
      }
    >();

    for (const row of byCity || []) {
      const cname = String(row.city || '').trim();
      if (!cname) continue;
      const hub = SRI_LANKA_HUBS.find((h) => h.patterns.some((re) => re.test(cname)));
      if (!hub) continue;
      const cur = agg.get(hub.label) || {
        label: hub.label,
        coords: hub.coords,
        company_count: 0,
        potential_count: 0,
        current_count: 0,
        open_opp_usd: 0,
        topCity: cname,
      };
      cur.company_count += Number(row.company_count || 0);
      cur.potential_count += Number(row.potential_count || 0);
      cur.current_count += Number(row.current_count || 0);
      cur.open_opp_usd += Number(row.open_opp_usd || 0);
      agg.set(hub.label, cur);
    }

    return Array.from(agg.values()).filter((p) => Number(p[metric] || 0) > 0);
  }, [byCity, metric]);

  const maxVal = Math.max(1, ...pins.map((p) => Number(p[metric] || 0)));

  return (
    <Card
      title="Sri Lanka Retail Map"
      subtitle="City hubs sized by accounts or pipeline · Click any pin or island to view accounts"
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
      <div className="relative rounded-lg overflow-hidden bg-surface-subtle/40">
        <svg viewBox="0 0 360 400" className="w-full h-auto max-h-[340px] mx-auto block">
          <path
            d={pathD}
            fill={colors.brandTint}
            stroke={colors.brand}
            strokeWidth={1.6}
            className="cursor-pointer hover:opacity-90 transition-opacity"
            onClick={() => onSelectCity()}
          />
          {pins.map((pin) => {
            const pt = projection(pin.coords);
            if (!pt) return null;
            const val = Number(pin[metric] || 0);
            const r = Math.max(4.5, Math.min(14, 4.5 + (val / maxVal) * 9.5));
            const isHovered = hovered?.label === pin.label;
            return (
              <g
                key={pin.label}
                transform={`translate(${pt[0]}, ${pt[1]})`}
                className="cursor-pointer"
                onMouseEnter={() => setHovered(pin)}
                onMouseLeave={() => setHovered(null)}
                onClick={() => onSelectCity(pin.topCity)}
              >
                <circle
                  r={r}
                  fill={isHovered ? colors.brandHover : colors.brand}
                  fillOpacity={0.88}
                  stroke="#FFFFFF"
                  strokeWidth={1.5}
                />
                {pin.company_count >= 5 || isHovered ? (
                  <text
                    y={-r - 4}
                    textAnchor="middle"
                    className="text-[9px] font-bold fill-ink pointer-events-none"
                  >
                    {pin.label.split(' / ')[0]} ({pin.company_count})
                  </text>
                ) : null}
              </g>
            );
          })}
        </svg>

        {hovered ? (
          <div className="mt-1 px-2.5 py-1.5 bg-surface-subtle border border-border-subtle rounded-lg flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="font-bold text-ink">{hovered.label}</div>
            <div className="flex flex-wrap items-center gap-1.5">
              <StatusChip label={`${hovered.company_count} Accounts`} tone="neutral" />
              <StatusChip label={`${hovered.current_count} Current`} tone="success" />
              <StatusChip label={`${hovered.potential_count} Potential`} tone="brand" />
              {hovered.open_opp_usd > 0 ? (
                <StatusChip
                  label={`$${Math.round(hovered.open_opp_usd).toLocaleString()} Open`}
                  tone="info"
                />
              ) : null}
            </div>
          </div>
        ) : (
          <div className="mt-1 px-2.5 py-1.5 text-xs text-muted flex items-center justify-between">
            <span>Showing {totalSriLanka.toLocaleString()} Sri Lanka retail accounts</span>
            <span>Hover a city hub for details</span>
          </div>
        )}
      </div>
    </Card>
  );
};
