import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Sankey,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { X } from 'lucide-react';
import { CheckboxDropdown } from '../components/CheckboxDropdown';
import { CRSPageIntro } from '../components/CRSPageIntro';
import { KPICard } from '../components/KPICard';
import { YearRangeSelector } from '../components/YearRangeSelector';
import { WrappedCategoryTick, wrapTickLabel } from '../components/ChartTicks';
import {
  CLIMATE_FINANCE_OPTIONS,
  CLIMATE_FINANCE_RECORDS,
  CLIMATE_FINANCE_VALUE_UNIT,
  CLIMATE_FINANCE_YEAR_MAX,
  CLIMATE_FINANCE_YEAR_MIN,
  climateFinanceFmt,
  type ClimateFinanceRecord,
} from '../data/climateFinanceData';

type ClimateFinanceFilters = {
  yearMin: number;
  yearMax: number;
  regions: string[];
  sectors: string[];
  subSectors: string[];
  uses: string[];
  institutionTypes: string[];
  domesticInternational: string[];
  instruments: string[];
};

type RankingRow = {
  label: string;
  value: number;
  count: number;
};

type SankeyNode = {
  id: string;
  name: string;
  role: 'actor' | 'instrument' | 'sector' | 'subSector';
  totalValue: number;
  color?: string;
};

type SankeyColorBy = 'sourceType' | 'geography';

type SankeyLink = {
  source: number;
  target: number;
  sourceName: string;
  targetName: string;
  colorGroup: string;
  colorBy?: SankeyColorBy;
  value: number;
  color?: string;
};

type ClimateSankeyData = {
  nodes: SankeyNode[];
  links: SankeyLink[];
  finalLayer: 'sector' | 'subSector';
  singleSectorLabel?: string;
  colorBy: SankeyColorBy;
};

type ClimateSankeySelection = {
  name: string;
  role: SankeyNode['role'];
} | null;

const FILTER_OPTIONS = {
  regions: [...CLIMATE_FINANCE_OPTIONS.regions],
  sectors: [...CLIMATE_FINANCE_OPTIONS.sectors],
  subSectors: [...CLIMATE_FINANCE_OPTIONS.subSectors],
  uses: [...CLIMATE_FINANCE_OPTIONS.uses],
  institutionTypes: [...CLIMATE_FINANCE_OPTIONS.institutionTypes],
  domesticInternational: [...CLIMATE_FINANCE_OPTIONS.domesticInternational],
  instruments: [...CLIMATE_FINANCE_OPTIONS.instruments],
};

