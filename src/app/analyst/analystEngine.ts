export type AnalystMetric = string;
export type AnalystKind = 'aggregate' | 'period_comparison' | 'concentration';
export type AnalystSort = 'desc' | 'asc';
export type ComparisonSort = 'increase' | 'decrease' | 'absolute';

export type ComparisonPeriod = {
  label?: string;
  yearMin?: number;
  yearMax?: number;
};

export type AnalystPlan = {
  dataset?: string;
  kind: AnalystKind;
  metric: AnalystMetric;
  groupBy: string[];
  filters: Record<string, string[] | number | undefined>;
  limit: number;
  sort?: AnalystSort;
  splitYear?: number | null;
  comparisonPeriods?: {
    before_or_at?: ComparisonPeriod;
    after?: ComparisonPeriod;
  } | null;
  comparisonSort?: ComparisonSort | null;
  threshold?: number | null;
  limitations?: string[];
  rationale?: string;
};

type AnalystRow = {
  y: number | null;
  tags: string[];
  [key: string]: string | string[] | number | null;
};

type MetricConfig = {
  label?: string;
  output_field?: string;
  unit?: string;
  additive?: boolean;
  numerator?: string;
  denominator?: string;
};

export type AnalystMart = {
  version: number;
  dataset_id?: string;
  notes?: string[];
  metrics: Record<string, string>;
  metric_catalog?: Record<string, MetricConfig>;
  default_metric?: string;
  tags?: Record<string, string>;
  coverage?: Record<string, number | string | null>;
  columns: string[];
  encoded_dimensions: string[];
  tag_fields: string[];
  dictionary: Record<string, string[]>;
  rows: unknown[][];
};

type DecodedMart = Omit<AnalystMart, 'rows'> & {
  dataset_id: string;
  rows: AnalystRow[];
};

export type AnalystResult = {
  dataset: {
    id: string;
    title?: string;
    unit_note?: string;
  };
  kind: AnalystKind;
  plan: AnalystPlan;
  metric_catalog?: Record<string, MetricConfig>;
  dimension_catalog?: Record<string, { label?: string }>;
  totals?: AggregateOutput;
  rows: Array<AggregateOutput | PeriodComparisonOutput>;
  row_count_returned: number;
  split_year?: number | null;
  periods?: Record<string, string>;
  threshold?: number | null;
  threshold_reached?: boolean;
};

type AggregateOutput = {
  label: string;
  fields: Record<string, string | number | null>;
  values: Record<string, number | null>;
  records: number;
  commitment_usd_m_2024?: number;
  disbursement_usd_m_2024?: number;
  climate_finance_usd_b?: number;
  disbursement_commitment_ratio?: number | null;
  commitment_per_record_usd_m_2024?: number | null;
  disbursement_per_record_usd_m_2024?: number | null;
  climate_finance_per_row_usd_b?: number | null;
  share?: number;
  cumulative_share?: number;
};

type PeriodComparisonOutput = {
  label: string;
  fields: Record<string, string | number | null>;
  before_or_at: AggregateOutput;
  after: AggregateOutput;
  change: number;
  pct_change: number | null;
};

const DEFAULT_DATASET = 'crs_transport';
const DATASET_MART_FILES: Record<string, string> = {
  crs_transport: 'analyst-mart.json',
  theme_transport: 'analyst-theme-mart.json',
  climate_finance: 'analyst-climate-mart.json',
};

const martPromises = new Map<string, Promise<DecodedMart>>();

function round(value: number, digits = 1) {
  const factor = 10 ** digits;
  return Math.round(Number(value || 0) * factor) / factor;
}

function normalizeDatasetId(dataset?: string | null) {
  return dataset && DATASET_MART_FILES[dataset] ? dataset : DEFAULT_DATASET;
}

function metricConfig(mart: DecodedMart, metric: string): MetricConfig {
  return mart.metric_catalog?.[metric] || { label: metric, output_field: mart.metrics?.[metric] || metric, additive: true };
}

function metricLabel(mart: DecodedMart | Pick<AnalystResult, 'metric_catalog'>, metric: string) {
  return mart.metric_catalog?.[metric]?.label || metric;
}

