import React, { useMemo, useState } from 'react';
import { geoMercator, geoPath } from 'd3-geo';
import sriLankaDistrictsGeo from '@/data/sriLankaDistrictsGeo.json';
import sriLankaProvincesGeo from '@/data/sriLankaProvincesGeo.json';
import { Card, StatusChip } from '@/components/ui';
import { colors } from '@/theme/tokens';

export type SriLankaMapLevel = 'province' | 'district' | 'city';
type MetricKey = 'company_count' | 'potential_count' | 'current_count' | 'open_opp_usd';

interface CityHub {
  label: string;
  cityFilter: string;
  coords: [number, number]; // [lng, lat]
  patterns: RegExp[];
}

const SRI_LANKA_HUBS: CityHub[] = [
  { label: 'Colombo & Suburbs', cityFilter: 'Colombo', coords: [79.8612, 6.9271], patterns: [/^colombo/i, /dehiwala/i, /mount lavinia/i, /rajagiriya/i, /nugegoda/i, /pannipitiya/i, /maharagama/i, /kotte/i, /nawala/i, /battaramulla/i, /malabe/i, /moratuwa/i, /kaduwela/i, /wattala/i, /kelaniya/i, /ja-ela/i, /boralesgamuwa/i, /wellawatta/i, /bambalapitiya/i, /kollupitiya/i, /piliyandala/i, /thalawathugoda/i, /kohuwala/i, /ratmalana/i, /homagama/i, /kottawa/i] },
  { label: 'Negombo', cityFilter: 'Negombo', coords: [79.8358, 7.2008], patterns: [/negombo/i, /katunayake/i, /seeduwa/i, /kochchikade/i] },
  { label: 'Gampaha', cityFilter: 'Gampaha', coords: [79.9999, 7.084], patterns: [/gampaha/i, /kadawatha/i, /kiribathgoda/i, /minuwangoda/i, /veyangoda/i, /ragama/i, /kandana/i, /nittambuwa/i] },
  { label: 'Kalutara / Bentota', cityFilter: 'Kalutara', coords: [79.9593, 6.5854], patterns: [/kalutara/i, /bentota/i, /beruwala/i, /wadduwa/i, /panadura/i, /aluthgama/i, /horana/i, /bandaragama/i] },
  { label: 'Galle / Hikkaduwa', cityFilter: 'Galle', coords: [80.221, 6.0535], patterns: [/galle/i, /hikkaduwa/i, /unawatuna/i, /ahangama/i, /koggala/i, /habaraduwa/i, /ambalangoda/i] },
  { label: 'Weligama / Matara', cityFilter: 'Matara', coords: [80.548, 5.9485], patterns: [/matara/i, /weligama/i, /mirissa/i, /dikwella/i, /tangalle/i] },
  { label: 'Hambantota / Yala', cityFilter: 'Hambantota', coords: [81.1185, 6.1246], patterns: [/hambantota/i, /yala/i, /tissamaharama/i] },
  { label: 'Kandy', cityFilter: 'Kandy', coords: [80.6337, 7.2906], patterns: [/kandy/i, /peradeniya/i, /katugastota/i, /gampola/i, /kundasale/i] },
  { label: 'Nuwara Eliya / Ella', cityFilter: 'Nuwara Eliya', coords: [80.7891, 6.9497], patterns: [/nuwara\s*eliya/i, /ella/i, /hatton/i, /bandarawela/i, /badulla/i, /haputale/i] },
  { label: 'Dambulla / Matale', cityFilter: 'Dambulla', coords: [80.6517, 7.8742], patterns: [/dambulla/i, /sigiriya/i, /habarana/i, /matale/i] },
  { label: 'Kurunegala', cityFilter: 'Kurunegala', coords: [80.3623, 7.4863], patterns: [/kurunegala/i, /kuliyapitiya/i, /pannala/i] },
  { label: 'Puttalam / Chilaw', cityFilter: 'Chilaw', coords: [79.8283, 8.0362], patterns: [/puttalam/i, /chilaw/i, /marawila/i, /kalpitiya/i, /wennappuwa/i] },
  { label: 'Anuradhapura', cityFilter: 'Anuradhapura', coords: [80.4037, 8.3114], patterns: [/anuradhapura/i] },
  { label: 'Polonnaruwa', cityFilter: 'Polonnaruwa', coords: [81.0003, 7.9403], patterns: [/polonnaruwa/i] },
  { label: 'Trincomalee', cityFilter: 'Trincomalee', coords: [81.2152, 8.5874], patterns: [/trincomalee/i, /nilaveli/i, /pasikudah/i] },
  { label: 'Batticaloa', cityFilter: 'Batticaloa', coords: [81.6924, 7.717], patterns: [/batticaloa/i, /arugam/i] },
  { label: 'Ratnapura', cityFilter: 'Ratnapura', coords: [80.3992, 6.6828], patterns: [/ratnapura/i, /avissawella/i] },
  { label: 'Jaffna', cityFilter: 'Jaffna', coords: [80.0255, 9.6615], patterns: [/jaffna/i] },
];