const SUBSECTOR_OPTION_GROUPS = FILTER_OPTIONS.sectors
  .map((sector) => {
    const subSectorTotals = new Map<string, number>();
    CLIMATE_FINANCE_RECORDS.forEach((record) => {
      if (record.sector !== sector) return;
      subSectorTotals.set(record.subSector, (subSectorTotals.get(record.subSector) ?? 0) + record.value);
    });
    return {
      title: sector,
      options: [...subSectorTotals.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .map(([subSector]) => subSector),
    };
  })
  .filter((group) => group.options.length > 0);

function getSubSectorChoices(sectors: string[]) {
  const groups = sectors.length
    ? SUBSECTOR_OPTION_GROUPS.filter((group) => sectors.includes(group.title))
    : SUBSECTOR_OPTION_GROUPS;
  return {
    groups,
    options: [...new Set(groups.flatMap((group) => group.options))],
  };
}

const DEFAULT_FILTERS: ClimateFinanceFilters = {
  yearMin: CLIMATE_FINANCE_YEAR_MIN,
  yearMax: CLIMATE_FINANCE_YEAR_MAX,
  regions: [],
  sectors: [],
  subSectors: [],
  uses: [],
  institutionTypes: [],
  domesticInternational: [],
  instruments: [],
};

const USE_COLORS: Record<string, string> = {
  Mitigation: '#2563EB',
  Adaptation: '#10B981',
  'Dual benefit': '#8B5CF6',
  Unknown: '#94A3B8',
};

const SECTOR_COLORS = [
  '#2563EB',
  '#10B981',
  '#F59E0B',
  '#8B5CF6',
  '#0EA5E9',
  '#DB2777',
  '#65A30D',
  '#475569',
];

const SOURCE_TYPE_COLORS: Record<string, string> = {
  Public: '#0F766E',
  Private: '#2563EB',
  Unknown: '#94A3B8',
};
const GEOGRAPHY_COLORS: Record<string, string> = {
  Domestic: '#F59E0B',
  International: '#8B5CF6',
  Unknown: '#94A3B8',
};
const ACTOR_COLORS = ['#0F766E', '#0EA5E9', '#2563EB', '#7C3AED', '#DB2777', '#EA580C', '#65A30D', '#0891B2'];
const INSTRUMENT_COLOR = '#60A5FA';
const SECTOR_COLOR = '#10B981';
const SUBSECTOR_COLOR = '#0EA5E9';
const SANKEY_NODE_PADDING = 32;
const CURRENCY_AXIS_WIDTH = 78;
const CLIMATE_FINANCE_DASHBOARD_URL = 'https://www.climatepolicyinitiative.org/resources/data-visualizations/global-landscape-of-climate-finance-data-dashboard/';

function recordMatchesFilters(record: ClimateFinanceRecord, filters: ClimateFinanceFilters) {
  if (record.year < filters.yearMin || record.year > filters.yearMax) return false;
  if (filters.regions.length && !filters.regions.includes(record.region)) return false;
  if (filters.sectors.length && !filters.sectors.includes(record.sector)) return false;
  if (filters.subSectors.length && !filters.subSectors.includes(record.subSector)) return false;
  if (filters.uses.length && !filters.uses.includes(record.use)) return false;
  if (filters.institutionTypes.length && !filters.institutionTypes.includes(record.institutionType)) return false;
  if (filters.domesticInternational.length && !filters.domesticInternational.includes(record.domesticInternational)) return false;
  if (filters.instruments.length && !filters.instruments.includes(record.instrument)) return false;
  return true;
}

function totalValue(records: ClimateFinanceRecord[]) {
  return records.reduce((sum, record) => sum + record.value, 0);
}

function summarize(records: ClimateFinanceRecord[]) {
  const regions = new Set<string>();
  const sectors = new Set<string>();
  let publicValue = 0;
  let transportValue = 0;
  let total = 0;

  records.forEach((record) => {
    regions.add(record.region);
    sectors.add(record.sector);
    total += record.value;
    if (record.institutionType === 'Public') publicValue += record.value;
    if (record.sector === 'Transport') transportValue += record.value;
  });

  return {
    total,
    publicValue,
    transportValue,
    publicShare: total > 0 ? (publicValue / total) * 100 : 0,
    transportShare: total > 0 ? (transportValue / total) * 100 : 0,
    recordCount: records.length,
    regionCount: regions.size,
    sectorCount: sectors.size,
  };
}

function rankingRows(records: ClimateFinanceRecord[], key: keyof ClimateFinanceRecord, top = 10): RankingRow[] {
  const buckets = new Map<string, RankingRow>();
  records.forEach((record) => {
    const label = String(record[key] || 'Unknown');
    const bucket = buckets.get(label) ?? { label, value: 0, count: 0 };
    bucket.value += record.value;
    bucket.count += 1;
    buckets.set(label, bucket);
  });

  return [...buckets.values()]
    .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label))
    .slice(0, top);
}

function yearUseStack(records: ClimateFinanceRecord[], yearMin: number, yearMax: number) {
  const uses = FILTER_OPTIONS.uses.filter((use) => records.some((record) => record.use === use));
  const byYear = new Map<number, { year: number; total: number; count: number; [key: string]: number }>();
  for (let year = yearMin; year <= yearMax; year += 1) {
    byYear.set(year, { year, total: 0, count: 0 });
    uses.forEach((use) => {
      byYear.get(year)![use] = 0;
    });
  }

  records.forEach((record) => {
    const row = byYear.get(record.year);
    if (!row) return;
    row[record.use] = (row[record.use] ?? 0) + record.value;
    row.total += record.value;
    row.count += 1;
  });

  return { rows: [...byYear.values()], uses };
}

function regionSectorStack(records: ClimateFinanceRecord[], top = 6) {
  const sectors = rankingRows(records, 'sector', top).map((row) => row.label);
  const rows = FILTER_OPTIONS.regions.map((region) => {
    const row: { region: string; total: number; [key: string]: number | string } = { region, total: 0 };
    sectors.forEach((sector) => {
      row[sector] = 0;
    });
    row['Other sectors'] = 0;

    records.forEach((record) => {
      if (record.region !== region) return;
      const key = sectors.includes(record.sector) ? record.sector : 'Other sectors';
      row[key] = Number(row[key]) + record.value;
      row.total = Number(row.total) + record.value;
    });
    return row;
  });

  const activeSectors = [...sectors, 'Other sectors'].filter((sector) => rows.some((row) => Number(row[sector]) > 0));
  return { rows, sectors: activeSectors };
}

function filterClimateSankeyRecords(records: ClimateFinanceRecord[], selection: ClimateSankeySelection) {
  if (!selection) return records;

  if (selection.role === 'actor') {
    const topActors = new Set(rankingRows(records, 'institutionSubtype', 8).map((row) => row.label));
    return records.filter((record) =>
      selection.name === 'Other actors'
        ? !topActors.has(record.institutionSubtype || 'Unknown')
        : record.institutionSubtype === selection.name,
    );
  }

  if (selection.role === 'instrument') {
    const topInstruments = new Set(rankingRows(records, 'instrument', 7).map((row) => row.label));
    return records.filter((record) =>
      selection.name === 'Other instruments'
        ? !topInstruments.has(record.instrument || 'Unknown')
        : record.instrument === selection.name,
    );
  }

  if (selection.role === 'sector') {
    const topSectors = new Set(rankingRows(records, 'sector', 8).map((row) => row.label));
    return records.filter((record) =>
      selection.name === 'Other sectors'
        ? !topSectors.has(record.sector || 'Unknown')
        : record.sector === selection.name,
    );
  }

  const topSubSectors = new Set(rankingRows(records, 'subSector', 10).map((row) => row.label));
  return records.filter((record) =>
    selection.name === 'Other sub-sectors'
      ? !topSubSectors.has(record.subSector || 'Unknown')
      : record.subSector === selection.name,
  );
}