function metricUnit(mart: DecodedMart | Pick<AnalystResult, 'metric_catalog'>, metric: string) {
  return mart.metric_catalog?.[metric]?.unit || '';
}

function additiveMetrics(mart: DecodedMart) {
  return Object.keys(mart.metrics || {}).filter((metric) => metricConfig(mart, metric).additive !== false);
}

function derivedMetrics(mart: DecodedMart) {
  return Object.keys(mart.metrics || {}).filter((metric) => metricConfig(mart, metric).additive === false);
}

function defaultMetric(mart: DecodedMart) {
  return mart.default_metric && mart.metrics[mart.default_metric]
    ? mart.default_metric
    : Object.keys(mart.metrics || {})[0] || 'c';
}

function formatMoney(value: number, unit: string) {
  const suffix = unit.toLowerCase().includes('billion') ? 'B' : 'M';
  return `$${round(value, 1).toLocaleString('en-US')}${suffix}`;
}

function formatMetric(value: number | null | undefined, metric: string, catalog?: Record<string, MetricConfig>) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return 'n/a';
  const unit = catalog?.[metric]?.unit || '';
  const lowerUnit = unit.toLowerCase();
  if (lowerUnit.includes('percent')) return `${round(Number(value), 1).toLocaleString('en-US')}%`;
  if (lowerUnit.includes('usd')) return formatMoney(Number(value), unit);
  if (metric === 'n' || lowerUnit === 'rows' || lowerUnit.includes('transaction')) {
    return round(Number(value), 0).toLocaleString('en-US');
  }
  return round(Number(value), 3).toLocaleString('en-US');
}

function decodeMart(rawMart: AnalystMart, datasetId: string): DecodedMart {
  const encodedDimensions = new Set(rawMart.encoded_dimensions || []);
  const rows = rawMart.rows.map((values) => {
    const row: Record<string, unknown> = {};
    rawMart.columns.forEach((column, index) => {
      const value = values[index];
      if (encodedDimensions.has(column)) {
        row[column] = rawMart.dictionary?.[column]?.[Number(value)] ?? 'Unknown';
      } else if (column === 'tags') {
        row.tags = Array.isArray(value)
          ? value.map((tagIndex) => rawMart.tag_fields?.[Number(tagIndex)]).filter(Boolean)
          : [];
      } else {
        row[column] = value;
      }
    });
    return row as AnalystRow;
  });

  return { ...rawMart, dataset_id: rawMart.dataset_id || datasetId, rows };
}

export async function loadAnalystMart(dataset?: string | null): Promise<DecodedMart> {
  const datasetId = normalizeDatasetId(dataset);
  if (!martPromises.has(datasetId)) {
    const file = DATASET_MART_FILES[datasetId];
    const url = `${import.meta.env.BASE_URL}data/${file}`;
    martPromises.set(
      datasetId,
      fetch(url, { headers: { Accept: 'application/json' } })
        .then((response) => {
          if (!response.ok) throw new Error(`Could not load ${datasetId} analyst data mart: HTTP ${response.status}`);
          return response.json() as Promise<AnalystMart>;
        })
        .then((mart) => decodeMart(mart, datasetId)),
    );
  }
  return martPromises.get(datasetId)!;
}

function coerceList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((item) => String(item)).filter(Boolean);
  if (typeof value === 'string' && value) return [value];
  return [];
}

function sanitizeComparisonPeriod(period: unknown): ComparisonPeriod | null {
  if (!period || typeof period !== 'object') return null;
  const input = period as ComparisonPeriod;
  const yearMin = Number(input.yearMin);
  const yearMax = Number(input.yearMax);
  const output: ComparisonPeriod = {};
  if (Number.isFinite(yearMin)) output.yearMin = yearMin;
  if (Number.isFinite(yearMax)) output.yearMax = yearMax;
  if (typeof input.label === 'string' && input.label.trim()) output.label = input.label.trim().slice(0, 60);
  return Object.keys(output).length ? output : null;
}

