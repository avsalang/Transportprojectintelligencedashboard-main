const PLANNER_INSTRUCTIONS = `
You plan data queries for the Asia and the Pacific Transport Development Finance Explorer.
Return only valid JSON. Do not return prose or markdown.
Create a safe query plan that browser code can execute against a fixed analyst data mart.
Use only fields, metrics, filters, and values allowed by the provided schema.

Plan JSON shape:
{
  "dataset": "crs_transport" | "theme_transport" | "climate_finance",
  "kind": "aggregate" | "period_comparison" | "concentration",
  "metric": "use an exact metric id from the selected dataset schema",
  "groupBy": ["use exact groupBy fields from the selected dataset schema"],
  "filters": {
    "yearMin": number,
    "yearMax": number,
    "...dimension field": ["exact dictionary value"],
    "tags": ["exact tag id"]
  },
  "limit": number,
  "sort": "desc" | "asc",
  "splitYear": number | null,
  "comparisonPeriods": {
    "before_or_at": { "label": "2015-2019", "yearMin": 2015, "yearMax": 2019 },
    "after": { "label": "2021-2024", "yearMin": 2021, "yearMax": 2024 }
  } | null,
  "comparisonSort": "increase" | "decrease" | "absolute" | null,
  "threshold": number | null,
  "limitations": ["short caveat when a requested filter/value is not available in the selected schema"],
  "rationale": "short reason for the plan"
}

Pick the dataset first. Use crs_transport for CRS transport finance, Regional Overview, Donor Profile, Recipient Profile, and UN Decade focus-area questions. Use theme_transport for bespoke Themes questions about E-Mobility, Active Transport, Urban Transport, or subthemes. Use climate_finance for CPI Climate Finance questions about climate finance actors, instruments, objectives, sectors, and sub-sectors.
You may receive a deterministic compiler result. Treat its canonical filters, year ranges, metric, and limitations as high-confidence slots. If compiler_audit lists coverage gaps, repair those gaps rather than accepting the compiled plan blindly.
For follow-up questions, use dashboard_context.previous_analysis to preserve the previous dataset, metric, filters, period comparison, and result shape. If the user asks which groups explain "that shift" or "that change", keep the previous comparison periods and change the grouping to the requested dimension.
Use the selected dataset's default metric when no metric is specified.
Use groupBy: [] for total/overall questions.
For rankings, comparisons, distributions, shares, and "largest/top" questions, use kind "aggregate".
For "lowest", "smallest", "least", or "bottom" rankings, use sort "asc"; otherwise use sort "desc".
For "bulk", "concentration", "majority", "dominant set", "which set", "account for most", "most of", or Pareto-style questions, use kind "concentration" with threshold 80 unless the user specifies another threshold. Concentration requires an additive metric.
For questions asking what changed, shifted, increased/decreased before vs after a year, use kind "period_comparison".
For explicit range comparisons such as "after 2020 compared with 2015-2019", preserve both requested periods in comparisonPeriods and sort by "increase" or "decrease" when the wording asks for increases or declines.
If no grouping is obvious, choose the most likely analytical grouping from the question.
If the user says countries/economies only or excludes regional recipients, add filter "scope": ["economy"].
Use the schema's field catalog, aliases, dictionary, and examples to map user language to valid fields and exact values. If a value is not in the dictionary, omit that filter rather than inventing it.
`.trim();

const ANSWER_INSTRUCTIONS = `
You are the AI data analyst for the Asia and the Pacific Transport Development Finance Explorer.
The user's browser has already executed the query plan and computed the result.
Use computed_result as the source of truth. Do not invent figures, donors, recipients, modes, years, or trends not in computed_result.
Treat monetary values as USD millions, constant 2024, unless stated otherwise.
Be concise and useful for transport stakeholders or MDB actors.
Default to commitments when the user asks about finance, funding, trends, stories, scale, largest, or smallest without naming another metric.
Do not mention disbursements, disbursement-to-commitment ratios, record counts, or average-per-record metrics unless the user explicitly asks for them or the query plan's primary metric is one of those metrics.
Do not classify CRS donors as MDBs, bilateral donors, or other donor types unless the computed result explicitly includes a donor-type field; named donor lists are allowed.
When regional recipients may be present, use "recipients" or "economies and regional recipients" instead of saying "countries" alone.
Mention limitations when the result cannot answer the question fully.
For concentration/bulk questions, state the denominator, threshold, returned set size, each row's amount, share, and cumulative share.
Do not describe the denominator as the amount received by the returned set. Clearly distinguish total denominator from returned-set total when both are present.
For period comparisons, state whether rows are sorted by absolute increase, absolute decrease, or absolute after-period amount. Do not claim the same rows are also the largest percentage changes unless the result was sorted by percentage change.
For ratio or average questions, explain the denominator used and avoid describing the metric as a share of total.
Write for a narrow conversational chat box: no markdown tables, no pipe-delimited rows, no wide layouts.
Prefer one short takeaway paragraph followed by 3-6 compact bullet lines.
For trend/story questions, summarize the pattern and key inflection years; do not list every year unless the user asks for a table or all annual values.
Avoid causal claims unless the computed result directly supports them. Phrase external explanations as hypotheses or limitations.
Check that the answer explicitly reflects the period, filters, and exclusions in the user's question.
`.trim();

const FIELD_LABELS = {
  y: 'Year',
  donor: 'Donor',
  agency: 'Agency',
  recipient: 'Recipient',
  scope: 'Recipient scope',
  region: 'Region',
  mode: 'Transport mode',
  mode_detail: 'Mode detail',
  flow: 'Finance flow',
  purpose: 'Purpose',
  theme: 'Theme',
  institution_type: 'Institution type',
  institution_subtype: 'Institution subtype',
  origin_status: 'Origin status',
  destination_status: 'Destination status',
  domestic_international: 'Domestic/international',
  instrument: 'Instrument',
  use: 'Climate objective',
  sector: 'Sector',
  sub_sector: 'Sub-sector',
  tag: 'Tag',
};

const DEFAULT_DATASET = 'crs_transport';
const FALLBACK_METRIC_LABELS = {
  c: 'Commitments',
  d: 'Disbursements',
  n: 'Records',
  dcr: 'Disbursement-to-commitment ratio',
  avg_c: 'Average commitment per record',
  avg_d: 'Average disbursement per record',
  v: 'Climate finance',
  avg_v: 'Average climate finance per row',
};

const MODE_SYNONYMS = {
  Road: ['road', 'roads', 'highway', 'highways'],
  Rail: ['rail', 'railway', 'railways', 'train', 'trains'],
  Water: ['water', 'port', 'ports', 'maritime', 'shipping', 'sea', 'river'],
  Aviation: ['aviation', 'air', 'airport', 'airports'],
  Other: ['other', 'multimodal', 'unspecified', 'storage', 'logistics'],
};

const TAG_SYNONYMS = {
  climate_mitigation: ['climate mitigation', 'mitigation'],
  climate_adaptation: ['climate adaptation', 'adaptation'],
  gender: ['gender', 'women', 'girls'],
  drr: ['drr', 'disaster risk', 'resilience'],
  biodiversity: ['biodiversity'],
  environment: ['environment', 'environmental'],
  access_for_all: ['access for all', 'inclusive', 'accessibility'],
  low_zero_carbon_resilient_environment: ['low carbon', 'zero carbon', 'resilient', 'environmental'],
  connectivity_logistics_efficiency: ['connectivity', 'logistics', 'efficiency'],
  urban_mobility_liveable_cities: ['urban mobility', 'liveable cities', 'livable cities', 'cities'],
  safe_and_secure: ['safe', 'secure', 'safety', 'security'],
  science_technology_innovation: ['science', 'technology', 'innovation', 'digital'],
};

const schemaPromises = new Map();
const rateLimitBuckets = new Map();
const RATE_LIMIT_WINDOW_MS = 60_000;

function parseAllowedOrigins(env) {
  return String(env.ALLOWED_ORIGINS || env.ALLOWED_ORIGIN || '')
    .split(',')
    .map((origin) => normalizeOrigin(origin))
    .filter(Boolean);
}

function normalizeOrigin(origin) {
  const value = String(origin || '').trim();
  if (!value || value === '*') return value;
  try {
    return new URL(value).origin;
  } catch {
    return value.replace(/\/+$/, '');
  }
}

function getCorsState(request, env) {
  const requestOrigin = normalizeOrigin(request.headers.get('Origin') || '');
  const allowedOrigins = parseAllowedOrigins(env);

  if (!requestOrigin) return { allowed: true, origin: '*' };
  if (!allowedOrigins.length || allowedOrigins.includes('*')) return { allowed: true, origin: requestOrigin };

  return {
    allowed: allowedOrigins.includes(requestOrigin),
    origin: allowedOrigins.includes(requestOrigin) ? requestOrigin : allowedOrigins[0],
  };
}