function sankeyLinkColor(colorBy: SankeyColorBy, group: string) {
  const palette = colorBy === 'sourceType' ? SOURCE_TYPE_COLORS : GEOGRAPHY_COLORS;
  return palette[group] ?? palette.Unknown;
}

function buildSankeyData(records: ClimateFinanceRecord[], showSubSectors: boolean, colorBy: SankeyColorBy): ClimateSankeyData {
  const total = totalValue(records);
  const minVisibleValue = Math.max(0.005, total * 0.001);
  const actorSet = new Set(rankingRows(records, 'institutionSubtype', 8).map((row) => row.label));
  const instrumentSet = new Set(rankingRows(records, 'instrument', 7).map((row) => row.label));
  const finalLayer = showSubSectors ? 'subSector' : 'sector';
  const finalSet = new Set(rankingRows(records, finalLayer, showSubSectors ? 10 : 8).map((row) => row.label));
  const actorInstrument = new Map<string, number>();
  const instrumentDestination = new Map<string, number>();

  records.forEach((record) => {
    if (record.value <= 0) return;
    const actor = actorSet.has(record.institutionSubtype) ? record.institutionSubtype : 'Other actors';
    const instrument = instrumentSet.has(record.instrument) ? record.instrument : 'Other instruments';
    const rawDestination = showSubSectors ? record.subSector : record.sector;
    const destination = finalSet.has(rawDestination)
      ? rawDestination
      : showSubSectors
        ? 'Other sub-sectors'
        : 'Other sectors';
    const colorGroup = colorBy === 'sourceType'
      ? record.institutionType || 'Unknown'
      : record.domesticInternational || 'Unknown';
    actorInstrument.set(`${actor}|||${instrument}|||${colorGroup}`, (actorInstrument.get(`${actor}|||${instrument}|||${colorGroup}`) ?? 0) + record.value);
    instrumentDestination.set(`${instrument}|||${destination}|||${colorGroup}`, (instrumentDestination.get(`${instrument}|||${destination}|||${colorGroup}`) ?? 0) + record.value);
  });

  const actorInstrumentLinks = [...actorInstrument.entries()]
    .map(([key, value]) => {
      const [actor, instrument, colorGroup] = key.split('|||');
      return {
        sourceId: `actor::${actor}`,
        targetId: `instrument::${instrument}`,
        sourceName: actor,
        targetName: instrument,
        colorGroup,
        value,
      };
    })
    .filter((link) => link.value >= minVisibleValue);
  const instrumentDestinationLinks = [...instrumentDestination.entries()]
    .map(([key, value]) => {
      const [instrument, destination, colorGroup] = key.split('|||');
      return {
        sourceId: `instrument::${instrument}`,
        targetId: `${finalLayer}::${destination}`,
        sourceName: instrument,
        targetName: destination,
        colorGroup,
        value,
      };
    })
    .filter((link) => link.value >= minVisibleValue);
  const rawLinks = [...actorInstrumentLinks, ...instrumentDestinationLinks];

  const outgoingTotals = new Map<string, number>();
  const incomingTotals = new Map<string, number>();
  rawLinks.forEach((link) => {
    outgoingTotals.set(link.sourceId, (outgoingTotals.get(link.sourceId) ?? 0) + link.value);
    incomingTotals.set(link.targetId, (incomingTotals.get(link.targetId) ?? 0) + link.value);
  });
  const nodeTotals = new Map<string, number>();
  new Set([...outgoingTotals.keys(), ...incomingTotals.keys()]).forEach((nodeId) => {
    nodeTotals.set(nodeId, Math.max(outgoingTotals.get(nodeId) ?? 0, incomingTotals.get(nodeId) ?? 0));
  });

  const makeNodes = (role: SankeyNode['role'], labels: string[]) =>
    labels
      .map((name) => {
        const id = `${role}::${name}`;
        return { id, name, role, totalValue: nodeTotals.get(id) ?? 0 };
      })
      .filter((node) => node.totalValue > 0)
      .sort((a, b) => b.totalValue - a.totalValue || a.name.localeCompare(b.name));

  const actorLabels = [...new Set(actorInstrumentLinks.map((link) => link.sourceName))];
  const instrumentLabels = [...new Set([...actorInstrumentLinks.map((link) => link.targetName), ...instrumentDestinationLinks.map((link) => link.sourceName)])];
  const destinationLabels = [...new Set(instrumentDestinationLinks.map((link) => link.targetName))];
  const nodes: SankeyNode[] = [
    ...makeNodes('actor', actorLabels),
    ...makeNodes('instrument', instrumentLabels),
    ...makeNodes(finalLayer, destinationLabels),
  ].map((node, index) => ({
    ...node,
    color:
      node.role === 'actor'
        ? ACTOR_COLORS[index % ACTOR_COLORS.length]
        : node.role === 'instrument'
          ? INSTRUMENT_COLOR
          : node.role === 'subSector'
            ? SUBSECTOR_COLOR
            : SECTOR_COLOR,
  }));
  const nodeIndex = new Map(nodes.map((node, index) => [node.id, index]));

  const links: SankeyLink[] = rawLinks
    .filter((link) => nodeIndex.has(link.sourceId) && nodeIndex.has(link.targetId))
    .map((link) => ({
      source: nodeIndex.get(link.sourceId)!,
      target: nodeIndex.get(link.targetId)!,
      sourceName: link.sourceName,
      targetName: link.targetName,
      colorGroup: link.colorGroup,
      colorBy,
      value: link.value,
      color: sankeyLinkColor(colorBy, link.colorGroup),
    }))
    .sort((a, b) => b.value - a.value);

  const singleSectorLabel = showSubSectors ? [...new Set(records.map((record) => record.sector))][0] : undefined;

  return { nodes, links, finalLayer, singleSectorLabel, colorBy };
}