interface SriLankaMapCardProps {
  level: SriLankaMapLevel;
  onLevelChange: (lvl: SriLankaMapLevel) => void;
  byProvince: any[];
  byDistrict: any[];
  byCity: any[];
  totalSriLanka: number;
  onSelectProvince: (province: string) => void;
  onSelectDistrict: (district: string) => void;
  onSelectCity: (city: string) => void;
}

export const SriLankaMapCard: React.FC<SriLankaMapCardProps> = ({
  level,
  onLevelChange,
  byProvince,
  byDistrict,
  byCity,
  totalSriLanka,
  onSelectProvince,
  onSelectDistrict,
  onSelectCity,
}) => {
  const [metric, setMetric] = useState<MetricKey>('company_count');
  const [hovered, setHovered] = useState<{
    title: string;
    subtitle?: string;
    company_count: number;
    current_count: number;
    potential_count: number;
    open_opp_usd: number;
    province?: string;
    district?: string;
  } | null>(null);

  const districtFeatures = (sriLankaDistrictsGeo as any).features || [];
  const provinceFeatures = (sriLankaProvincesGeo as any).features || [];

  const { projection, pathGen } = useMemo(() => {
    const proj = geoMercator().fitExtent(
      [
        [28, 14],
        [332, 386],
      ],
      sriLankaProvincesGeo as any,
    );
    return { projection: proj, pathGen: geoPath().projection(proj) };
  }, []);

  const provinceMap = useMemo(() => {
    const m = new Map<string, any>();
    for (const r of byProvince || []) {
      if (r.province) m.set(String(r.province).toLowerCase(), r);
    }
    return m;
  }, [byProvince]);

  const districtMap = useMemo(() => {
    const m = new Map<string, any>();
    for (const r of byDistrict || []) {
      if (r.district) m.set(String(r.district).toLowerCase(), r);
    }
    return m;
  }, [byDistrict]);

  const cityPins = useMemo(() => {
    const agg = new Map<string, any>();
    for (const row of byCity || []) {
      const cname = String(row.city || '').trim();
      if (!cname) continue;
      const hub = SRI_LANKA_HUBS.find((h) => h.patterns.some((re) => re.test(cname)));
      if (!hub) continue;
      const cur = agg.get(hub.label) || {
        label: hub.label,
        cityFilter: hub.cityFilter,
        coords: hub.coords,
        company_count: 0,
        potential_count: 0,
        current_count: 0,
        open_opp_usd: 0,
      };
      cur.company_count += Number(row.company_count || 0);
      cur.potential_count += Number(row.potential_count || 0);
      cur.current_count += Number(row.current_count || 0);
      cur.open_opp_usd += Number(row.open_opp_usd || 0);
      agg.set(hub.label, cur);
    }
    return Array.from(agg.values()).filter((p) => Number(p[metric] || 0) > 0);
  }, [byCity, metric]);

  const maxDistrictVal = Math.max(
    1,
    ...(byDistrict || []).map((r) => Number(r[metric] || 0)),
  );
  const maxProvinceVal = Math.max(
    1,
    ...(byProvince || []).map((r) => Number(r[metric] || 0)),
  );
  const maxPinVal = Math.max(1, ...cityPins.map((p) => Number(p[metric] || 0)));

  const getPolygonFill = (distName: string, provName: string) => {
    if (level === 'city') {
      return colors.surfaceMuted;
    }
    const row =
      level === 'province'
        ? provinceMap.get(provName.toLowerCase())
        : districtMap.get(distName.toLowerCase());
    const val = Number(row?.[metric] || 0);
    if (val <= 0) return colors.surfaceMuted;

    const isHighlighted =
      level === 'province'
        ? hovered?.province === provName
        : hovered?.district === distName;
    if (isHighlighted) return colors.brandHover;

    const ratio = Math.min(1, val / (level === 'province' ? maxProvinceVal : maxDistrictVal));
    if (ratio >= 0.55) return colors.brand;
    if (ratio >= 0.2) return '#F2A388';
    return '#FAD6C8';
  };

  return (
    <Card
      title="Sri Lanka Retail Map"
      subtitle="Hover any province, district, or city pin for counts · Click to filter companies"
      headerAction={
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex items-center gap-0.5 bg-surface-muted p-0.5 rounded-full border border-border-subtle">
            {(['province', 'district', 'city'] as SriLankaMapLevel[]).map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => {
                  setHovered(null);
                  onLevelChange(lvl);
                }}
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold capitalize ${
                  level === lvl ? 'bg-white text-ink shadow-sm' : 'text-muted hover:text-ink'
                }`}
              >
                {lvl}
              </button>
            ))}
          </div>
          <div className="inline-flex items-center gap-0.5 bg-surface-muted p-0.5 rounded-full border border-border-subtle">
            {[
              { id: 'company_count', label: 'Accounts' },
              { id: 'potential_count', label: 'Potential' },
              { id: 'current_count', label: 'Current' },
              { id: 'open_opp_usd', label: 'Pipeline $' },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setMetric(m.id as MetricKey)}
                className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                  metric === m.id ? 'bg-brand-solid text-white' : 'text-muted hover:text-ink'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>
      }
      bodyClassName="p-2"
    >
      <div className="relative rounded-lg overflow-hidden bg-surface-subtle/40">
        <svg viewBox="0 0 360 400" className="w-full h-auto max-h-[340px] mx-auto block">
          {level === 'district'
            ? districtFeatures.map((f: any) => {
                const distName = String(f.properties?.district || '');
                const provName = String(f.properties?.province || '');
                const row = districtMap.get(distName.toLowerCase());

                return (
                  <path
                    key={distName}
                    d={pathGen(f) || ''}
                    fill={getPolygonFill(distName, provName)}
                    stroke="#FFFFFF"
                    strokeWidth={0.8}
                    className="cursor-pointer transition-colors"
                    onMouseEnter={() => {
                      setHovered({
                        title: `${distName} District`,
                        subtitle: `${provName} Province`,
                        company_count: Number(row?.company_count || 0),
                        current_count: Number(row?.current_count || 0),
                        potential_count: Number(row?.potential_count || 0),
                        open_opp_usd: Number(row?.open_opp_usd || 0),
                        province: provName,
                        district: distName,
                      });
                    }}
                    onMouseLeave={() => setHovered(null)}
                    onClick={() => {
                      if (distName) onSelectDistrict(distName);
                    }}
                  />
                );
              })
            : provinceFeatures.map((f: any) => {
                const provName = String(f.properties?.province || '');
                const row = provinceMap.get(provName.toLowerCase());

                return (
                  <path
                    key={provName}
                    d={pathGen(f) || ''}
                    fill={getPolygonFill('', provName)}
                    stroke="#FFFFFF"
                    strokeWidth={level === 'province' && hovered?.province === provName ? 1.5 : 1}
                    className={level === 'province' ? 'cursor-pointer transition-colors' : ''}
                    onMouseEnter={() => {
                      if (level !== 'province') return;
                      setHovered({
                        title: `${provName} Province`,
                        company_count: Number(row?.company_count || 0),
                        current_count: Number(row?.current_count || 0),
                        potential_count: Number(row?.potential_count || 0),
                        open_opp_usd: Number(row?.open_opp_usd || 0),
                        province: provName,
                      });
                    }}
                    onMouseLeave={() => {
                      if (level === 'province') setHovered(null);
                    }}
                    onClick={() => {
                      if (level === 'province' && provName) onSelectProvince(provName);
                    }}
                  />
                );
              })}

          {level === 'city'
            ? cityPins.map((pin) => {
                const pt = projection(pin.coords);
                if (!pt) return null;
                const val = Number(pin[metric] || 0);
                const r = Math.max(4.5, Math.min(14, 4.5 + (val / maxPinVal) * 9.5));
                const isHovered = hovered?.title === pin.label;
                return (
                  <g
                    key={pin.label}
                    transform={`translate(${pt[0]}, ${pt[1]})`}
                    className="cursor-pointer"
                    onMouseEnter={() =>
                      setHovered({
                        title: pin.label,
                        company_count: pin.company_count,
                        current_count: pin.current_count,
                        potential_count: pin.potential_count,
                        open_opp_usd: pin.open_opp_usd,
                      })
                    }
                    onMouseLeave={() => setHovered(null)}
                    onClick={() => onSelectCity(pin.cityFilter)}
                  >
                    <circle
                      r={r}
                      fill={isHovered ? colors.brandHover : colors.brand}
                      fillOpacity={0.9}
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
              })
            : null}
        </svg>

        {hovered ? (
          <div className="mt-1 px-2.5 py-1.5 bg-surface-subtle border border-border-subtle rounded-lg flex flex-wrap items-center justify-between gap-2 text-xs">
            <div>
              <span className="font-bold text-ink">{hovered.title}</span>
              {hovered.subtitle ? (
                <span className="text-[11px] text-muted ml-1.5">· {hovered.subtitle}</span>
              ) : null}
            </div>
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
            <span>Hover any {level} to see counts</span>
          </div>
        )}
      </div>
    </Card>
  );
};