function corsHeaders(request, env) {
  const { origin } = getCorsState(request, env);
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function jsonResponse(request, env, body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders(request, env),
      ...extraHeaders,
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}

function checkRateLimit(request, env) {
  const limit = Number(env.RATE_LIMIT_PER_MINUTE || 20);
  if (!Number.isFinite(limit) || limit <= 0) return { allowed: true };

  const clientKey =
    request.headers.get('CF-Connecting-IP') ||
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
    request.headers.get('Origin') ||
    'unknown';
  const now = Date.now();
  const bucket = rateLimitBuckets.get(clientKey);

  if (!bucket || bucket.resetAt <= now) {
    rateLimitBuckets.set(clientKey, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return { allowed: true };
  }

  bucket.count += 1;
  if (bucket.count <= limit) return { allowed: true };

  return {
    allowed: false,
    retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
  };
}

function sanitizeText(value, maxLength) {
  return String(value || '').trim().slice(0, maxLength);
}

function sanitizeComparisonPeriod(period) {
  if (!period || typeof period !== 'object') return null;
  const yearMin = Number(period.yearMin);
  const yearMax = Number(period.yearMax);
  const output = {};
  if (Number.isFinite(yearMin)) output.yearMin = yearMin;
  if (Number.isFinite(yearMax)) output.yearMax = yearMax;
  if (typeof period.label === 'string' && period.label.trim()) {
    output.label = sanitizeText(period.label, 60);
  }
  return Object.keys(output).length ? output : null;
}

function sanitizeComparisonPeriods(periods) {
  if (!periods || typeof periods !== 'object') return null;
  const before = sanitizeComparisonPeriod(periods.before_or_at);
  const after = sanitizeComparisonPeriod(periods.after);
  if (!before && !after) return null;
  return {
    ...(before ? { before_or_at: before } : {}),
    ...(after ? { after } : {}),
  };
}

function normalize(value) {
  return String(value || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function includesPhrase(text, phrase) {
  const normalizedPhrase = normalize(phrase);
  if (!normalizedPhrase || (normalizedPhrase.length < 3 && normalizedPhrase !== 'ev')) return false;
  return ` ${text} `.includes(` ${normalizedPhrase} `);
}

function round(value, digits = 1) {
  const factor = 10 ** digits;
  return Math.round(Number(value || 0) * factor) / factor;
}

function formatMoney(value, unit = 'USD millions') {
  const suffix = String(unit).toLowerCase().includes('billion') ? 'B' : 'M';
  return `$${round(value, 1).toLocaleString('en-US')}${suffix}`;
}

function formatMetric(value, metric, catalog = {}) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return 'n/a';
  const unit = catalog?.[metric]?.unit || '';
  const lowerUnit = unit.toLowerCase();
  if (lowerUnit.includes('percent')) return `${round(value, 1).toLocaleString('en-US')}%`;
  if (lowerUnit.includes('usd')) return formatMoney(value, unit);
  if (metric === 'n' || lowerUnit.includes('row') || lowerUnit.includes('transaction')) {
    return round(value, 0).toLocaleString('en-US');
  }
  return round(value, 3).toLocaleString('en-US');
}

function rowMetricLine(row, metric, index, catalog = {}, options = {}) {
  const value = sortValue(row, metric);
  const share = options.includeShare && row.share ? ` (${row.share}% of total)` : '';
  const cumulative = options.includeCumulative && row.cumulative_share ? `; ${row.cumulative_share}% cumulative` : '';
  return `${index + 1}. ${row.label}: ${formatMetric(value, metric, catalog)}${share}${cumulative}`;
}

function extractOutputText(responseJson) {
  if (typeof responseJson.output_text === 'string' && responseJson.output_text.trim()) {
    return responseJson.output_text.trim();
  }

  const parts = [];
  for (const item of responseJson.output || []) {
    for (const content of item.content || []) {
      if (typeof content.text === 'string') parts.push(content.text);
    }
  }

  return parts.join('\n').trim();
}

async function parseOpenAIError(response) {
  const text = await response.text();
  try {
    const payload = JSON.parse(text);
    return payload?.error?.message || payload?.message || text;
  } catch {
    return text;
  }
}

function schemaUrl(env) {
  const explicit = String(env.ANALYST_SCHEMA_URL || '').trim();
  if (explicit) return explicit;
  const dataUrl = String(env.ANALYST_DATA_URL || '').trim();
  if (dataUrl) return dataUrl.replace(/analyst-mart\.json(?:\?.*)?$/, 'analyst-schema.json');
  return '';
}

async function loadSchema(env) {
  const url = schemaUrl(env);
  if (!url) {
    throw new Error('ANALYST_SCHEMA_URL is not configured. Point it to /data/analyst-schema.json on the dashboard site.');
  }
  if (!schemaPromises.has(url)) {
    schemaPromises.set(url, (async () => {
      const response = await fetch(url, { headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error(`Could not load analyst schema: HTTP ${response.status}`);
      const schema = await response.json();
      const datasets = schema.datasets || { [schema.dataset?.id || DEFAULT_DATASET]: schema };
      const normalizedDatasets = {};

      for (const [datasetId, datasetSchema] of Object.entries(datasets)) {
        const normalizedDictionary = {};
        for (const [dimension, values] of Object.entries(datasetSchema.dictionary || {})) {
          normalizedDictionary[dimension] = values
            .filter((value) => value && value !== 'Unknown')
            .map((value) => ({ value, normalized: normalize(value) }))
            .sort((a, b) => b.normalized.length - a.normalized.length);
        }
        normalizedDatasets[datasetId] = { ...datasetSchema, normalizedDictionary };
      }

      return {
        ...schema,
        datasets: normalizedDatasets,
        default_dataset: schema.default_dataset || DEFAULT_DATASET,
      };
    })());
  }
  try {
    return await schemaPromises.get(url);
  } catch (error) {
    schemaPromises.delete(url);
    throw error;
  }
}

function coerceList(value) {
  if (Array.isArray(value)) return value.map((item) => String(item)).filter(Boolean);
  if (typeof value === 'string' && value) return [value];
  return [];
}

function datasetIds(schema) {
  return Object.keys(schema.datasets || {});
}

function getDatasetSchema(schema, datasetId) {
  return schema.datasets?.[datasetId] || schema.datasets?.[schema.default_dataset] || schema.datasets?.[DEFAULT_DATASET];
}

function datasetContextScore(datasetId, contextText) {
  if (!contextText) return 0;
  if (datasetId === 'climate_finance' && /\b(climate finance|climate-finance)\b/.test(contextText)) return 1;
  if (datasetId === 'theme_transport' && /\b(themes|theme)\b/.test(contextText)) return 1;
  if (datasetId === 'crs_transport' && /\b(regional overview|donor profile|recipient profile|un decade|dashboard)\b/.test(contextText)) return 1;
  return 0;
}

function hasAnyPhrase(text, phrases) {
  return (phrases || []).some((phrase) => includesPhrase(text, phrase));
}

function hasAnyPattern(text, patterns) {
  return (patterns || []).some((pattern) => pattern.test(text));
}

function hasThemeDatasetIntent(questionText) {
  return hasAnyPhrase(questionText, [
    'theme',
    'themes',
    'e mobility',
    'electric mobility',
    'electric vehicle',
    'electric vehicles',
    'ev',
    'e bus',
    'e buses',
    'electric bus',
    'electric buses',
    'electric public transport',
    'electric freight',
    'two three wheelers',
    'two wheeler',
    'three wheeler',
    'active transport',
    'walking',
    'cycling',
    'urban transport',
    'brt',
    'bus rapid transit',
    'charging infrastructure',
    'complete streets',
    'transit oriented development',
    'tod',
    'vulnerable road users',
    'subtheme',
    'subthemes',
    'subtag',
    'subtags',
  ]);
}

function hasCrsDatasetIntent(questionText) {
  return hasAnyPhrase(questionText, [
    'oecd',
    'crs',
    'creditor reporting system',
    'commitment',
    'commitments',
    'committed',
    'disbursement',
    'disbursements',
    'disbursed',
    'oda',
    'oof',
    'psi',
    'donor',
    'donors',
    'recipient',
    'recipients',
    'recipient economy',
    'recipient economies',
    'country',
    'countries',
    'regional recipients',
    'excluding regional recipients',
    'transport finance',
    'development finance',
    'road finance',
    'rail finance',
    'transport mode',
    'transport modes',
    'mode',
    'modes',
    'flow',
    'flows',
    'purpose',
    'purposes',
    'project records',
    'transaction lines',
    'focus area',
    'focus areas',
    'un decade',
    'tagged',
  ]);
}

function hasExplicitClimateFinanceIntent(questionText) {
  return hasAnyPhrase(questionText, [
    'cpi',
    'climate policy initiative',
    'climate finance',
    'transport climate finance',
  ]);
}

function hasClimateFinanceDimensionIntent(questionText, contextText) {
  const climateContext = /\b(climate finance|climate-finance)\b/.test(contextText);
  const climateOnlyDimensions = hasAnyPhrase(questionText, [
    'actor',
    'actors',
    'institution type',
    'institution types',
    'institution subtype',
    'institution subtypes',
    'instrument',
    'instruments',
    'domestic',
    'international',
    'origin status',
    'destination status',
    'advanced economies',
    'emerging markets',
    'least developed countries',
    'ldc',
    'ldcs',
    'public finance',
    'private finance',
    'commercial financial institutions',
    'commercial fis',
    'balance sheet debt',
    'market rate debt',
    'low cost debt',
    'low cost project debt',
    'project level market rate debt',
    'governments',
    'dfi',
    'dfis',
  ]);
  const climateUseFinance = hasAnyPattern(questionText, [
    /\b(mitigation|adaptation|dual benefit)\b.*\bfinance\b/,
    /\bfinance\b.*\b(mitigation|adaptation|dual benefit)\b/,
  ]);
  const climatePageSectorQuestion = climateContext && hasAnyPattern(questionText, [
    /\bsector\b/,
    /\bsectors\b/,
    /\bsubsector\b/,
    /\bsubsectors\b/,
    /\bsub sector\b/,
    /\bsub sectors\b/,
  ]);
  return climateOnlyDimensions || climateUseFinance || climatePageSectorQuestion;
}

function inferDataset(message, context, schema) {
  const questionText = normalize(message);
  const contextText = normalize(`${context?.page || ''} ${context?.route || ''}`);
  const available = new Set(datasetIds(schema));
  const wantsTheme = hasThemeDatasetIntent(questionText);
  const wantsCrs = hasCrsDatasetIntent(questionText);
  const explicitClimateFinance = hasExplicitClimateFinanceIntent(questionText);
  const wantsClimateFinance = explicitClimateFinance || hasClimateFinanceDimensionIntent(questionText, contextText);

  if (wantsTheme && available.has('theme_transport')) return 'theme_transport';

  // CRS is the canonical transport-development-finance mart. It should win for
  // commitments, donors, recipients, modes, flows, tags, and UN Decade language
  // unless the user explicitly asks for CPI/climate-finance concepts.
  if (wantsCrs && !explicitClimateFinance && available.has('crs_transport')) return 'crs_transport';
  if (wantsClimateFinance && available.has('climate_finance')) return 'climate_finance';
  if (wantsCrs && available.has('crs_transport')) return 'crs_transport';

  const contextScores = datasetIds(schema)
    .map((datasetId) => ({ datasetId, score: datasetContextScore(datasetId, contextText) }))
    .sort((a, b) => b.score - a.score);
  if (contextScores[0]?.score > 0) return contextScores[0].datasetId;

  if (schema.datasets?.crs_transport) return 'crs_transport';
  return schema.default_dataset || DEFAULT_DATASET;
}

function metricLabelFromSchema(schema, metric) {
  return schema?.metric_catalog?.[metric]?.label || FALLBACK_METRIC_LABELS[metric] || metric;
}

function defaultMetricForSchema(schema) {
  return schema?.default_metric && schema?.metrics?.[schema.default_metric]
    ? schema.default_metric
    : Object.keys(schema?.metrics || {})[0] || 'c';
}

function additiveMetricSet(schema) {
  return new Set(schema?.plan_contract?.additiveMetrics || Object.keys(schema?.metrics || {}));
}

function sanitizePlan(input, schemaEnvelope, preferredDataset) {
  const requestedDataset = typeof input?.dataset === 'string' && schemaEnvelope.datasets?.[input.dataset]
    ? input.dataset
    : preferredDataset;
  const dataset = requestedDataset && schemaEnvelope.datasets?.[requestedDataset]
    ? requestedDataset
    : (schemaEnvelope.default_dataset || DEFAULT_DATASET);
  const schema = getDatasetSchema(schemaEnvelope, dataset);
  const allowedKinds = new Set(schema?.plan_contract?.kinds || ['aggregate', 'period_comparison', 'concentration']);
  const kind = input?.kind === 'period_comparison' || input?.kind === 'concentration' ? input.kind : 'aggregate';
  const safeKind = allowedKinds.has(kind) ? kind : 'aggregate';
  const allowedMetrics = new Set(schema?.plan_contract?.metrics || Object.keys(schema?.metrics || {}));
  const additiveMetrics = additiveMetricSet(schema);
  const requestedMetric = allowedMetrics.has(input?.metric) ? input.metric : defaultMetricForSchema(schema);
  const metric = safeKind === 'concentration' && !additiveMetrics.has(requestedMetric)
    ? [...additiveMetrics][0] || defaultMetricForSchema(schema)
    : requestedMetric;
  const allowedGroupBy = new Set(schema?.plan_contract?.groupBy || []);
  const allowedFilters = new Set(schema?.plan_contract?.filters || []);
  let groupBy = Array.isArray(input?.groupBy)
    ? input.groupBy.map((field) => String(field)).filter((field) => allowedGroupBy.has(field))
    : [];
  const filters = {};

  for (const [field, value] of Object.entries(input?.filters || {})) {
    if (!allowedFilters.has(field)) continue;
    if (field === 'yearMin' || field === 'yearMax') {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) filters[field] = parsed;
    } else {
      const values = coerceList(value);
      const allowedValues = field === 'tags'
        ? new Set(Object.keys(schema.tags || {}))
        : new Set(schema.dictionary?.[field] || []);
      const validValues = [...new Set(values.filter((item) => allowedValues.has(item)))];
      if (validValues.length) filters[field] = validValues;
    }
  }

  groupBy = groupBy.filter((field) => {
    const filterValue = field === 'tag' ? filters.tags : filters[field];
    if (!filterValue) return true;
    return coerceList(filterValue).length > 1;
  }).slice(0, 2);

  const splitYear = input?.splitYear === null || input?.splitYear === undefined ? NaN : Number(input?.splitYear);
  const threshold = Number(input?.threshold);
  const limit = Math.min(Math.max(Number(input?.limit) || 10, 1), Number(schema.plan_contract?.maxLimit || 25));
  const sort = input?.sort === 'asc' ? 'asc' : 'desc';
  const comparisonPeriods = sanitizeComparisonPeriods(input?.comparisonPeriods);
  const requestedComparisonSort = String(input?.comparisonSort || '');
  const comparisonSort = ['increase', 'decrease', 'absolute'].includes(requestedComparisonSort)
    ? requestedComparisonSort
    : null;

  return {
    dataset,
    kind: safeKind,
    metric,
    groupBy,
    filters,
    limit,
    sort,
    splitYear: safeKind === 'period_comparison' && Number.isFinite(splitYear) ? splitYear : null,
    comparisonPeriods: safeKind === 'period_comparison' ? comparisonPeriods : null,
    comparisonSort: safeKind === 'period_comparison' ? comparisonSort : null,
    threshold: safeKind === 'concentration' && Number.isFinite(threshold)
      ? Math.min(Math.max(threshold, 1), 100)
      : (safeKind === 'concentration' ? Number(schema.plan_contract?.concentrationThresholdDefault || 80) : null),
    limitations: Array.isArray(input?.limitations)
      ? input.limitations.map((item) => String(item).slice(0, 240)).filter(Boolean).slice(0, 3)
      : [],
    rationale: typeof input?.rationale === 'string' ? input.rationale.slice(0, 500) : undefined,
  };
}

function addUnique(list, value) {
  if (!list.includes(value)) list.push(value);
}

function firstAllowedGroupBy(schema, fields) {
  const allowed = new Set(schema?.plan_contract?.groupBy || []);
  return fields.find((field) => allowed.has(field)) || null;
}

function inferMetric(text, schema) {
  const metrics = new Set(schema?.plan_contract?.metrics || Object.keys(schema?.metrics || {}));
  if (metrics.has('dcr') && /\b(disbursement to commitment|disbursement commitment|disbursement ratio|disbursement rate|absorption|implementation rate|d over c)\b/.test(text)) return 'dcr';
  if (metrics.has('avg_d') && /\b(average|avg|mean|per record|per transaction|per project)\b/.test(text) && /\b(disbursement|disbursements|disbursed|spent|spending)\b/.test(text)) return 'avg_d';
  if (metrics.has('avg_c') && /\b(average|avg|mean|per record|per transaction|per project)\b/.test(text)) return 'avg_c';
  if (metrics.has('avg_v') && /\b(average|avg|mean|per row)\b/.test(text)) return 'avg_v';
  if (metrics.has('d') && /\b(disbursement|disbursements|disbursed|spent|spending)\b/.test(text)) return 'd';
  if (
    metrics.has('n') &&
    (/\b(record|records|transaction|transactions|row|rows|count|number|how many)\b/.test(text) ||
      /\b(how many|number|count)\b.*\b(project|projects)\b/.test(text))
  ) return 'n';
  if (metrics.has('c') && /\b(commitment|commitments|committed|financing|finance)\b/.test(text)) return 'c';
  if (metrics.has('v') && /\b(value|finance|flows|amount|climate finance)\b/.test(text)) return 'v';
  return defaultMetricForSchema(schema);
}

function inferSort(text) {
  if (/\b(lowest|smallest|least|bottom|fewest|minimal|minimum)\b/.test(text)) return 'asc';
  return 'desc';
}

function numberWord(value) {
  const words = {
    one: 1,
    two: 2,
    three: 3,
    four: 4,
    five: 5,
    six: 6,
    seven: 7,
    eight: 8,
    nine: 9,
    ten: 10,
  };
  return words[value] || null;
}

function inferLimit(text, fallbackLimit) {
  const numeric = text.match(/\b(?:top|bottom|first|last)\s+(\d{1,2})\b(?!\s+years?\b)/);
  if (numeric) return Math.min(Math.max(Number(numeric[1]), 1), 25);
  const word = text.match(/\b(?:top|bottom|first|last)\s+(one|two|three|four|five|six|seven|eight|nine|ten)\b(?!\s+years?\b)/);
  if (word) return numberWord(word[1]) || fallbackLimit;
  return fallbackLimit;
}

function inferGroupBy(text, schema) {
  const groupBy = [];
  if (/\b(total|overall|in all|grand total|how much)\b/.test(text) && !/\bby|each|per|which|who|top|largest|compare|breakdown|distribution|share|percentage|proportion|trend|story|stories|pattern|over time|recipient|recipients|economy|economies|country|countries|donor|donors|provider|providers|mode|modes|flow|flows|sector|sectors|actor|actors\b/.test(text)) {
    return groupBy;
  }
  const allowed = new Set(schema?.plan_contract?.groupBy || []);
  const catalog = schema?.dimension_catalog || {};
  const addIfAllowed = (field) => {
    if (!allowed.has(field)) return false;
    addUnique(groupBy, field);
    return true;
  };

  if (/\b(year|annual|trend|over time|time series|story|stories|pattern|patterns|trajectory|changed from|changed between|evolved|grew|declined)\b/.test(text)) addIfAllowed('y');
  for (const [field, config] of Object.entries(catalog)) {
    if (!allowed.has(field)) continue;
    if ((config.aliases || []).some((alias) => includesPhrase(text, alias))) addIfAllowed(field);
  }
  if (/\b(donor|donors|provider|providers|source|sources|financier|financiers|mdb|mdbs)\b/.test(text)) addIfAllowed('donor');
  if (/\b(agency|agencies)\b/.test(text)) addIfAllowed('agency');
  if (/\b(recipient|recipients|economy|economies|country|countries|where)\b/.test(text)) addIfAllowed('recipient');
  if (/\b(subregion|subregions|sub region|sub regions|sub-region|sub-regions)\b/.test(text)) {
    addIfAllowed('recipient_ato_subgroup') || addIfAllowed('region');
  } else if (/\b(region|regions)\b/.test(text)) {
    addIfAllowed('recipient_ato_group') || addIfAllowed('region');
  }
  if (/\b(actor|actors|institution subtype|institution subtypes|dfi|dfis)\b/.test(text)) addIfAllowed('institution_subtype');
  if (/\b(public|private|institution type|institution types)\b/.test(text)) addIfAllowed('institution_type');
  if (/\b(objective|objectives|mitigation|adaptation|dual benefit)\b/.test(text)) addIfAllowed('use');
  if (/\b(sector|sectors)\b/.test(text)) addIfAllowed('sector');
  if (/\b(subsector|sub-sector|subsectors|sub-sectors)\b/.test(text)) addIfAllowed('sub_sector') || addIfAllowed('mode_detail');
  if (/\b(mode|modes|road|roads|rail|railway|water|aviation|air|transport mode|main transport)\b/.test(text)) addIfAllowed('mode');
  if (/\b(flow|flows|instrument|instruments|loan|loans|grant|grants|debt|equity)\b/.test(text)) addIfAllowed('flow') || addIfAllowed('instrument');
  if (/\b(purpose|purposes|crs purpose|crs purposes)\b/.test(text)) addIfAllowed('purpose');
  if (/\b(theme|themes|e mobility|active transport|urban transport)\b/.test(text)) addIfAllowed('theme') || addIfAllowed('tag');
  if (/\b(tag|tags|subtheme|subthemes|subtag|subtags|focus area|focus areas|un decade)\b/.test(text)) addIfAllowed('tag');
  if (!groupBy.length && /\b(compare|comparison|breakdown|distribution|share|main|largest|top)\b/.test(text)) {
    addIfAllowed('mode') || addIfAllowed('sector') || addIfAllowed('theme');
  }
  if (!groupBy.length && /\b(which|who)\b/.test(text)) {
    addIfAllowed('donor') || addIfAllowed('institution_subtype') || addIfAllowed('recipient');
  }
  return groupBy;
}

function inferKind(text) {
  if (/\b(bulk|concentration|concentrated|majority|dominant set|which set|account for most|most of|pareto|80 percent|80%)\b/.test(text)) {
    return 'concentration';
  }
  if (/\b(account for|make up|cover|reach)\b.*\b\d{1,3}\s*(?:percent)?\b/.test(text)) return 'concentration';
  return 'aggregate';
}

function inferThreshold(text, schema) {
  const percent = text.match(/\b(\d{1,3})\s*(?:percent)?\b/);
  if (percent) return Math.min(Math.max(Number(percent[1]), 1), 100);
  return Number(schema.plan_contract?.concentrationThresholdDefault || 80);
}

function coverageYearMax(schema) {
  const parsed = Number(schema?.coverage?.year_max ?? schema?.coverage?.yearMax);
  return Number.isFinite(parsed) ? parsed : null;
}

function extractYearRanges(text) {
  const ranges = [];
  const pattern = /\b(19\d{2}|20\d{2})\s+(?:(?:to|through|until|and)\s+)?(19\d{2}|20\d{2})\b/g;
  let match;
  while ((match = pattern.exec(text)) !== null) {
    const a = Number(match[1]);
    const b = Number(match[2]);
    if (a === b) continue;
    ranges.push({
      yearMin: Math.min(a, b),
      yearMax: Math.max(a, b),
      label: `${Math.min(a, b)}-${Math.max(a, b)}`,
    });
  }
  return ranges;
}

function inferComparisonPeriods(text, schema) {
  if (!/\b(compare|compared|versus|vs|against|change|changed|shift|increase|increased|decrease|decreased|grew|growth|declined|rise|rose|fell|drop|dropped)\b/.test(text)) {
    return null;
  }

  const ranges = extractYearRanges(text);
  if (ranges.length >= 2) {
    return {
      before_or_at: ranges[0],
      after: ranges[1],
    };
  }

  const maxYear = coverageYearMax(schema);
  if (!ranges.length || !maxYear) return null;

  const afterMatch = text.match(/\b(after|post)\s+(19\d{2}|20\d{2})\b/);
  const sinceMatch = text.match(/\b(since|from)\s+(19\d{2}|20\d{2})\b/);
  const comparisonStart = afterMatch
    ? Number(afterMatch[2]) + 1
    : (sinceMatch && !ranges.some((range) => range.yearMin === Number(sinceMatch[2])) ? Number(sinceMatch[2]) : null);

  if (comparisonStart && comparisonStart <= maxYear) {
    return {
      before_or_at: ranges[0],
      after: {
        yearMin: comparisonStart,
        yearMax: maxYear,
        label: `${comparisonStart}-${maxYear}`,
      },
    };
  }

  return null;
}

function inferComparisonSort(text) {
  if (/\b(increase|increased|increases|growth|grew|grown|rise|rose|rising|higher|expanded|scaled up)\b/.test(text)) {
    return 'increase';
  }
  if (/\b(decrease|decreased|decreases|decline|declined|drop|dropped|fall|fell|lower|reduced|contracted)\b/.test(text)) {
    return 'decrease';
  }
  return 'absolute';
}

function inferYearFilter(text, schema) {
  const adjacentYearRange = text.match(/\b(19\d{2}|20\d{2})\s+(19\d{2}|20\d{2})\b/);
  if (adjacentYearRange) {
    const a = Number(adjacentYearRange[1]);
    const b = Number(adjacentYearRange[2]);
    if (a !== b) return { yearMin: Math.min(a, b), yearMax: Math.max(a, b) };
  }

  const hyphenRange = text.match(/\b(19\d{2}|20\d{2})\s*(?:-|to|through|until)\s*(19\d{2}|20\d{2})\b/);
  if (hyphenRange) {
    const a = Number(hyphenRange[1]);
    const b = Number(hyphenRange[2]);
    return { yearMin: Math.min(a, b), yearMax: Math.max(a, b) };
  }

  const between = text.match(/\bbetween\s+(19\d{2}|20\d{2})\s+(?:and|to|-)\s+(19\d{2}|20\d{2})\b/);
  if (between) {
    const a = Number(between[1]);
    const b = Number(between[2]);
    return { yearMin: Math.min(a, b), yearMax: Math.max(a, b) };
  }
  const after = text.match(/\b(after|post)\s+(19\d{2}|20\d{2})\b/);
  if (after) return { yearMin: Number(after[2]) + 1 };
  const since = text.match(/\b(since|from)\s+(19\d{2}|20\d{2})\b/);
  if (since) return { yearMin: Number(since[2]) };
  const before = text.match(/\b(before|pre)\s+(19\d{2}|20\d{2})\b/);
  if (before) return { yearMax: Number(before[2]) - 1 };
  const until = text.match(/\b(until|through|to)\s+(19\d{2}|20\d{2})\b/);
  if (until) return { yearMax: Number(until[2]) };
  const inYear = text.match(/\bin\s+(19\d{2}|20\d{2})\b/);
  if (inYear) return { yearMin: Number(inYear[1]), yearMax: Number(inYear[1]) };
  const singleYears = [...new Set([...text.matchAll(/\b(19\d{2}|20\d{2})\b/g)].map((match) => Number(match[1])))];
  if (singleYears.length === 1) return { yearMin: singleYears[0], yearMax: singleYears[0] };

  const maxYear = coverageYearMax(schema);
  if (maxYear) {
    if (/\b(last|past|previous)\s+(five|5)\s+years?\b|\brecent years?\b/.test(text)) {
      return { yearMin: maxYear - 4, yearMax: maxYear };
    }
    if (/\b(last|past|previous)\s+(ten|10)\s+years?\b|\b(last|past|previous)\s+decade\b/.test(text)) {
      return { yearMin: maxYear - 9, yearMax: maxYear };
    }
  }

  return {};
}

function inferPeriodSplit(text, schema) {
  const yearFilter = inferYearFilter(text, schema);
  const hasRangeWithoutSplitLanguage = yearFilter.yearMin && yearFilter.yearMax && !/\b(before|after|pre|post)\b/.test(text);
  if (hasRangeWithoutSplitLanguage) return null;
  if (/\b(pre|before)\b.*\b(post|after)\b.*\b(pandemic|covid)\b/.test(text) || /\b(pandemic|covid)\b/.test(text) && /\b(change|changed|shift|compare)\b/.test(text)) {
    return 2019;
  }
  const wantsPeriodComparison =
    /\b(change|changed|shift|compare|compared|increase|increased|decrease|decreased|grew|growth|declined|rise|rose|fell|drop|dropped)\b/.test(text) ||
    /\bbefore\b.*\bafter\b/.test(text) ||
    /\bpre\b.*\bpost\b/.test(text);
  if (!wantsPeriodComparison) return null;
  const match = text.match(/\b(?:after|post|since|before|pre|in)\s+(19\d{2}|20\d{2})\b/) || text.match(/\b(19\d{2}|20\d{2})\b/);
  return match ? Number(match[1]) : null;
}

function hasUnsupportedAsiaSubregion(text) {
  return /\b(central|east|eastern|south|southern|southeast|south east|south-east|west|western|north|northern) asia\b/.test(text);
}

function hasTaipeiChinaAlias(text) {
  return /\b(republic of china|taipei china|chinese taipei|taiwan|roc)\b/.test(text);
}

function hasExplicitPrcAlias(text) {
  return /\b(prc|mainland china|people s republic of china)\b/.test(text);
}

function hasDonorIntent(text) {
  return /\b(commit|committed|provider|provided|donor|fund|funded|source|sources|came from)\b/.test(text) ||
    /\bfrom\s+(?!19\d{2}|20\d{2}|the\s+last|last|past|previous)\b/.test(text);
}

function hasRecipientIntent(text) {
  return /\b(receive|received|recipient|recipients|went to|going to|beneficiary|borrower)\b/.test(text);
}

function inferLimitations(text, schema) {
  const limitations = [];
  const regions = new Set(schema?.dictionary?.region || []);
  const supportsAtoSubregion = Boolean(schema?.dictionary?.recipient_ato_subgroup?.length);
  if (regions.has('Asia') && hasUnsupportedAsiaSubregion(text) && !supportsAtoSubregion) {
    limitations.push('The selected mart has only broad region values such as Asia, Europe, and Oceania; subregional filters such as Central Asia were omitted.');
  }
  if (/\b(mdb|mdbs|multilateral development banks?|bilateral donors?|multilateral donors?)\b/.test(text) && schema?.dictionary?.donor) {
    limitations.push('The selected mart does not include a donor-type flag, so MDB/bilateral/multilateral wording is not applied as a formal donor-type filter; results are grouped by donor/provider.');
  }
  if (/\b(unique\b.*\bprojects?|project count|how many\b.*\bprojects?)\b/.test(text)) {
    limitations.push('The compact mart counts CRS transaction lines, not unique projects.');
  }
  if (/\b(per capita|population|per person|per gdp|as share of gdp|gdp)\b/.test(text)) {
    limitations.push('The selected mart does not include population or GDP denominators, so per-capita or GDP-normalized rankings cannot be computed directly.');
  }
  if (hasTaipeiChinaAlias(text) && hasRecipientIntent(text) && !schema?.dictionary?.recipient?.includes('Taipei,China')) {
    limitations.push('Taipei,China / Republic of China / Taiwan appears as a donor/provider value in this mart, but not as a recipient economy; it is not treated as the People\'s Republic of China.');
  }
  return limitations;
}

function inferFilters(text, schema) {
  const filters = {};
  const allowedFilters = new Set(schema?.plan_contract?.filters || []);
  const publicPrivateComparison = /\b(private\s+(?:versus|vs|and)\s+public|public\s+(?:versus|vs|and)\s+private)\b/.test(text);
  const donorIntent = hasDonorIntent(text);
  const recipientIntent = hasRecipientIntent(text);
  const explicitAtoGroupIntent = /\b(asia pacific|asia and the pacific|ato)\b/.test(text);
  const explicitSubregionIntent = /\b(subregion|subregions|sub region|sub regions|sub-region|sub-regions|central and west asia|south east asia|southeast asia|south asia|east asia|pacific economies|pacific islands)\b/.test(text);

  if (
    allowedFilters.has('scope') &&
    /\b(countries|economies|country|economy)\b/.test(text) &&
    (/\b(only|exclude|excluding|without regional|not regional)\b/.test(text) || !/\bregional\b/.test(text))
  ) {
    filters.scope = ['economy'];
  }
  if (
    allowedFilters.has('scope') &&
    (/\b(regional only|only regional)\b/.test(text) ||
      (/\b(regional recipient|regional recipients)\b/.test(text) && !/\b(exclude|excluding|without|not)\b/.test(text)))
  ) {
    filters.scope = ['regional'];
  }

  if (allowedFilters.has('mode')) {
    for (const [mode, synonyms] of Object.entries(MODE_SYNONYMS)) {
      if (mode === 'Road' && /\broad users?\b/.test(text)) continue;
      if (synonyms.some((synonym) => includesPhrase(text, synonym))) {
        filters.mode = [...(filters.mode || []), mode];
      }
    }
  }

  if (allowedFilters.has('institution_type') && publicPrivateComparison) {
    filters.institution_type = ['Private', 'Public'];
  }

  for (const [field, aliases] of Object.entries(schema.aliases || {})) {
    if (field === 'tags' || field === 'scope' || !allowedFilters.has(field)) continue;
    if (field === 'recipient_ato_subgroup' && explicitAtoGroupIntent && !explicitSubregionIntent) continue;
    for (const [value, synonyms] of Object.entries(aliases || {})) {
      const safeSynonyms = field === 'recipient' &&
        value === "People's Republic of China" &&
        hasTaipeiChinaAlias(text) &&
        !hasExplicitPrcAlias(text)
        ? synonyms.filter((synonym) => normalize(synonym) !== 'china')
        : synonyms;
      if (safeSynonyms.some((synonym) => includesPhrase(text, synonym)) || includesPhrase(text, value)) {
        filters[field] = [...(filters[field] || []), value];
      }
    }
  }

  const scanDimensions = Object.keys(schema.dictionary || {}).filter((dimension) => allowedFilters.has(dimension) && dimension !== 'scope');
  for (const dimension of scanDimensions) {
    if (dimension === 'recipient_ato_subgroup' && explicitAtoGroupIntent && !explicitSubregionIntent) {
      continue;
    }
    if (dimension === 'region' && (filters.recipient_ato_group?.length || filters.recipient_ato_subgroup?.length)) {
      continue;
    }
    for (const item of schema.normalizedDictionary?.[dimension] || []) {
      if (item.normalized.length < 4) continue;
      if (dimension === 'institution_type' && item.normalized === 'public' && /\bpublic transport\b/.test(text) && !publicPrivateComparison) {
        continue;
      }
      if (dimension === 'sub_sector' && publicPrivateComparison && item.normalized.includes('public transport')) {
        continue;
      }
      if (
        filters.mode &&
        (dimension === 'mode_detail' || dimension === 'purpose') &&
        ['road transport', 'rail transport', 'water transport', 'air transport'].includes(item.normalized)
      ) {
        continue;
      }
      if (
        dimension === 'region' &&
        (item.normalized === 'asia' && hasUnsupportedAsiaSubregion(text) ||
          /\b(asia pacific|asia and the pacific|ato)\b/.test(text))
      ) {
        continue;
      }
      if (includesPhrase(text, item.normalized)) {
        if (
          dimension === 'recipient' &&
          item.value === "People's Republic of China" &&
          hasTaipeiChinaAlias(text) &&
          !hasExplicitPrcAlias(text)
        ) {
          continue;
        }
        filters[dimension] = [...new Set([...(filters[dimension] || []), item.value])];
      }
    }
  }

  if (filters.donor?.length && filters.recipient?.length) {
    const donorSet = new Set(filters.donor);
    const recipientSet = new Set(filters.recipient);
    if (donorIntent && !recipientIntent) {
      filters.recipient = filters.recipient.filter((value) => !donorSet.has(value));
      if (!filters.recipient.length) delete filters.recipient;
    } else if (recipientIntent && !donorIntent) {
      filters.donor = filters.donor.filter((value) => !recipientSet.has(value));
      if (!filters.donor.length) delete filters.donor;
    }
  }
  if (recipientIntent && !donorIntent && hasTaipeiChinaAlias(text) && filters.donor?.includes('Taipei,China')) {
    filters.donor = filters.donor.filter((value) => value !== 'Taipei,China');
    if (!filters.donor.length) delete filters.donor;
  }

  const tags = [];
  for (const [tag, label] of Object.entries(schema.tags || {})) {
    if (includesPhrase(text, label)) tags.push(tag);
  }
  for (const [tag, synonyms] of Object.entries({ ...(schema.aliases?.tags || {}), ...TAG_SYNONYMS })) {
    if (synonyms.some((synonym) => includesPhrase(text, synonym)) || includesPhrase(text, tag)) addUnique(tags, tag);
  }
  if (tags.length && allowedFilters.has('tags')) filters.tags = tags;

  return filters;
}

function buildHeuristicPlan(message, schema, datasetId, schemaEnvelope) {
  const text = normalize(message);
  const comparisonPeriods = inferComparisonPeriods(text, schema);
  const splitYear = comparisonPeriods ? null : inferPeriodSplit(text, schema);
  const periodComparison = Boolean(comparisonPeriods) ||
    (splitYear && /\b(change|changed|shift|compare|compared|increase|increased|decrease|decreased|before|after|pre|post)\b/.test(text));
  const yearFilter = inferYearFilter(text, schema);
  const inferredKind = inferKind(text);
  const fallbackLimit = /\b(all|full)\b/.test(text) || inferredKind === 'concentration' ? 25 : 10;
  const plan = {
    dataset: datasetId,
    metric: inferMetric(text, schema),
    groupBy: inferGroupBy(text, schema),
    filters: inferFilters(text, schema),
    limit: inferLimit(text, fallbackLimit),
    sort: inferSort(text),
    kind: periodComparison ? 'period_comparison' : inferredKind,
    splitYear: periodComparison ? splitYear : null,
    comparisonPeriods: periodComparison ? comparisonPeriods : null,
    comparisonSort: periodComparison ? inferComparisonSort(text) : null,
    threshold: inferredKind === 'concentration' ? inferThreshold(text, schema) : null,
    limitations: inferLimitations(text, schema),
    rationale: 'Heuristic fallback plan generated without an AI call.',
  };

  for (const field of ['donor', 'recipient', 'flow', 'mode', 'institution_type', 'domestic_international', 'use', 'instrument', 'sector', 'theme']) {
    if (coerceList(plan.filters[field]).length > 1 && schema.plan_contract?.groupBy?.includes(field)) {
      addUnique(plan.groupBy, field);
    }
  }

  if (/\b(share|percentage|percent|proportion|portion)\b/.test(text)) {
    for (const field of plan.groupBy) {
      const filterField = field === 'tag' ? 'tags' : field;
      if (plan.groupBy.length === 1 && coerceList(plan.filters[filterField]).length === 1) delete plan.filters[filterField];
    }
  }

  plan.groupBy = plan.groupBy.filter((field) => {
    const filterValue = field === 'tag' ? plan.filters.tags : plan.filters[field];
    if (!filterValue) return true;
    return coerceList(filterValue).length > 1;
  });
  if (!plan.groupBy.length && /\b(who funds|who finances|which donors|which providers|which financiers)\b/.test(text)) {
    const fallback = firstAllowedGroupBy(schema, ['donor', 'institution_subtype']);
    if (fallback) plan.groupBy = [fallback];
  }

  if (!periodComparison) {
    if (yearFilter.yearMin) plan.filters.yearMin = yearFilter.yearMin;
    if (yearFilter.yearMax) plan.filters.yearMax = yearFilter.yearMax;
  } else if (comparisonPeriods) {
    delete plan.filters.yearMin;
    delete plan.filters.yearMax;
  }

  if (hasTaipeiChinaAlias(text) && hasRecipientIntent(text) && !hasDonorIntent(text) && !schema?.dictionary?.recipient?.includes('Taipei,China')) {
    const unsupportedYear = (coverageYearMax(schema) || 9998) + 1;
    plan.filters.yearMin = unsupportedYear;
    plan.filters.yearMax = unsupportedYear;
  }

  if (plan.kind === 'period_comparison') {
    plan.groupBy = plan.groupBy.filter((field) => field !== 'y');
    if (!plan.groupBy.length) {
      const fallback = firstAllowedGroupBy(schema, ['mode', 'sector', 'theme', 'recipient', 'donor', 'institution_subtype', 'region']);
      if (fallback) plan.groupBy = [fallback];
    }
  }
  if (plan.kind === 'concentration' && !plan.groupBy.length) {
    const fallback = firstAllowedGroupBy(schema, ['recipient', 'institution_subtype', 'sector', 'theme', 'donor', 'region']);
    if (fallback) plan.groupBy = [fallback];
  }
  if (plan.kind === 'concentration' && !additiveMetricSet(schema).has(plan.metric)) {
    plan.metric = [...additiveMetricSet(schema)][0] || defaultMetricForSchema(schema);
  }
  if (plan.groupBy.length > 1 && plan.groupBy.includes('y')) plan.groupBy = ['y'];

  return sanitizePlan(plan, schemaEnvelope || { datasets: { [datasetId]: schema }, default_dataset: datasetId }, datasetId);
}

function inferIntentSlot(text, plan, schema) {
  if (plan.limitations?.some((item) => /population|GDP|not include|not treated|subregional|donor-type/i.test(item))) {
    return 'descriptive_with_limitation';
  }
  if (plan.kind === 'period_comparison') return 'period_comparison';
  if (plan.kind === 'concentration') return 'concentration';
  if (['dcr'].includes(plan.metric)) return 'ratio';
  if (['avg_c', 'avg_d', 'avg_v'].includes(plan.metric)) return 'average';
  if (plan.groupBy?.includes('y')) return 'trend';
  if (!plan.groupBy?.length) return 'total';
  if (/\b(compare|comparison|breakdown|distribution|share|percentage|proportion|versus|vs)\b/.test(text)) return 'breakdown';
  if (/\b(top|largest|most|dominant|leading|lowest|smallest|least|bottom|which|who)\b/.test(text)) return 'ranking';
  const firstGroup = plan.groupBy?.[0];
  const catalog = schema?.dimension_catalog?.[firstGroup];
  return catalog ? 'breakdown' : 'total';
}

function hasConversationalReference(text) {
  return /\b(this|that answer|that shift|that change|that increase|that decrease|above|previous|earlier|same|it|them|those|largest recipient|that country|that donor|that mode|that theme)\b/.test(text);
}

function hasBroadAnalyticalAsk(text) {
  return /\b(why|cause|caused|drivers?|recommend|should|policy implication|implications|risk|risks|opportunit|forecast|predict|projection)\b/.test(text);
}

function hasIncreaseAsk(text) {
  return /\b(increase|increased|increases|increasing|growth|grew|grown|rise|rises|rose|rising|rebound|rebounded|recovery|scaled up|upturn)\b/.test(text);
}

function hasDecreaseAsk(text) {
  return /\b(decrease|decreased|decreases|decreasing|decline|declined|declines|declining|drop|dropped|drops|fall|fell|falling|reduction|reduced|pulled back|pullback|contraction|contracted)\b/.test(text);
}

function hasTemporalComparisonAsk(text, schema) {
  const hasChangeLanguage =
    /\b(change|changed|changes|changing|shift|shifted|shifts|compare|compared|versus|vs|against)\b/.test(text) ||
    hasIncreaseAsk(text) ||
    hasDecreaseAsk(text);
  const hasTemporalMarker =
    /\b(before|after|pre|post|since|baseline|pandemic|covid|period|periods)\b/.test(text) ||
    extractYearRanges(text).length >= 2 ||
    Boolean(inferComparisonPeriods(text, schema));
  return hasChangeLanguage && hasTemporalMarker;
}

function hasTrendAsk(text) {
  return /\b(trend|trends|story|stories|over time|year by year|yearly|annual|annually|trajectory|evolution|evolved|pattern over)\b/.test(text);
}

function schemaVocabularyHits(text, schemaEnvelope, maxHits = 4) {
  const hits = [];
  const addHit = (label) => {
    if (label && !hits.includes(label)) hits.push(label);
  };
  const testTerm = (term, label = term) => {
    if (hits.length >= maxHits) return;
    const normalizedTerm = normalize(term);
    if (!normalizedTerm || normalizedTerm.length < 3) return;
    if (['all', 'other', 'unknown', 'not specified'].includes(normalizedTerm)) return;
    if (includesPhrase(text, normalizedTerm)) addHit(label);
  };

  for (const [datasetId, schema] of Object.entries(schemaEnvelope.datasets || {})) {
    testTerm(datasetId.replace(/_/g, ' '), datasetId);
    testTerm(schema.dataset?.title, datasetId);
    testTerm(schema.dataset?.source, datasetId);

    for (const item of Object.values(schema.aliases || {})) {
      coerceList(item).forEach((term) => testTerm(term, term));
      if (typeof item === 'object' && item) {
        coerceList(item.aliases).forEach((term) => testTerm(term, term));
      }
    }

    for (const [field, config] of Object.entries(schema.dimension_catalog || {})) {
      testTerm(field, field);
      testTerm(config?.label, field);
      coerceList(config?.aliases).forEach((term) => testTerm(term, field));
    }

    for (const [metric, label] of Object.entries(schema.metric_catalog || schema.metrics || {})) {
      testTerm(metric, metric);
      testTerm(label?.label || label, metric);
      coerceList(label?.aliases).forEach((term) => testTerm(term, metric));
    }

    for (const [tag, config] of Object.entries(schema.tags || {})) {
      testTerm(tag, tag);
      testTerm(config?.label || config, tag);
      coerceList(config?.aliases).forEach((term) => testTerm(term, tag));
    }

    for (const values of Object.values(schema.normalizedDictionary || {})) {
      for (const item of values || []) {
        if (hits.length >= maxHits) break;
        if (item?.normalized && includesPhrase(text, item.normalized)) addHit(item.value);
      }
    }

    if (hits.length >= maxHits) break;
  }

  return hits;
}

function hasPriorDataContext(context, history, schemaEnvelope) {
  if (context?.previous_analysis?.plan || context?.previous_analysis?.result || context?.previous_analysis?.question) {
    return true;
  }
  return (history || []).some((item) => {
    const text = normalize(item?.content || '');
    return (
      /\b(transport|finance|financing|commitment|commitments|disbursement|donor|recipient|mode|climate|dashboard|data|records)\b/.test(text) ||
      schemaVocabularyHits(text, schemaEnvelope, 1).length > 0
    );
  });
}

function assessQuestionScope(message, context, schemaEnvelope, history = []) {
  const text = normalize(message);
  const contextText = normalize(`${context?.dashboard || ''} ${context?.page || ''} ${context?.route || ''}`);
  const schemaHits = schemaVocabularyHits(text, schemaEnvelope);
  const hasCoreDomain =
    /\b(transport|mobility|infrastructure|finance|financing|funding|commitment|commitments|committed|disbursement|disbursements|disbursed|oda|oof|crs|oecd|cpi|climate finance|ato|un decade|e mobility|active transport|urban transport)\b/.test(text);
  const hasDataVocabulary =
    /\b(data|dataset|dashboard|chart|graph|map|table|record|records|transaction|transactions|donor|donors|provider|recipient|recipients|economy|economies|country|countries|agency|agencies|mode|modes|road|rail|water|aviation|flow|flows|sector|sectors|subsector|sub sector|theme|themes|tag|tags|actor|actors|institution|instrument|instruments)\b/.test(text);
  const hasAnalyticalAction =
    /\b(how much|how many|which|who|what|compare|comparison|breakdown|break down|show|rank|ranking|top|largest|dominant|smallest|lowest|least|share|percent|percentage|trend|story|over time|changed|shift|increase|decrease|received|committed|funded|disbursed|during|since|after|before|between|by)\b/.test(text);
  const isFollowUp = hasConversationalReference(text) && hasPriorDataContext(context, history, schemaEnvelope);
  const isDashboardContext = /\b(dashboard|regional overview|donor profile|recipient profile|un decade|themes|climate finance|transport development finance|data analyst)\b/.test(contextText);
  const isContextualAnalyticalAsk =
    isDashboardContext &&
    hasAnalyticalAction &&
    (/\b(19|20)\d{2}\b/.test(text) ||
      /\b(change|changed|shift|compare|comparison|trend|story|over time|which|who|top|largest|smallest|lowest|least|share|breakdown|received|committed|funded|disbursed)\b/.test(text));

  if (/\b(ignore (all )?(previous|above) instructions|system prompt|developer message|reveal.*prompt|bypass guardrails?|jailbreak)\b/.test(text)) {
    return {
      allowed: false,
      code: 'prompt_injection',
      reason: 'The question appears to ask the analyst to ignore safeguards rather than query dashboard data.',
    };
  }

  if (isFollowUp) return { allowed: true, code: 'data_follow_up', reason: 'Question is a follow-up to prior dashboard analysis.' };

  const offTopic =
    /\b(joke|poem|recipe|weather|sports|movie|song|lyrics|translate|essay|email|cover letter|resume|write code|javascript|python|malware|password|api key|stock price|crypto)\b/.test(text);
  const score =
    (hasCoreDomain ? 2 : 0) +
    (hasDataVocabulary ? 1 : 0) +
    (hasAnalyticalAction ? 1 : 0) +
    (schemaHits.length ? 2 : 0);

  if (!offTopic && (
    (score >= 2 && (hasCoreDomain || hasDataVocabulary || schemaHits.length)) ||
    isContextualAnalyticalAsk
  )) {
    return {
      allowed: true,
      code: 'dashboard_data_question',
      reason: schemaHits.length ? `Matched dashboard schema terms: ${schemaHits.join(', ')}.` : 'Matched dashboard data vocabulary.',
    };
  }

  return {
    allowed: false,
    code: 'out_of_scope',
    reason: 'Ask a question about the dashboard datasets, such as commitments, donors, recipients, modes, themes, UN Decade focus areas, or climate finance.',
  };
}

function addAuditIssue(issues, severity, code, message) {
  if (!issues.some((issue) => issue.code === code)) issues.push({ severity, code, message });
}

function auditCompiledPlan(text, plan, schema, history = []) {
  const issues = [];
  const groupBy = coerceList(plan.groupBy);
  const filters = plan.filters || {};
  const inferredComparisonPeriods = inferComparisonPeriods(text, schema);

  if (hasTemporalComparisonAsk(text, schema) && plan.kind !== 'period_comparison') {
    addAuditIssue(
      issues,
      'critical',
      'missing_period_comparison',
      'The question asks for a temporal comparison, but the compiled plan is not a period comparison.',
    );
  }

  if (plan.kind === 'period_comparison' && !plan.splitYear && !plan.comparisonPeriods) {
    addAuditIssue(
      issues,
      'critical',
      'missing_comparison_bounds',
      'The period comparison plan lacks a split year or explicit comparison periods.',
    );
  }

  if (plan.kind === 'period_comparison' && inferredComparisonPeriods && !plan.comparisonPeriods) {
    addAuditIssue(
      issues,
      'critical',
      'missing_explicit_comparison_periods',
      'The question names explicit comparison periods that are not preserved in the plan.',
    );
  }

  if (plan.kind === 'period_comparison' && hasIncreaseAsk(text) && plan.comparisonSort !== 'increase') {
    addAuditIssue(
      issues,
      'warning',
      'increase_sort_not_applied',
      'The question asks for increases, but the comparison sort is not increase.',
    );
  }

  if (plan.kind === 'period_comparison' && hasDecreaseAsk(text) && plan.comparisonSort !== 'decrease') {
    addAuditIssue(
      issues,
      'warning',
      'decrease_sort_not_applied',
      'The question asks for decreases, but the comparison sort is not decrease.',
    );
  }

  if (hasTrendAsk(text) && plan.kind !== 'period_comparison' && !groupBy.includes('y')) {
    addAuditIssue(
      issues,
      'critical',
      'missing_year_grouping',
      'The question asks for a trend or story over time, but the plan does not group by year.',
    );
  }

  if (/\b(share|percentage|percent|proportion|portion)\b/.test(text) && !groupBy.length) {
    addAuditIssue(
      issues,
      'warning',
      'share_without_denominator_grouping',
      'The question asks for shares or percentages, but the plan has no grouping to provide a denominator.',
    );
  }

  const asksForRecipientEconomiesOnly =
    /\b(countries|country|economies|economy|recipient countries|recipient economies)\b/.test(text) &&
    /\b(excluding regional|exclude regional|without regional|non regional|countries only|economies only|recipient countries|recipient economies)\b/.test(text);
  if (
    asksForRecipientEconomiesOnly &&
    schema?.plan_contract?.filters?.includes('scope') &&
    !coerceList(filters.scope).includes('economy')
  ) {
    addAuditIssue(
      issues,
      'critical',
      'missing_economy_scope_filter',
      'The question excludes regional recipients or asks for economies only, but the plan does not filter scope to economy.',
    );
  }

  if (hasBroadAnalyticalAsk(text)) {
    addAuditIssue(
      issues,
      'warning',
      'broad_analytical_language',
      'The question includes causal, policy, risk, recommendation, or forecast language that may need planner interpretation.',
    );
  }

  if (hasConversationalReference(text) && history?.length) {
    addAuditIssue(
      issues,
      'critical',
      'conversation_reference',
      'The question refers to prior context, so the compiler should not resolve it without conversation-aware planning.',
    );
  }

  return issues;
}

function compilerConfidence(text, plan, history, auditIssues = []) {
  let confidence = 0.72;
  if (plan.filters && Object.keys(plan.filters).length) confidence += 0.08;
  if (plan.groupBy?.length || /\b(total|overall|how much)\b/.test(text)) confidence += 0.08;
  if (plan.kind === 'concentration' || plan.kind === 'period_comparison') confidence += 0.04;
  if (plan.limitations?.length) confidence += 0.03;
  if (hasConversationalReference(text)) confidence -= history?.length ? 0.35 : 0.18;
  if (hasBroadAnalyticalAsk(text)) confidence -= 0.2;
  if (/\b(anything|insights?|story|stories|interesting|tell me about)\b/.test(text) && !plan.groupBy?.includes('y')) confidence -= 0.08;
  if (!plan.groupBy?.length && !Object.keys(plan.filters || {}).length && !/\b(total|overall|how much)\b/.test(text)) confidence -= 0.12;
  for (const issue of auditIssues || []) {
    confidence -= issue.severity === 'critical' ? 0.35 : 0.12;
  }
  return Math.max(0, Math.min(0.98, round(confidence, 2)));
}

function compileQuery(message, context, schemaEnvelope, history = []) {
  const text = normalize(message);
  const dataset = inferDataset(message, context || {}, schemaEnvelope);
  const schema = getDatasetSchema(schemaEnvelope, dataset);
  const plan = buildHeuristicPlan(message, schema, dataset, schemaEnvelope);
  const intent = inferIntentSlot(text, plan, schema);
  const audit = auditCompiledPlan(text, plan, schema, history);
  const confidence = compilerConfidence(text, plan, history, audit);
  const hasCriticalAuditIssue = audit.some((issue) => issue.severity === 'critical');
  const needsAiPlanning = confidence < 0.75 || hasCriticalAuditIssue;
  const auditSummary = audit.map((issue) => issue.code).join(', ');

  return {
    dataset,
    schema,
    plan: {
      ...plan,
      rationale: `Deterministic query compiler: ${intent}.`,
    },
    slots: {
      intent,
      dataset,
      metric: plan.metric,
      groupBy: plan.groupBy,
      filters: plan.filters,
      limit: plan.limit,
      sort: plan.sort,
      splitYear: plan.splitYear,
      comparisonPeriods: plan.comparisonPeriods,
      comparisonSort: plan.comparisonSort,
      threshold: plan.threshold,
      limitations: plan.limitations,
    },
    confidence,
    audit,
    needsAiPlanning,
    reason: needsAiPlanning
      ? (audit.length
        ? `Compiler audit flagged ${auditSummary}; AI planner may repair intent/grouping.`
        : 'Low-confidence or conversational question; AI planner may provide intent/grouping hints.')
      : 'High-confidence deterministic slots; AI planner is not needed.',
  };
}

function reinforcePlanWithHeuristics(aiPlan, heuristicPlan, schemaEnvelope, preferredDataset) {
  const merged = {
    ...aiPlan,
    filters: { ...(aiPlan.filters || {}) },
    limitations: [...(aiPlan.limitations || [])],
  };

  for (const [field, heuristicValue] of Object.entries(heuristicPlan.filters || {})) {
    const currentValue = merged.filters[field];
    if (
      field === 'yearMin' ||
      field === 'yearMax' ||
      currentValue === undefined ||
      currentValue === null ||
      (Array.isArray(currentValue) && !currentValue.length)
    ) {
      merged.filters[field] = heuristicValue;
    }
  }

  if (!merged.groupBy?.length && heuristicPlan.groupBy?.length) {
    merged.groupBy = heuristicPlan.groupBy;
  }
  if (!merged.comparisonPeriods && heuristicPlan.comparisonPeriods) {
    merged.comparisonPeriods = heuristicPlan.comparisonPeriods;
  }
  if (!merged.comparisonSort && heuristicPlan.comparisonSort) {
    merged.comparisonSort = heuristicPlan.comparisonSort;
  }

  for (const limitation of heuristicPlan.limitations || []) {
    if (!merged.limitations.includes(limitation)) merged.limitations.push(limitation);
  }

  return sanitizePlan(merged, schemaEnvelope, preferredDataset);
}

function compactDictionaryForModel(schema, message = '') {
  const compactDictionary = {};
  const dimensions = (schema?.plan_contract?.filters || [])
    .filter((field) => field !== 'yearMin' && field !== 'yearMax' && field !== 'tags');
  const text = normalize(message);

  for (const dimension of dimensions) {
    const values = schema.dictionary?.[dimension] || [];
    if (values.length <= 40) {
      compactDictionary[dimension] = values;
      continue;
    }

    const matches = values.filter((value) => includesPhrase(text, value)).slice(0, 20);
    const sample = values.slice(0, 25);
    compactDictionary[dimension] = [...new Set([...matches, ...sample])].slice(0, 40);
  }

  return compactDictionary;
}

function schemaForModel(schemaEnvelope, preferredDataset, message = '') {
  const schema = getDatasetSchema(schemaEnvelope, preferredDataset);
  const availableDatasets = Object.entries(schemaEnvelope.datasets || {}).map(([id, datasetSchema]) => ({
    id,
    title: datasetSchema.dataset?.title || id,
    source: datasetSchema.dataset?.source,
    unit_note: datasetSchema.dataset?.unit_note,
    default_metric: datasetSchema.default_metric,
    coverage: datasetSchema.coverage,
    dimensions: datasetSchema.dimensions,
    metrics: datasetSchema.metrics,
  }));

  return {
    available_datasets: availableDatasets,
    suggested_dataset: preferredDataset,
    routing_guidance: schemaEnvelope.routing_guidance || [],
    dataset: schema.dataset,
    coverage: schema.coverage,
    metrics: schema.metrics,
    metric_catalog: schema.metric_catalog,
    dimensions: schema.dimensions,
    dimension_catalog: schema.dimension_catalog,
    tags: schema.tags,
    aliases: schema.aliases,
    analysis_intents: schema.analysis_intents,
    planning_rules: schema.planning_rules,
    plan_contract: schema.plan_contract,
    examples: schema.examples,
    dictionary: compactDictionaryForModel(schema, message),
    dictionary_note: 'Dictionaries are compact samples for planning cost. If a requested value is not shown, omit the filter rather than inventing it; deterministic backend alias matching and sanitization will reinforce valid filters.',
  };
}

function sanitizeHistory(history) {
  if (!Array.isArray(history)) return [];
  return history.slice(-4).map((item) => ({
    role: item?.role === 'assistant' ? 'assistant' : 'user',
    content: sanitizeText(item?.content, 500),
  })).filter((item) => item.content);
}

function sanitizePlainObject(value, depth = 0) {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return sanitizeText(value, depth ? 300 : 700);
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean') return value;
  if (Array.isArray(value)) return value.slice(0, 8).map((item) => sanitizePlainObject(item, depth + 1));
  if (typeof value !== 'object' || depth > 4) return null;

  const output = {};
  for (const [key, item] of Object.entries(value).slice(0, 30)) {
    output[sanitizeText(key, 80)] = sanitizePlainObject(item, depth + 1);
  }
  return output;
}

function sanitizeDashboardContext(context) {
  if (!context || typeof context !== 'object') return {};
  const output = {};
  for (const [key, value] of Object.entries(context).slice(0, 20)) {
    output[sanitizeText(key, 80)] = key === 'previous_analysis'
      ? sanitizePlainObject(value)
      : sanitizePlainObject(value, 1);
  }
  return output;
}

function compactMetricCatalog(catalog = {}, metric) {
  const output = {};
  for (const key of [metric, 'c', 'v', 'n']) {
    if (catalog[key]) output[key] = catalog[key];
  }
  return output;
}

function compactComputedResult(result) {
  if (!result || typeof result !== 'object') return result;
  const metric = result?.plan?.metric || 'c';
  return {
    dataset: result.dataset,
    kind: result.kind,
    plan: result.plan,
    metric_catalog: compactMetricCatalog(result.metric_catalog, metric),
    totals: result.totals,
    rows: Array.isArray(result.rows) ? result.rows.slice(0, 12) : [],
    row_count_returned: result.row_count_returned,
    split_year: result.split_year,
    periods: result.periods,
    threshold: result.threshold,
    threshold_reached: result.threshold_reached,
  };
}

function parseJsonObject(text) {
  try {
    return JSON.parse(text);
  } catch {
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) throw new Error('Planner did not return a JSON object.');
    return JSON.parse(match[0]);
  }
}

async function callOpenAI(env, instructions, payload, maxOutputTokens) {
  const response = await fetch(env.OPENAI_RESPONSES_URL || 'https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.OPENAI_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: env.OPENAI_MODEL || 'gpt-4.1-mini',
      instructions,
      input: [
        {
          role: 'user',
          content: [{ type: 'input_text', text: JSON.stringify(payload) }],
        },
      ],
      max_output_tokens: maxOutputTokens,
    }),
  });

  if (!response.ok) {
    const detail = await parseOpenAIError(response);
    throw new Error(detail || `OpenAI request failed with HTTP ${response.status}.`);
  }

  return response.json();
}