function TooltipBox({ active, payload, label, unitLabel = CLIMATE_FINANCE_VALUE_UNIT }: any) {
  if (!active || !payload?.length) return null;
  const rows = payload.filter((item: any) => Number(item.value) > 0);
  if (!rows.length) return null;

  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 shadow-lg">
      <p className="text-[13px] font-semibold text-slate-900">{label}</p>
      <div className="mt-2 space-y-1.5">
        {rows.map((item: any) => (
          <div key={item.dataKey} className="flex items-center justify-between gap-5 text-[12px]">
            <span style={{ color: item.color }}>{item.name ?? item.dataKey}</span>
            <span className="font-medium text-slate-700">{climateFinanceFmt.usdB(Number(item.value))}</span>
          </div>
        ))}
      </div>
      <p className="mt-2 border-t border-slate-100 pt-1.5 text-[11px] text-slate-400">{unitLabel}</p>
    </div>
  );
}

function RankingTooltip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null;
  const row = payload[0]?.payload;
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 shadow-lg">
      <p className="text-[13px] font-semibold text-slate-900">{label}</p>
      <p className="mt-1 text-[12px] font-medium text-slate-700">{climateFinanceFmt.usdB(Number(payload[0].value))}</p>
      {row?.count != null ? <p className="mt-1 text-[11px] text-slate-400">{climateFinanceFmt.num(row.count)} rows</p> : null}
    </div>
  );
}