function sanitizeComparisonPeriods(periods: unknown): AnalystPlan['comparisonPeriods'] {
  if (!periods || typeof periods !== 'object') return null;
  const input = periods as NonNullable<AnalystPlan['comparisonPeriods']>;
  const before = sanitizeComparisonPeriod(input.before_or_at);
  const after = sanitizeComparisonPeriod(input.after);
  if (!before && !after) return null;
  return {
    ...(before ? { before_or_at: before } : {}),
    ...(after ? { after } : {}),
  };
}

export function validateAnalystPlan(plan: unknown, mart?: DecodedMart): AnalystPlan {
  const input = (plan && typeof plan === 'object' ? plan : {}) as Partial<AnalystPlan>;
  const datasetId = normalizeDatasetId(input.dataset || mart?.dataset_id);
  const allowedKinds = new Set<AnalystKind>(['aggregate', 'period_comparison', 'concentration']);
  const kind: AnalystKind = allowedKinds.has(input.kind as AnalystKind) ? input.kind as AnalystKind : 'aggregate';

  const metricKeys = mart ? Object.keys(mart.metrics || {}) : ['c', 'd', 'n'];
  const additive = mart ? new Set(additiveMetrics(mart)) : new Set(['c', 'd', 'n']);
  const requestedMetric = String(input.metric || (mart ? defaultMetric(mart) : 'c'));
  const metric = metricKeys.includes(requestedMetric) ? requestedMetric : (mart ? defaultMetric(mart) : 'c');
  const safeMetric = kind === 'concentration' && !additive.has(metric) ? [...additive][0] || metric : metric;

  const allowedGroupBy = mart
    ? new Set(['y', ...mart.encoded_dimensions, ...(mart.tag_fields?.length ? ['tag'] : [])])
    : new Set(['y', 'donor', 'agency', 'recipient', 'scope', 'region', 'mode', 'mode_detail', 'flow', 'purpose', 'tag']);
  const allowedFilters = mart
    ? new Set(['yearMin', 'yearMax', ...mart.encoded_dimensions, ...(mart.tag_fields?.length ? ['tags'] : [])])
    : new Set(['yearMin', 'yearMax', 'donor', 'agency', 'recipient', 'scope', 'region', 'mode', 'mode_detail', 'flow', 'purpose', 'tags']);

  let groupBy = Array.isArray(input.groupBy)
    ? input.groupBy.map((field) => String(field)).filter((field) => allowedGroupBy.has(field))
    : [];
  const filters: AnalystPlan['filters'] = {};

  for (const [field, value] of Object.entries(input.filters || {})) {
    if (!allowedFilters.has(field)) continue;
    if (field === 'yearMin' || field === 'yearMax') {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) filters[field] = parsed;
    } else {
      const values = coerceList(value);
      if (values.length) filters[field] = values;
    }
  }

  groupBy = groupBy.filter((field) => {
    const filterValue = field === 'tag' ? filters.tags : filters[field];
    if (!filterValue) return true;
    return coerceList(filterValue).length > 1;
  }).slice(0, 2);

  const limit = Math.min(Math.max(Number(input.limit) || 10, 1), 25);
  const splitYear = input.splitYear === null || input.splitYear === undefined ? NaN : Number(input.splitYear);
  const threshold = Number(input.threshold);
  const sort: AnalystSort = input.sort === 'asc' ? 'asc' : 'desc';
  const comparisonPeriods = sanitizeComparisonPeriods(input.comparisonPeriods);
  const requestedComparisonSort = String(input.comparisonSort || '');
  const comparisonSort: ComparisonSort | null = ['increase', 'decrease', 'absolute'].includes(requestedComparisonSort)
    ? requestedComparisonSort as ComparisonSort
    : null;

  return {
    dataset: datasetId,
    kind,
    metric: safeMetric,
    groupBy,
    filters,
    limit,
    sort,
    splitYear: kind === 'period_comparison' && Number.isFinite(splitYear) ? splitYear : null,
    comparisonPeriods: kind === 'period_comparison' ? comparisonPeriods : null,
    comparisonSort: kind === 'period_comparison' ? comparisonSort : null,
    threshold: kind === 'concentration' && Number.isFinite(threshold) ? Math.min(Math.max(threshold, 1), 100) : (kind === 'concentration' ? 80 : null),
    limitations: Array.isArray(input.limitations) ? input.limitations.map((item) => String(item).slice(0, 240)).filter(Boolean).slice(0, 3) : [],
    rationale: typeof input.rationale === 'string' ? input.rationale.slice(0, 500) : undefined,
  };
}