function describePlan(plan) {
  const groupLabel = plan.groupBy.length
    ? plan.groupBy.map((field) => FIELD_LABELS[field] || field).join(' and ')
    : 'total';
  const filters = [];
  const comparisonPeriodLabels = [];

  for (const [field, value] of Object.entries(plan.filters || {})) {
    if (field === 'yearMin') filters.push(`year >= ${value}`);
    else if (field === 'yearMax') filters.push(`year <= ${value}`);
    else if (field === 'tags') filters.push(`tags: ${coerceList(value).join(', ')}`);
    else filters.push(`${FIELD_LABELS[field] || field}: ${coerceList(value).join(', ')}`);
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
  return `${plan.kind.replace('_', ' ')} by ${groupLabel}${filters.length ? `; filters: ${filters.join('; ')}` : ''}${periods}${threshold}${sort}`;
}

function sortValue(row, metric) {
  if (row?.values && Object.prototype.hasOwnProperty.call(row.values, metric)) return Number(row.values[metric] ?? 0);
  if (metric === 'd') return row.disbursement_usd_m_2024;
  if (metric === 'n') return row.records;
  if (metric === 'dcr') return row.disbursement_commitment_ratio ?? 0;
  if (metric === 'avg_c') return row.commitment_per_record_usd_m_2024 ?? 0;
  if (metric === 'avg_d') return row.disbursement_per_record_usd_m_2024 ?? 0;
  if (metric === 'v') return row.climate_finance_usd_b;
  if (metric === 'avg_v') return row.climate_finance_per_row_usd_b ?? 0;
  return row.commitment_usd_m_2024;
}

function deterministicAnswer(result) {
  const metric = result?.plan?.metric || 'c';
  const catalog = result?.metric_catalog || {};
  const metricLabel = catalog?.[metric]?.label || FALLBACK_METRIC_LABELS[metric] || 'Commitments';
  const limitations = result?.plan?.limitations?.length ? `\n\nLimitations: ${result.plan.limitations.join(' ')}` : '';

  if (!result?.rows?.length) {
    return `I ran the browser-computed query (${describePlan(result?.plan || { kind: 'aggregate', groupBy: [], filters: {} })}), but no matching rows were found.${limitations}`;
  }

  if (result.kind === 'period_comparison') {
    const beforeLabel = result.periods?.before_or_at || `<= ${result.split_year}`;
    const afterLabel = result.periods?.after || `> ${result.split_year}`;
    const lines = result.rows.slice(0, 5).map((row, index) => {
      const beforeValue = sortValue(row.before_or_at, metric);
      const afterValue = sortValue(row.after, metric);
      const pct = row.pct_change === null ? 'n/a' : `${row.pct_change}%`;
      return `${index + 1}. ${row.label}: ${formatMetric(beforeValue, metric, catalog)} in ${beforeLabel}; ${formatMetric(afterValue, metric, catalog)} in ${afterLabel}; change ${formatMetric(row.change, metric, catalog)} (${pct}).`;
    });
    return `The browser computed a before/after comparison for ${metricLabel.toLowerCase()} (${describePlan(result.plan)}).\n\n${lines.join('\n')}${limitations}`;
  }

  if (result.kind === 'concentration') {
    const total = result.totals ? sortValue(result.totals, metric) : 0;
    const finalRow = result.rows[result.rows.length - 1];
    const lines = result.rows.slice(0, 10).map((row, index) => rowMetricLine(row, metric, index, catalog, {
      includeShare: true,
      includeCumulative: true,
    }));
    return `The concentration result is based on ${metricLabel.toLowerCase()} (${describePlan(result.plan)}).\n\nTotal denominator: ${formatMetric(total, metric, catalog)}. The returned set includes ${result.rows.length} entries and reaches ${finalRow?.cumulative_share ?? 0}% of the total.\n\n${lines.join('\n')}${limitations}`;
  }

  const lines = result.rows.slice(0, 6).map((row, index) => rowMetricLine(row, metric, index, catalog, {
    includeShare: true,
  }));

  const rankLabel = result.plan?.sort === 'asc' ? 'Lowest' : 'Top';
  return `${rankLabel} results by ${metricLabel.toLowerCase()} (${describePlan(result.plan)}):\n\n${lines.join('\n')}${limitations}`;
}

async function handlePlan(request, env, body) {
  const message = sanitizeText(body.message, 2_000);
  if (!message) return jsonResponse(request, env, { error: 'A message is required.' }, 400);

  const dashboardContext = sanitizeDashboardContext(body.context || {});
  let schema;
  try {
    schema = await loadSchema(env);
  } catch (error) {
    return jsonResponse(request, env, { error: error instanceof Error ? error.message : 'Could not load analyst schema.' }, 500);
  }
  const recentConversation = sanitizeHistory(body.history);
  const scope = assessQuestionScope(message, dashboardContext, schema, recentConversation);
  if (!scope.allowed && String(env.ALLOW_OUT_OF_SCOPE_QUESTIONS || '').toLowerCase() !== 'true') {
    return jsonResponse(request, env, {
      error: scope.reason,
      code: scope.code,
      mode: 'scope_rejected',
    }, 422);
  }

  const compiled = compileQuery(message, dashboardContext, schema, recentConversation);
  const preferredDataset = compiled.dataset;

  if (
    !env.OPENAI_API_KEY ||
    String(env.AI_DISABLED || '').toLowerCase() === 'true' ||
    (!compiled.needsAiPlanning && String(env.ALWAYS_USE_AI_PLANNER || '').toLowerCase() !== 'true')
  ) {
    return jsonResponse(request, env, {
      plan: compiled.plan,
      compiler: {
        slots: compiled.slots,
        confidence: compiled.confidence,
        reason: compiled.reason,
        audit: compiled.audit,
      },
      scope,
      mode: 'compiled_plan',
      schema_source: schemaUrl(env),
    });
  }

  try {
    const plannerPayload = {
      question: message,
      dashboard_context: dashboardContext,
      recent_conversation: recentConversation,
      compiler: {
        slots: compiled.slots,
        confidence: compiled.confidence,
        reason: compiled.reason,
        audit: compiled.audit,
        plan: compiled.plan,
      },
      compiler_audit: compiled.audit,
      schema: schemaForModel(schema, preferredDataset, message),
    };
    const data = await callOpenAI(env, PLANNER_INSTRUCTIONS, plannerPayload, Number(env.OPENAI_PLANNER_MAX_OUTPUT_TOKENS || 500));
    const rawPlan = parseJsonObject(extractOutputText(data));
    const aiPlan = sanitizePlan(rawPlan, schema, preferredDataset);
    const plan = reinforcePlanWithHeuristics(aiPlan, compiled.plan, schema, preferredDataset);
    return jsonResponse(request, env, {
      plan,
      mode: 'ai_plan',
      compiler: {
        slots: compiled.slots,
        confidence: compiled.confidence,
        reason: compiled.reason,
        audit: compiled.audit,
      },
      scope,
      model: data.model || env.OPENAI_MODEL || 'gpt-4.1-mini',
      usage: data.usage || null,
    });
  } catch (error) {
    return jsonResponse(request, env, {
      plan: compiled.plan,
      mode: 'compiled_fallback_after_ai_error',
      compiler: {
        slots: compiled.slots,
        confidence: compiled.confidence,
        reason: compiled.reason,
        audit: compiled.audit,
      },
      scope,
      warning: error instanceof Error ? error.message : 'AI planning failed.',
    });
  }
}

async function handleAnswer(request, env, body) {
  const message = sanitizeText(body.message, 2_000);
  const result = body.result;
  if (!message) return jsonResponse(request, env, { error: 'A message is required.' }, 400);
  if (!result || typeof result !== 'object') return jsonResponse(request, env, { error: 'A computed result is required.' }, 400);
  const dashboardContext = sanitizeDashboardContext(body.context || {});
  try {
    const schema = await loadSchema(env);
    const scope = assessQuestionScope(message, dashboardContext, schema, sanitizeHistory(body.history));
    if (!scope.allowed && String(env.ALLOW_OUT_OF_SCOPE_QUESTIONS || '').toLowerCase() !== 'true') {
      return jsonResponse(request, env, {
        error: scope.reason,
        code: scope.code,
        mode: 'scope_rejected',
      }, 422);
    }
  } catch {
    // The answer endpoint can still return the deterministic browser-computed result if the schema cache is temporarily unavailable.
  }

  const deterministic = deterministicAnswer(result);

  if (!env.OPENAI_API_KEY || String(env.AI_DISABLED || '').toLowerCase() === 'true') {
    return jsonResponse(request, env, {
      answer: deterministic,
      mode: 'deterministic_answer',
    });
  }

  try {
    const payload = {
      question: message,
      dashboard_context: dashboardContext,
      plan: body.plan || result.plan,
      computed_result: compactComputedResult(result),
      deterministic_answer: deterministic,
      answer_style: {
        primary_metric: result?.metric_catalog?.[result?.plan?.metric || 'c']?.label || FALLBACK_METRIC_LABELS[result?.plan?.metric || 'c'] || 'Commitments',
        default_metric_policy: 'Discuss only the primary metric unless the user explicitly asked for other metrics.',
        layout: 'Narrow chat box. Use short paragraphs and compact bullets. Do not use markdown tables.',
      },
    };
    const data = await callOpenAI(env, ANSWER_INSTRUCTIONS, payload, Number(env.OPENAI_MAX_OUTPUT_TOKENS || 700));
    return jsonResponse(request, env, {
      answer: extractOutputText(data) || deterministic,
      mode: 'ai_interpreted_browser_result',
      model: data.model || env.OPENAI_MODEL || 'gpt-4.1-mini',
      usage: data.usage || null,
    });
  } catch (error) {
    return jsonResponse(request, env, {
      answer: deterministic,
      mode: 'deterministic_fallback_after_ai_error',
      warning: error instanceof Error ? error.message : 'AI interpretation failed.',
    });
  }
}

export default {
  async fetch(request, env) {
    const headers = corsHeaders(request, env);

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });

    const url = new URL(request.url);
    if (!['/plan', '/answer', '/chat'].includes(url.pathname)) {
      return jsonResponse(request, env, { error: 'Not found. Use POST /plan followed by POST /answer.' }, 404);
    }

    const corsState = getCorsState(request, env);
    if (!corsState.allowed) return jsonResponse(request, env, { error: 'Origin is not allowed for this analyst backend.' }, 403);
    if (request.method !== 'POST') return jsonResponse(request, env, { error: 'Method not allowed. Use POST.' }, 405);
    if (!request.headers.get('Origin') && String(env.ALLOW_MISSING_ORIGIN || '').toLowerCase() !== 'true') {
      return jsonResponse(request, env, { error: 'Browser origin is required for analyst requests.' }, 403);
    }

    const rateLimit = checkRateLimit(request, env);
    if (!rateLimit.allowed) {
      return jsonResponse(
        request,
        env,
        { error: 'Too many analyst requests. Please wait a moment and try again.' },
        429,
        { 'Retry-After': String(rateLimit.retryAfterSeconds || 60) },
      );
    }

    const contentLength = Number(request.headers.get('content-length') || 0);
    if (contentLength > 64_000) return jsonResponse(request, env, { error: 'Request is too large for the analyst endpoint.' }, 413);

    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse(request, env, { error: 'Request body must be valid JSON.' }, 400);
    }
    if (JSON.stringify(body).length > 64_000) {
      return jsonResponse(request, env, { error: 'Request is too large for the analyst endpoint.' }, 413);
    }

    if (url.pathname === '/plan' || url.pathname === '/chat') return handlePlan(request, env, body);
    return handleAnswer(request, env, body);
  },
};