function ClimateFiltersPanel({
  filters,
  setFilters,
  resetFilters,
}: {
  filters: ClimateFinanceFilters;
  setFilters: (updater: (prev: ClimateFinanceFilters) => ClimateFinanceFilters) => void;
  resetFilters: () => void;
}) {
  const subSectorChoices = getSubSectorChoices(filters.sectors);
  const activeCount =
    filters.regions.length +
    filters.sectors.length +
    filters.subSectors.length +
    filters.uses.length +
    filters.institutionTypes.length +
    filters.domesticInternational.length +
    filters.instruments.length +
    (filters.yearMin > CLIMATE_FINANCE_YEAR_MIN ? 1 : 0) +
    (filters.yearMax < CLIMATE_FINANCE_YEAR_MAX ? 1 : 0);

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-4 flex items-center justify-between gap-4">
        <p className="text-[13px] font-semibold text-slate-500">Filters</p>
        {activeCount > 0 ? (
          <button
            type="button"
            onClick={resetFilters}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-[12px] font-medium text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-900"
          >
            <X size={14} />
            Reset
          </button>
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-6 2xl:grid-cols-10">
        <div className="xl:col-span-2">
          <YearRangeSelector
            label="Year"
            min={CLIMATE_FINANCE_YEAR_MIN}
            max={CLIMATE_FINANCE_YEAR_MAX}
            yearMin={filters.yearMin}
            yearMax={filters.yearMax}
            onChange={(yearMin, yearMax) => setFilters((prev) => ({ ...prev, yearMin, yearMax }))}
          />
        </div>
        <div className="xl:col-span-2">
          <CheckboxDropdown
            label="Region"
            options={FILTER_OPTIONS.regions}
            selected={filters.regions}
            onChange={(regions) => setFilters((prev) => ({ ...prev, regions }))}
          />
        </div>
        <div className="xl:col-span-2">
          <CheckboxDropdown
            label="Sector"
            options={FILTER_OPTIONS.sectors}
            selected={filters.sectors}
            onChange={(sectors) =>
              setFilters((prev) => {
                const validSubSectors = new Set(getSubSectorChoices(sectors).options);
                return {
                  ...prev,
                  sectors,
                  subSectors: prev.subSectors.filter((subSector) => validSubSectors.has(subSector)),
                };
              })
            }
          />
        </div>
        <div className="xl:col-span-2">
          <CheckboxDropdown
            label="Sub-Sector"
            options={subSectorChoices.options}
            optionGroups={subSectorChoices.groups}
            selected={filters.subSectors}
            onChange={(subSectors) => setFilters((prev) => ({ ...prev, subSectors }))}
          />
        </div>
        <CheckboxDropdown
          label="Use"
          options={FILTER_OPTIONS.uses}
          selected={filters.uses}
          onChange={(uses) => setFilters((prev) => ({ ...prev, uses }))}
        />
        <CheckboxDropdown
          label="Source Type"
          options={FILTER_OPTIONS.institutionTypes}
          selected={filters.institutionTypes}
          onChange={(institutionTypes) => setFilters((prev) => ({ ...prev, institutionTypes }))}
        />
        <CheckboxDropdown
          label="Flow Geography"
          options={FILTER_OPTIONS.domesticInternational}
          selected={filters.domesticInternational}
          onChange={(domesticInternational) => setFilters((prev) => ({ ...prev, domesticInternational }))}
        />
        <div className="xl:col-span-2">
          <CheckboxDropdown
            label="Instrument"
            options={FILTER_OPTIONS.instruments}
            selected={filters.instruments}
            onChange={(instruments) => setFilters((prev) => ({ ...prev, instruments }))}
          />
        </div>
      </div>
    </div>
  );
}

function RankingChart({
  title,
  subtitle,
  data,
  color,
  axisWidth = 230,
}: {
  title: string;
  subtitle: string;
  data: RankingRow[];
  color: string;
  axisWidth?: number;
}) {
  const chartHeight = Math.max(330, data.length * 36 + 58);

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <p className="mb-1 text-base font-semibold text-slate-900">{title}</p>
      <p className="mb-4 text-sm text-slate-500">{subtitle}</p>
      {data.length ? (
        <ResponsiveContainer width="100%" height={chartHeight}>
          <BarChart data={data} layout="vertical" margin={{ top: 0, right: 16, left: 12, bottom: 0 }} barCategoryGap={6}>
            <CartesianGrid strokeDasharray="3 3" stroke="#F1F5F9" horizontal={false} />
            <XAxis
              type="number"
              tick={{ fontSize: 12, fill: '#64748B' }}
              tickLine={false}
              axisLine={false}
              tickFormatter={(value: number) => climateFinanceFmt.usdB(value)}
            />
            <YAxis
              type="category"
              dataKey="label"
              width={axisWidth}
              tick={<WrappedCategoryTick maxChars={23} fontSize={12} fill="#334155" lineHeight={13} />}
              tickLine={false}
              axisLine={false}
              interval={0}
            />
            <Tooltip content={<RankingTooltip />} />
            <Bar dataKey="value" fill={color} fillOpacity={0.86} radius={[0, 3, 3, 0]} maxBarSize={15} />
          </BarChart>
        </ResponsiveContainer>
      ) : (
        <div className="flex h-[330px] items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50 text-sm text-slate-500">
          No records match the current filters.
        </div>
      )}
    </div>
  );
}

function getSankeyHoverCoordinate(entry: any, type: 'node' | 'link') {
  if (type === 'node') {
    return { x: entry.x + entry.width / 2, y: entry.y + entry.height / 2 };
  }
  return { x: (entry.sourceX + entry.targetX) / 2, y: (entry.sourceY + entry.targetY) / 2 };
}

function sankeyRoleLabel(role: SankeyNode['role']) {
  if (role === 'actor') return 'Institution subtype';
  if (role === 'instrument') return 'Instrument';
  if (role === 'subSector') return 'Sub-sector';
  return 'Sector';
}

function sankeyColorLabel(colorBy: SankeyColorBy) {
  return colorBy === 'sourceType' ? 'public/private' : 'domestic/international';
}

function buildSankeyHoverState(entry: any, type: 'node' | 'link') {
  const coordinate = getSankeyHoverCoordinate(entry, type);
  if (type === 'link') {
    if (!entry.sourceName || !entry.targetName || !(entry.value > 0)) return null;
    return {
      x: coordinate.x,
      y: coordinate.y,
      title: `${entry.sourceName} -> ${entry.targetName}`,
      value: climateFinanceFmt.usdB(entry.value),
      subtitle: `${sankeyColorLabel(entry.colorBy ?? 'sourceType')}: ${entry.colorGroup ?? 'Unknown'} | ${CLIMATE_FINANCE_VALUE_UNIT}`,
    };
  }

  const node = entry.payload;
  if (!node?.name || !(node.totalValue > 0)) return null;
  return {
    x: coordinate.x,
    y: coordinate.y,
    title: node.name,
    value: climateFinanceFmt.usdB(node.totalValue),
    subtitle: `${sankeyRoleLabel(node.role)} total`,
  };
}