function rowMatches(row: AnalystRow, filters: AnalystPlan['filters']) {
  if (typeof filters.yearMin === 'number' && typeof row.y === 'number' && row.y < filters.yearMin) return false;
  if (typeof filters.yearMax === 'number' && typeof row.y === 'number' && row.y > filters.yearMax) return false;

  for (const [field, value] of Object.entries(filters)) {
    if (field === 'yearMin' || field === 'yearMax') continue;
    const values = coerceList(value);
    if (!values.length) continue;
    if (field === 'tags') {
      if (!values.every((tag) => row.tags?.includes(tag))) return false;
    } else if (!values.includes(String(row[field] ?? ''))) {
      return false;
    }
  }
  return true;
}

function withoutYearFilters(filters: AnalystPlan['filters']) {
  const output: AnalystPlan['filters'] = {};
  for (const [field, value] of Object.entries(filters || {})) {
    if (field === 'yearMin' || field === 'yearMax') continue;
    output[field] = value;
  }
  return output;
}

function rowMatchesComparisonPeriod(row: AnalystRow, period?: ComparisonPeriod) {
  if (!period || typeof row.y !== 'number') return false;
  if (typeof period.yearMin === 'number' && row.y < period.yearMin) return false;
  if (typeof period.yearMax === 'number' && row.y > period.yearMax) return false;
  return true;
}

function groupValues(row: AnalystRow, groupBy: string[], mart: DecodedMart) {
  if (!groupBy.length) return [{ key: 'Total', label: 'Total', fields: {} }];

  if (groupBy.includes('tag')) {
    const tags = row.tags?.length ? row.tags : ['untagged'];
    return tags.map((tag) => {
      const values = groupBy.map((field) => (field === 'tag' ? tag : row[field] ?? 'Unknown'));
      const labelValues = groupBy.map((field, index) => (field === 'tag' ? mart.tags?.[String(values[index])] || values[index] : values[index]));
      const fields = Object.fromEntries(groupBy.map((field, index) => [field, values[index] as string | number | null]));
      return { key: values.join(' | '), label: labelValues.join(' | '), fields };
    });
  }

  const values = groupBy.map((field) => row[field] ?? 'Unknown');
  const fields = Object.fromEntries(groupBy.map((field, index) => [field, values[index] as string | number | null]));
  return [{ key: values.join(' | '), label: values.join(' | '), fields }];
}

function emptyAggregate(label: string, mart: DecodedMart, fields: AggregateOutput['fields'] = {}): AggregateOutput {
  const values: Record<string, number | null> = {};
  for (const metric of Object.keys(mart.metrics || {})) {
    values[metric] = metricConfig(mart, metric).additive === false ? null : 0;
  }
  return {
    label,
    fields,
    values,
    records: 0,
  };
}

function addRowToAggregate(aggregate: AggregateOutput, row: AnalystRow, mart: DecodedMart) {
  for (const metric of additiveMetrics(mart)) {
    aggregate.values[metric] = Number(aggregate.values[metric] || 0) + Number(row[metric] || 0);
  }
}

function finalizeAggregate(row: AggregateOutput, mart: DecodedMart): AggregateOutput {
  const values = { ...row.values };

  for (const metric of additiveMetrics(mart)) {
    values[metric] = round(Number(values[metric] || 0), metric === 'n' ? 0 : 1);
  }

  for (const metric of derivedMetrics(mart)) {
    const config = metricConfig(mart, metric);
    const numerator = Number(values[config.numerator || ''] || 0);
    const denominator = Number(values[config.denominator || ''] || 0);
    if (!denominator) {
      values[metric] = null;
      continue;
    }
    const raw = numerator / denominator;
    values[metric] = config.unit?.toLowerCase().includes('percent') ? round(raw * 100, 1) : round(raw, 3);
  }

  const output: AggregateOutput = {
    ...row,
    values,
    records: Number(values.n || 0),
  };

  for (const [metric, config] of Object.entries(mart.metric_catalog || {})) {
    const outputField = config.output_field || mart.metrics[metric] || metric;
    (output as Record<string, unknown>)[outputField] = values[metric];
  }

  output.commitment_usd_m_2024 = Number(values.c || 0);
  output.disbursement_usd_m_2024 = Number(values.d || 0);
  output.climate_finance_usd_b = Number(values.v || 0);
  output.disbursement_commitment_ratio = values.dcr ?? null;
  output.commitment_per_record_usd_m_2024 = values.avg_c ?? null;
  output.disbursement_per_record_usd_m_2024 = values.avg_d ?? null;
  output.climate_finance_per_row_usd_b = values.avg_v ?? null;

  return output;
}