function ClimateSankeyNode(props: any) {
  const { x, y, width, height, payload, onSelect, isActive, ...rest } = props;
  const isActor = payload?.role === 'actor';
  const isInstrument = payload?.role === 'instrument';
  const labelX = isActor ? x - 12 : isInstrument ? x + width + 8 : x + width + 12;
  const anchor = isActor ? 'end' : 'start';
  const lines = wrapTickLabel(payload?.name ?? '', isInstrument ? 21 : 23);

  return (
    <g {...rest} onClick={() => onSelect?.(payload)} style={{ cursor: 'pointer' }}>
      <rect
        x={x}
        y={y}
        width={width}
        height={height}
        fill={payload?.color ?? INSTRUMENT_COLOR}
        fillOpacity={0.92}
        stroke={isActive ? '#0F172A' : 'transparent'}
        strokeWidth={isActive ? 1.5 : 0}
        rx={3}
      />
      <text
        x={labelX}
        y={y + height / 2}
        textAnchor={anchor}
        dominantBaseline="middle"
        fontSize={12}
        fill="#334155"
        stroke="#FFFFFF"
        strokeWidth={4}
        strokeLinejoin="round"
        paintOrder="stroke"
      >
        {lines.map((line: string, lineIndex: number) => (
          <tspan key={`${payload?.id}-${lineIndex}`} x={labelX} dy={lineIndex === 0 ? -((lines.length - 1) * 14) / 2 : 14}>
            {line}
          </tspan>
        ))}
      </text>
    </g>
  );
}

function ClimateSankeyLink(props: any) {
  const {
    sourceX,
    targetX,
    sourceY,
    targetY,
    sourceControlX,
    targetControlX,
    linkWidth,
    payload,
    className,
    onClick,
    onMouseEnter,
    onMouseLeave,
  } = props;
  const width = Math.max(linkWidth ?? 0, 1);
  const y0Top = sourceY - width / 2;
  const y0Bottom = sourceY + width / 2;
  const y1Top = targetY - width / 2;
  const y1Bottom = targetY + width / 2;
  const path = [
    `M${sourceX},${y0Top}`,
    `C${sourceControlX},${y0Top} ${targetControlX},${y1Top} ${targetX},${y1Top}`,
    `L${targetX},${y1Bottom}`,
    `C${targetControlX},${y1Bottom} ${sourceControlX},${y0Bottom} ${sourceX},${y0Bottom}`,
    'Z',
  ].join(' ');

  return (
    <path
      className={className}
      d={path}
      fill={payload?.color ?? INSTRUMENT_COLOR}
      fillOpacity={0.42}
      stroke="none"
      onClick={onClick}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    />
  );
}

function estimateSankeyColumnHeight(nodes: SankeyNode[], role: SankeyNode['role']) {
  const roleNodes = nodes.filter((node) => node.role === role);
  if (!roleNodes.length) return 0;
  const labelHeights = roleNodes.map((node) => Math.max(38, wrapTickLabel(node.name, role === 'instrument' ? 21 : 23).length * 14 + 12));
  return labelHeights.reduce((sum, height) => sum + height, 0) + (roleNodes.length - 1) * SANKEY_NODE_PADDING + 60;
}

function ClimateFinanceSankey({
  data,
  colorBy,
  onColorByChange,
  selectedNode,
  onNodeSelect,
}: {
  data: ClimateSankeyData;
  colorBy: SankeyColorBy;
  onColorByChange: (value: SankeyColorBy) => void;
  selectedNode: ClimateSankeySelection;
  onNodeSelect: (node: ClimateSankeySelection) => void;
}) {
  const [hoveredItem, setHoveredItem] = useState<{ x: number; y: number; title: string; value: string; subtitle: string } | null>(null);
  const sankeyHeight = Math.max(
    520,
    estimateSankeyColumnHeight(data.nodes, 'actor'),
    estimateSankeyColumnHeight(data.nodes, 'instrument'),
    estimateSankeyColumnHeight(data.nodes, data.finalLayer),
  );
  const flowSubtitle = data.finalLayer === 'subSector'
    ? `Institution subtype to instrument to sub-sector for ${data.singleSectorLabel ?? 'the selected sector'}.`
    : 'Institution subtype to instrument to sector. Select a single sector to show sub-sectors as the final flow layer.';
  const legendItems = Object.entries(colorBy === 'sourceType' ? SOURCE_TYPE_COLORS : GEOGRAPHY_COLORS);
  const handleNodeSelect = (node?: SankeyNode) => {
    if (!node?.name || !node.role) return;
    onNodeSelect(selectedNode?.name === node.name && selectedNode.role === node.role ? null : { name: node.name, role: node.role });
  };
  const nodeRenderer = (props: any) => (
    <ClimateSankeyNode
      {...props}
      onSelect={handleNodeSelect}
      isActive={Boolean(selectedNode && selectedNode.name === props.payload?.name && selectedNode.role === props.payload?.role)}
    />
  );

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <p className="mb-1 text-lg font-semibold text-slate-900">Finance Flow Structure</p>
          <p className="text-sm text-slate-500">
            {flowSubtitle} Smaller links are grouped into "Other" nodes to keep the view readable.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-1">
          {([
            ['sourceType', 'Public/private'],
            ['geography', 'Domestic/international'],
          ] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => onColorByChange(value)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                colorBy === value ? 'bg-slate-900 text-white shadow-sm' : 'text-slate-600 hover:bg-white hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] font-medium text-slate-500">
        {selectedNode ? (
          <button
            type="button"
            onClick={() => onNodeSelect(null)}
            className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-emerald-700 transition hover:border-emerald-300 hover:bg-emerald-100"
          >
            Showing {sankeyRoleLabel(selectedNode.role).toLowerCase()}: {selectedNode.name} | Clear
          </button>
        ) : null}
        <span className={selectedNode ? 'text-slate-400' : 'ml-auto text-slate-400'}>Link colors:</span>
        {legendItems.map(([label, color]) => (
          <span key={label} className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: color }} />
            {label}
          </span>
        ))}
      </div>
      {data.links.length ? (
        <div className="relative">
          <ResponsiveContainer width="100%" height={sankeyHeight}>
            <Sankey
              data={data}
              nodePadding={SANKEY_NODE_PADDING}
              nodeWidth={14}
              sort={false}
              margin={{ top: 24, right: 270, left: 250, bottom: 24 }}
              node={nodeRenderer}
              link={<ClimateSankeyLink />}
              onMouseEnter={(entry: any, type: 'node' | 'link') => setHoveredItem(buildSankeyHoverState(entry, type))}
              onMouseLeave={() => setHoveredItem(null)}
            />
          </ResponsiveContainer>
          {hoveredItem ? (
            <div
              className="pointer-events-none absolute z-10 -translate-y-1/2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-sm"
              style={{ left: Math.min(hoveredItem.x + 12, 980), top: hoveredItem.y }}
            >
              <div className="font-medium text-slate-700">{hoveredItem.title}</div>
              <div className="mt-1 text-slate-900">{hoveredItem.value}</div>
              <div className="mt-0.5 text-slate-500">{hoveredItem.subtitle}</div>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="flex min-h-[520px] items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-500">
          No finance flow data is available for the current filters.
        </div>
      )}
    </div>
  );
}

export function ClimateFinance() {
  const [filters, setFiltersState] = useState<ClimateFinanceFilters>(DEFAULT_FILTERS);
  const [sankeyColorBy, setSankeyColorBy] = useState<SankeyColorBy>('sourceType');
  const [sankeySelection, setSankeySelection] = useState<ClimateSankeySelection>(null);
  const setFilters = (updater: (prev: ClimateFinanceFilters) => ClimateFinanceFilters) => setFiltersState((prev) => updater(prev));
  const resetFilters = () => {
    setFiltersState(DEFAULT_FILTERS);
    setSankeySelection(null);
  };

  const filteredRecords = useMemo(
    () => CLIMATE_FINANCE_RECORDS.filter((record) => recordMatchesFilters(record, filters)),
    [filters],
  );
  const summary = useMemo(() => summarize(filteredRecords), [filteredRecords]);
  const yearUseData = useMemo(
    () => yearUseStack(filteredRecords, filters.yearMin, filters.yearMax),
    [filteredRecords, filters.yearMax, filters.yearMin],
  );
  const regionSectorData = useMemo(() => regionSectorStack(filteredRecords), [filteredRecords]);
  const topSectors = useMemo(() => rankingRows(filteredRecords, 'sector'), [filteredRecords]);
  const topSubSectors = useMemo(() => rankingRows(filteredRecords, 'subSector'), [filteredRecords]);
  const topInstruments = useMemo(() => rankingRows(filteredRecords, 'instrument'), [filteredRecords]);
  const topActors = useMemo(() => rankingRows(filteredRecords, 'institutionSubtype'), [filteredRecords]);
  const sankeyRecords = useMemo(() => filterClimateSankeyRecords(filteredRecords, sankeySelection), [filteredRecords, sankeySelection]);
  const showSankeySubSectors = useMemo(() => {
    if (sankeySelection?.role === 'subSector') return true;
    if (sankeySelection?.role === 'sector' && sankeySelection.name !== 'Other sectors') return true;
    if (filters.sectors.length === 1) return true;
    return new Set(sankeyRecords.map((record) => record.sector)).size === 1;
  }, [filters.sectors.length, sankeyRecords, sankeySelection]);
  const sankeyData = useMemo(
    () => buildSankeyData(sankeyRecords, showSankeySubSectors, sankeyColorBy),
    [sankeyColorBy, sankeyRecords, showSankeySubSectors],
  );

  return (
    <div className="min-h-screen bg-slate-50/50 p-6">
      <div className="mx-auto max-w-[1440px] space-y-6">
        <CRSPageIntro
          title="Climate Finance"
          note={
            <>
              Source:{' '}
              <a
                href={CLIMATE_FINANCE_DASHBOARD_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-blue-700 underline decoration-blue-300 underline-offset-2 hover:text-blue-800"
              >
                Climate Policy Initiative Global Landscape of Climate Finance Data Dashboard
              </a>
              .
            </>
          }
        >
          <p>
            This page tracks climate finance flows deployed in Asia using the CPI Global Landscape of Climate Finance 2025 dataset. The data follows finance by destination region, actor type, instrument, climate objective, sector, and subsector.
          </p>
          <p>
            The methodology defines climate finance as primary capital flows directed toward low-carbon and climate-resilient development interventions. This view is limited to destination regions in Central Asia & Eastern Europe, East Asia & Pacific, and South Asia.
          </p>
        </CRSPageIntro>

        <ClimateFiltersPanel filters={filters} setFilters={setFilters} resetFilters={resetFilters} />

        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <KPICard label="Climate Finance" value={climateFinanceFmt.usdB(summary.total)} />
          <KPICard
            label="Transport Finance"
            value={climateFinanceFmt.usdB(summary.transportValue)}
            sub={`${climateFinanceFmt.pct(summary.transportShare)} of current selection`}
          />
          <KPICard
            label="Public Finance"
            value={climateFinanceFmt.usdB(summary.publicValue)}
            sub={`${climateFinanceFmt.pct(summary.publicShare)} of current selection`}
          />
          <KPICard
            label="Rows"
            value={climateFinanceFmt.num(summary.recordCount)}
            sub={`${summary.regionCount} regions | ${summary.sectorCount} sectors`}
          />
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.25fr,1fr]">
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="mb-1 text-base font-semibold text-slate-900">Climate Finance over Time</p>
            <p className="mb-4 text-sm text-slate-500">Annual finance by climate objective in the current filtered selection.</p>
            <ResponsiveContainer width="100%" height={320}>
              <BarChart data={yearUseData.rows} margin={{ top: 10, right: 20, left: 8, bottom: 10 }} barCategoryGap="10%">
                <CartesianGrid strokeDasharray="3 3" stroke="#F1F5F9" vertical={false} />
                <XAxis dataKey="year" tick={{ fontSize: 11, fill: '#64748B' }} tickLine={false} axisLine={false} />
                <YAxis
                  width={CURRENCY_AXIS_WIDTH}
                  tickMargin={8}
                  tick={{ fontSize: 11, fill: '#64748B' }}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(value: number) => climateFinanceFmt.usdB(value)}
                />
                <Tooltip content={<TooltipBox />} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                {yearUseData.uses.map((use) => (
                  <Bar key={use} dataKey={use} stackId="use" fill={USE_COLORS[use] ?? '#64748B'} maxBarSize={30} />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="mb-1 text-base font-semibold text-slate-900">Destination Regions by Sector</p>
            <p className="mb-4 text-sm text-slate-500">Top sectors across the three Asia destination regions.</p>
            <ResponsiveContainer width="100%" height={320}>
              <BarChart data={regionSectorData.rows} layout="vertical" margin={{ top: 8, right: 20, left: 20, bottom: 8 }} barCategoryGap={16}>
                <CartesianGrid strokeDasharray="3 3" stroke="#F1F5F9" horizontal={false} />
                <XAxis
                  type="number"
                  tick={{ fontSize: 11, fill: '#64748B' }}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(value: number) => climateFinanceFmt.usdB(value)}
                />
                <YAxis
                  type="category"
                  dataKey="region"
                  width={148}
                  tick={<WrappedCategoryTick maxChars={18} fontSize={12} fill="#334155" lineHeight={13} />}
                  tickLine={false}
                  axisLine={false}
                  interval={0}
                />
                <Tooltip content={<TooltipBox />} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                {regionSectorData.sectors.map((sector, index) => (
                  <Bar key={sector} dataKey={sector} stackId="sector" fill={sector === 'Other sectors' ? '#94A3B8' : SECTOR_COLORS[index % SECTOR_COLORS.length]} />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <RankingChart
            title="Top Sectors"
            subtitle="Largest climate finance sectors in the current selection."
            data={topSectors}
            color="#2563EB"
          />
          <RankingChart
            title="Top Sub-Sectors"
            subtitle="Largest sub-sectors and climate solution groupings."
            data={topSubSectors}
            color="#10B981"
          />
          <RankingChart
            title="Financial Instruments"
            subtitle="Instrument mix by reported climate finance value."
            data={topInstruments}
            color="#8B5CF6"
          />
          <RankingChart
            title="Institution Subtypes"
            subtitle="Reported finance sources by CPI institution layer 2."
            data={topActors}
            color="#0F766E"
          />
        </div>

        <ClimateFinanceSankey
          data={sankeyData}
          colorBy={sankeyColorBy}
          onColorByChange={setSankeyColorBy}
          selectedNode={sankeySelection}
          onNodeSelect={setSankeySelection}
        />
      </div>
    </div>
  );
}