function sortValue(row: AggregateOutput, metric: AnalystMetric): number {
  return Number(row.values?.[metric] ?? 0);
}

function rowMetricLine(row: AggregateOutput, metric: AnalystMetric, index: number, catalog?: Record<string, MetricConfig>, options: { includeShare?: boolean; includeCumulative?: boolean } = {}) {
  const value = sortValue(row, metric);
  const share = options.includeShare && row.share ? ` (${row.share}% of total)` : '';
  const cumulative = options.includeCumulative && row.cumulative_share ? `; ${row.cumulative_share}% cumulative` : '';
  return `${index + 1}. ${row.label}: ${formatMetric(value, metric, catalog)}${share}${cumulative}`;
}

function compareAggregates(a: AggregateOutput, b: AggregateOutput, metric: AnalystMetric, sort: AnalystSort = 'desc') {
  const aValue = sortValue(a, metric);
  const bValue = sortValue(b, metric);
  const direction = sort === 'asc' ? 1 : -1;
  const diff = (aValue - bValue) * direction;
  if (diff) return diff;
  return String(a.label).localeCompare(String(b.label));
}

function baseResult(mart: DecodedMart, plan: AnalystPlan, kind: AnalystKind): Omit<AnalystResult, 'rows' | 'row_count_returned'> {
  return {
    dataset: {
      id: mart.dataset_id,
      title: mart.dataset_id.replace(/_/g, ' '),
      unit_note: metricUnit(mart, plan.metric),
    },
    kind,
    plan,
    metric_catalog: mart.metric_catalog,
  };
}

function aggregateRows(mart: DecodedMart, plan: AnalystPlan): AnalystResult {
  const grouped = new Map<string, AggregateOutput>();
  const totals = emptyAggregate('Total', mart);

  for (const row of mart.rows) {
    if (!rowMatches(row, plan.filters)) continue;
    addRowToAggregate(totals, row, mart);

    for (const group of groupValues(row, plan.groupBy, mart)) {
      const current = grouped.get(group.key) || emptyAggregate(group.label, mart, group.fields);
      addRowToAggregate(current, row, mart);
      grouped.set(group.key, current);
    }
  }

  const outputRows = [...grouped.values()]
    .map((row) => finalizeAggregate(row, mart))
    .sort((a, b) => compareAggregates(a, b, plan.metric, plan.sort))
    .slice(0, plan.limit);

  const finalizedTotals = finalizeAggregate(totals, mart);
  const denominator = additiveMetrics(mart).includes(plan.metric) ? sortValue(finalizedTotals, plan.metric) : 0;
  const withShares = outputRows.map((row) => ({
    ...row,
    share: denominator ? round((sortValue(row, plan.metric) / denominator) * 100, 1) : 0,
  }));

  return {
    ...baseResult(mart, plan, 'aggregate'),
    totals: finalizedTotals,
    rows: withShares,
    row_count_returned: withShares.length,
  };
}

function concentrationRows(mart: DecodedMart, plan: AnalystPlan): AnalystResult {
  const aggregate = aggregateRows(mart, plan);
  const totalValue = aggregate.totals ? sortValue(aggregate.totals, plan.metric) : 0;
  let cumulative = 0;
  const threshold = Number(plan.threshold || 80);
  const outputRows: AggregateOutput[] = [];

  for (const row of aggregate.rows as AggregateOutput[]) {
    const value = sortValue(row, plan.metric);
    cumulative += value;
    const enriched = {
      ...row,
      share: totalValue ? round((value / totalValue) * 100, 1) : 0,
      cumulative_share: totalValue ? round((cumulative / totalValue) * 100, 1) : 0,
    };
    outputRows.push(enriched);
    if (enriched.cumulative_share >= threshold) break;
  }

  return {
    ...aggregate,
    kind: 'concentration',
    rows: outputRows,
    row_count_returned: outputRows.length,
    threshold,
    threshold_reached: outputRows.length > 0 && (outputRows[outputRows.length - 1].cumulative_share || 0) >= threshold,
  };
}

function periodComparisonRows(mart: DecodedMart, plan: AnalystPlan): AnalystResult {
  const splitYear = Number(plan.splitYear);
  const hasExplicitPeriods = Boolean(plan.comparisonPeriods?.before_or_at || plan.comparisonPeriods?.after);
  if (!hasExplicitPeriods && !Number.isFinite(splitYear)) return aggregateRows(mart, { ...plan, kind: 'aggregate' });
  const grouped = new Map<string, { label: string; fields: AggregateOutput['fields']; before_or_at: AggregateOutput; after: AggregateOutput }>();
  const baseFilters = hasExplicitPeriods ? withoutYearFilters(plan.filters) : plan.filters;
  const beforeLabel = hasExplicitPeriods
    ? plan.comparisonPeriods?.before_or_at?.label || 'Baseline period'
    : `<= ${splitYear}`;
  const afterLabel = hasExplicitPeriods
    ? plan.comparisonPeriods?.after?.label || 'Comparison period'
    : `> ${splitYear}`;

  for (const row of mart.rows) {
    if (!rowMatches(row, baseFilters)) continue;
    let period: 'before_or_at' | 'after' | null = null;
    if (hasExplicitPeriods) {
      if (rowMatchesComparisonPeriod(row, plan.comparisonPeriods?.before_or_at)) period = 'before_or_at';
      else if (rowMatchesComparisonPeriod(row, plan.comparisonPeriods?.after)) period = 'after';
    } else {
      period = typeof row.y === 'number' && row.y <= splitYear ? 'before_or_at' : 'after';
    }
    if (!period) continue;

    for (const group of groupValues(row, plan.groupBy.filter((field) => field !== 'y'), mart)) {
      const current = grouped.get(group.key) || {
        label: group.label,
        fields: group.fields,
        before_or_at: emptyAggregate(beforeLabel, mart),
        after: emptyAggregate(afterLabel, mart),
      };
      addRowToAggregate(current[period], row, mart);
      grouped.set(group.key, current);
    }
  }

  const outputRows = [...grouped.values()]
    .map((row): PeriodComparisonOutput => {
      const before = finalizeAggregate(row.before_or_at, mart);
      const after = finalizeAggregate(row.after, mart);
      const beforeValue = sortValue(before, plan.metric);
      const afterValue = sortValue(after, plan.metric);
      const change = round(afterValue - beforeValue, 1);
      const pct_change = beforeValue ? round((change / beforeValue) * 100, 1) : null;
      return {
        label: row.label,
        fields: row.fields,
        before_or_at: before,
        after,
        change,
        pct_change,
      };
    })
    .sort((a, b) => {
      if (plan.comparisonSort === 'increase') return b.change - a.change;
      if (plan.comparisonSort === 'decrease') return a.change - b.change;
      return Math.abs(b.change) - Math.abs(a.change);
    })
    .slice(0, plan.limit);

  return {
    ...baseResult(mart, plan, 'period_comparison'),
    split_year: splitYear,
    periods: {
      before_or_at: beforeLabel,
      after: afterLabel,
    },
    rows: outputRows,
    row_count_returned: outputRows.length,
  };
}

export function runAnalystQuery(mart: DecodedMart, unsafePlan: unknown): AnalystResult {
  const plan = validateAnalystPlan(unsafePlan, mart);
  if (plan.kind === 'concentration') return concentrationRows(mart, plan);
  if (plan.kind === 'period_comparison') return periodComparisonRows(mart, plan);
  return aggregateRows(mart, plan);
}

export function describePlan(plan: AnalystPlan) {
  const groupLabel = plan.groupBy.length ? plan.groupBy.join(' and ') : 'total';
  const filters: string[] = [];
  const comparisonPeriodLabels: string[] = [];

  for (const [field, value] of Object.entries(plan.filters)) {
    if (field === 'yearMin') filters.push(`year >= ${value}`);
    else if (field === 'yearMax') filters.push(`year <= ${value}`);
    else if (field === 'tags') filters.push(`tags: ${coerceList(value).join(', ')}`);
    else filters.push(`${field}: ${coerceList(value).join(', ')}`);
  }

  const threshold = plan.kind === 'concentration' ? `; threshold: ${plan.threshold || 80}%` : '';
  const sort = plan.sort === 'asc' ? '; lowest first' : '';
  if (plan.comparisonPeriods?.before_or_at) {
    comparisonPeriodLabels.push(`baseline: ${plan.comparisonPeriods.before_or_at.label || `${plan.comparisonPeriods.before_or_at.yearMin || ''}-${plan.comparisonPeriods.before_or_at.yearMax || ''}`}`);
  }
  if (plan.comparisonPeriods?.after) {
    comparisonPeriodLabels.push(`comparison: ${plan.comparisonPeriods.after.label || `${plan.comparisonPeriods.after.yearMin || ''}-${plan.comparisonPeriods.after.yearMax || ''}`}`);
  }
  const periods = comparisonPeriodLabels.length ? `; periods: ${comparisonPeriodLabels.join('; ')}` : '';
  return `${plan.dataset || DEFAULT_DATASET} ${plan.kind.replace('_', ' ')} by ${groupLabel}${filters.length ? `; filters: ${filters.join('; ')}` : ''}${periods}${threshold}${sort}`;
}

export function deterministicAnswer(result: AnalystResult) {
  const metric = result.plan.metric;
  const label = metricLabel(result, metric);
  const limitations = result.plan.limitations?.length ? `\n\nLimitations: ${result.plan.limitations.join(' ')}` : '';

  if (!result.rows.length) {
    return `I ran the query (${describePlan(result.plan)}), but no matching rows were found.${limitations}`;
  }

  if (result.kind === 'period_comparison') {
    const beforeLabel = result.periods?.before_or_at || `<= ${result.split_year}`;
    const afterLabel = result.periods?.after || `> ${result.split_year}`;
    const lines = (result.rows as PeriodComparisonOutput[]).slice(0, 5).map((row, index) => {
      const beforeValue = sortValue(row.before_or_at, metric);
      const afterValue = sortValue(row.after, metric);
      const pct = row.pct_change === null ? 'n/a' : `${row.pct_change}%`;
      return `${index + 1}. ${row.label}: ${formatMetric(beforeValue, metric, result.metric_catalog)} in ${beforeLabel}; ${formatMetric(afterValue, metric, result.metric_catalog)} in ${afterLabel}; change ${formatMetric(row.change, metric, result.metric_catalog)} (${pct}).`;
    });
    return `I computed a before/after comparison for ${label.toLowerCase()} (${describePlan(result.plan)}).\n\n${lines.join('\n')}${limitations}`;
  }

  if (result.kind === 'concentration') {
    const totals = result.totals ? sortValue(result.totals, metric) : 0;
    const finalRow = result.rows[result.rows.length - 1] as AggregateOutput;
    const lines = (result.rows as AggregateOutput[]).map((row, index) => rowMetricLine(row, metric, index, result.metric_catalog, {
      includeShare: true,
      includeCumulative: true,
    }));
    return `I computed the concentration of ${label.toLowerCase()} (${describePlan(result.plan)}).\n\nTotal denominator: ${formatMetric(totals, metric, result.metric_catalog)}. The returned set reaches ${finalRow?.cumulative_share ?? 0}% of the total.\n\n${lines.join('\n')}${limitations}`;
  }

  const lines = (result.rows as AggregateOutput[]).slice(0, 6).map((row, index) => rowMetricLine(row, metric, index, result.metric_catalog, {
    includeShare: true,
  }));

  const rankLabel = result.plan.sort === 'asc' ? 'Lowest' : 'Top';
  return `${rankLabel} results by ${label.toLowerCase()} (${describePlan(result.plan)}):\n\n${lines.join('\n')}${limitations}`;
}
