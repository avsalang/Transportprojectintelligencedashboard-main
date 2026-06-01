import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, 'public', 'data');
const CRS_SOURCE_DIR = path.join(OUT_DIR, 'crs-decade-records');
const CRS_SOURCE_CSV = path.join(ROOT, '..', 'crs_transport_dashboard_ready.csv');
const THEME_RECORDS_FILE = path.join(OUT_DIR, 'theme-records.json');
const CLIMATE_TS_FILE = path.join(ROOT, 'src', 'app', 'data', 'climateFinanceData.ts');
const SCHEMA_FILE = path.join(OUT_DIR, 'analyst-schema.json');

const CRS_TAG_FIELDS = [
  'climate_mitigation',
  'climate_adaptation',
  'gender',
  'drr',
  'biodiversity',
  'environment',
  'access_for_all',
  'low_zero_carbon_resilient_environment',
  'connectivity_logistics_efficiency',
  'urban_mobility_liveable_cities',
  'safe_and_secure',
  'science_technology_innovation',
];

const CRS_TAG_LABELS = {
  climate_mitigation: 'Climate mitigation',
  climate_adaptation: 'Climate adaptation',
  gender: 'Gender',
  drr: 'Disaster risk reduction',
  biodiversity: 'Biodiversity',
  environment: 'Environment',
  access_for_all: 'Access for All',
  low_zero_carbon_resilient_environment: 'Low-/Zero-Carbon, Resilient & Environmental',
  connectivity_logistics_efficiency: 'Connectivity, Logistics & Efficiency',
  urban_mobility_liveable_cities: 'Urban Mobility & Liveable Cities',
  safe_and_secure: 'Safe & Secure Transport',
  science_technology_innovation: 'Science, Technology & Innovation',
};

const THEME_LABELS = {
  e_mobility: 'E-Mobility',
  active_transport: 'Active Transport',
  urban_transport: 'Urban Transport',
};

const COMMON_INTENTS = {
  total: 'Return one total row with groupBy: [] when the user asks how much in total or overall.',
  ranking: 'Use aggregate with one or two groupBy fields and sort desc for largest/top or asc for smallest/least.',
  breakdown: 'Use aggregate for distributions, shares, comparisons, and composition questions.',
  trend: 'Use aggregate grouped by y for annual trends or over-time questions.',
  concentration: 'Use concentration for bulk/majority/most/Pareto questions. Concentration requires an additive metric.',
  period_comparison: 'Use period_comparison for before/after, pre/post, or what changed around a split year.',
  ratio: 'Use a ratio metric only when it is available in the selected dataset and directly requested.',
  average: 'Use an average metric only when it is available in the selected dataset and directly requested.',
};

const COMMON_PLANNING_RULES = [
  'Use only the selected dataset contract fields and dictionary values. Never invent field names or values.',
  'The browser computes all numbers; the AI should only plan and interpret returned results.',
  'Default to the dataset default metric when the user asks about finance/funding without specifying another metric.',
  'Default sort is descending unless the user asks for lowest/smallest/least.',
  'For broad unsupported causal or policy questions, first compute the relevant descriptive statistic and clearly state the limitation.',
];

const CRS_DIMENSIONS = [
  'donor',
  'agency',
  'recipient',
  'scope',
  'recipient_ato_group',
  'recipient_ato_subgroup',
  'region',
  'mode',
  'mode_detail',
  'flow',
  'purpose',
];
const THEME_DIMENSIONS = ['theme', 'donor', 'recipient', 'mode', 'flow'];
const CLIMATE_DIMENSIONS = [
  'region',
  'origin_status',
  'destination_status',
  'institution_type',
  'institution_subtype',
  'domestic_international',
  'instrument',
  'use',
  'sector',
  'sub_sector',
];

const CRS_METRIC_CATALOG = {
  c: {
    label: 'Commitments',
    output_field: 'commitment_usd_m_2024',
    unit: 'USD millions, constant 2024',
    additive: true,
    aliases: ['commitments', 'committed amount', 'approved finance', 'financing', 'transport finance'],
    description: 'Total committed transport development finance.',
  },
  d: {
    label: 'Disbursements',
    output_field: 'disbursement_usd_m_2024',
    unit: 'USD millions, constant 2024',
    additive: true,
    aliases: ['disbursements', 'disbursed amount', 'spending', 'spent'],
    description: 'Total disbursed transport development finance.',
  },
  n: {
    label: 'Records',
    output_field: 'records',
    unit: 'CRS transaction lines',
    additive: true,
    aliases: ['records', 'transactions', 'project lines', 'count', 'number of records'],
    description: 'Count of CRS transaction lines represented by the compact mart rows.',
  },
  dcr: {
    label: 'Disbursement-to-commitment ratio',
    output_field: 'disbursement_commitment_ratio',
    unit: 'percent',
    additive: false,
    numerator: 'd',
    denominator: 'c',
    aliases: ['disbursement ratio', 'disbursement rate', 'absorption', 'implementation rate', 'd over c'],
    description: 'Disbursements divided by commitments for each returned group.',
  },
  avg_c: {
    label: 'Average commitment per record',
    output_field: 'commitment_per_record_usd_m_2024',
    unit: 'USD millions per CRS transaction line, constant 2024',
    additive: false,
    numerator: 'c',
    denominator: 'n',
    aliases: ['average commitment', 'avg commitment', 'commitment per record', 'average project size by commitment'],
    description: 'Commitments divided by record count for each returned group.',
  },
  avg_d: {
    label: 'Average disbursement per record',
    output_field: 'disbursement_per_record_usd_m_2024',
    unit: 'USD millions per CRS transaction line, constant 2024',
    additive: false,
    numerator: 'd',
    denominator: 'n',
    aliases: ['average disbursement', 'avg disbursement', 'disbursement per record'],
    description: 'Disbursements divided by record count for each returned group.',
  },
};

const CLIMATE_METRIC_CATALOG = {
  v: {
    label: 'Climate finance',
    output_field: 'climate_finance_usd_b',
    unit: 'USD billions',
    additive: true,
    aliases: ['climate finance', 'finance', 'value', 'amount', 'flows', 'capital flows'],
    description: 'Climate finance value from the CPI Global Landscape of Climate Finance dataset.',
  },
  n: {
    label: 'Rows',
    output_field: 'records',
    unit: 'rows',
    additive: true,
    aliases: ['records', 'rows', 'count', 'number of rows'],
    description: 'Count of CPI data rows represented by the compact mart rows.',
  },
  avg_v: {
    label: 'Average climate finance per row',
    output_field: 'climate_finance_per_row_usd_b',
    unit: 'USD billions per row',
    additive: false,
    numerator: 'v',
    denominator: 'n',
    aliases: ['average value', 'average finance', 'finance per row'],
    description: 'Climate finance value divided by row count for each returned group.',
  },
};

const CRS_DIMENSION_CATALOG = {
  y: { label: 'Year', type: 'time', aliases: ['year', 'annual', 'trend', 'over time', 'time series'], description: 'CRS reporting year.' },
  donor: { label: 'Donor', type: 'dimension', aliases: ['donor', 'provider', 'financier', 'funding source', 'MDB', 'bilateral', 'multilateral'], description: 'Provider or donor institution/country reported in the CRS data.' },
  agency: { label: 'Agency', type: 'dimension', aliases: ['agency', 'implementing agency', 'provider agency', 'channel'], description: 'Reporting or implementing agency under a donor/provider.' },
  recipient: { label: 'Recipient', type: 'dimension', aliases: ['recipient', 'country', 'economy', 'beneficiary', 'borrower'], description: 'Recipient economy or regional recipient grouping.' },
  scope: { label: 'Recipient scope', type: 'dimension', aliases: ['country only', 'economy only', 'regional', 'exclude regional recipients'], description: 'Whether the recipient is an individual economy or a regional aggregate.' },
  recipient_ato_group: { label: 'ATO recipient group', type: 'dimension', aliases: ['region', 'regions', 'ato region', 'ato group', 'asia pacific', 'asia and the pacific', 'ato'], description: 'ATO dashboard recipient group. Use this for region-level questions in the CRS transport dashboard.' },
  recipient_ato_subgroup: { label: 'ATO recipient subregion', type: 'dimension', aliases: ['subregion', 'subregions', 'sub-region', 'ato subregion', 'ato subgroup', 'central and west asia', 'south east asia', 'southeast asia', 'south asia', 'east asia', 'pacific'], description: 'ATO dashboard recipient subregion. Use this for subregion-level questions in the CRS transport dashboard.' },
  region: { label: 'Source broad region', type: 'dimension', aliases: ['source region', 'oecd region', 'broad region', 'continent'], description: 'Broad source/data region associated with the recipient. Do not use this for ATO region/subregion questions unless explicitly requested.' },
  mode: { label: 'Transport mode', type: 'dimension', aliases: ['mode', 'transport mode', 'subsector', 'road', 'rail', 'water', 'aviation', 'other transport'], description: 'High-level transport mode.' },
  mode_detail: { label: 'Mode detail', type: 'dimension', aliases: ['mode detail', 'detailed mode', 'subsector detail', 'transport policy', 'storage and logistics'], description: 'Detailed transport subsector used by the dashboard.' },
  flow: { label: 'Finance flow', type: 'dimension', aliases: ['flow', 'instrument', 'loan', 'grant', 'equity', 'private finance', 'ODA'], description: 'CRS flow or financing instrument category.' },
  purpose: { label: 'Purpose', type: 'dimension', aliases: ['purpose', 'sector purpose', 'CRS purpose'], description: 'CRS transport purpose category.' },
  tag: { label: 'Sustainability-related tag', type: 'multi_value_dimension', aliases: ['tag', 'tags', 'theme', 'focus area', 'focus areas', 'UN Decade', 'sustainability', 'climate', 'gender', 'safety', 'accessibility'], description: 'Boolean thematic tags. A row may have multiple tags.' },
};

const THEME_DIMENSION_CATALOG = {
  y: { label: 'Year', type: 'time', aliases: ['year', 'annual', 'trend', 'over time', 'time series'], description: 'CRS reporting year.' },
  theme: { label: 'Theme', type: 'dimension', aliases: ['theme', 'bespoke theme', 'e-mobility', 'active transport', 'urban transport'], description: 'Bespoke transport theme used in the Themes page.' },
  donor: { label: 'Donor', type: 'dimension', aliases: ['donor', 'provider', 'financier', 'source'], description: 'Provider or donor institution/country.' },
  recipient: { label: 'Recipient', type: 'dimension', aliases: ['recipient', 'country', 'economy', 'beneficiary'], description: 'Recipient economy.' },
  mode: { label: 'Transport mode', type: 'dimension', aliases: ['mode', 'road', 'rail', 'water', 'aviation', 'other transport'], description: 'High-level transport mode.' },
  flow: { label: 'Finance flow', type: 'dimension', aliases: ['flow', 'instrument', 'loan', 'grant', 'equity', 'ODA'], description: 'CRS flow or financing instrument category.' },
  tag: { label: 'Subtheme tag', type: 'multi_value_dimension', aliases: ['subtheme', 'subtag', 'tag', 'technology', 'enabler'], description: 'Theme-specific subtheme tags. A row may have multiple tags.' },
};

const CLIMATE_DIMENSION_CATALOG = {
  y: { label: 'Year', type: 'time', aliases: ['year', 'annual', 'trend', 'over time', 'time series'], description: 'CPI reporting year.' },
  region: { label: 'Destination region', type: 'dimension', aliases: ['region', 'destination region', 'asia region'], description: 'Destination region in the CPI climate finance dataset.' },
  origin_status: { label: 'Origin status', type: 'dimension', aliases: ['origin', 'source geography', 'origin status'], description: 'Origin economy status category.' },
  destination_status: { label: 'Destination status', type: 'dimension', aliases: ['destination status', 'recipient status'], description: 'Destination economy status category.' },
  institution_type: { label: 'Institution type', type: 'dimension', aliases: ['institution type', 'public', 'private'], description: 'Public/private/unknown institution type.' },
  institution_subtype: { label: 'Institution subtype', type: 'dimension', aliases: ['actor', 'actors', 'institution subtype', 'DFI', 'government', 'fund'], description: 'Financing actor subtype.' },
  domestic_international: { label: 'Domestic/international', type: 'dimension', aliases: ['domestic', 'international', 'geography'], description: 'Whether finance is domestic or international.' },
  instrument: { label: 'Instrument', type: 'dimension', aliases: ['instrument', 'grant', 'debt', 'equity'], description: 'Financial instrument.' },
  use: { label: 'Climate objective', type: 'dimension', aliases: ['use', 'objective', 'mitigation', 'adaptation', 'dual benefit'], description: 'Climate use/objective.' },
  sector: { label: 'Sector', type: 'dimension', aliases: ['sector', 'transport', 'energy', 'buildings', 'water'], description: 'Climate finance sector.' },
  sub_sector: { label: 'Sub-sector', type: 'dimension', aliases: ['subsector', 'sub-sector', 'rail', 'public transport', 'private road transport'], description: 'Climate finance sub-sector.' },
};

const CRS_ALIASES = {
  donor: {
    'Asian Development Bank': ['adb', 'asian development bank'],
    'Asian Infrastructure Investment Bank': ['aiib', 'asian infrastructure investment bank'],
    'European Bank for Reconstruction and Development': ['ebrd'],
    'European Union Institutions': ['eu', 'european union', 'eu institutions'],
    'Global Environment Facility': ['gef'],
    'Green Climate Fund': ['gcf'],
    'International Bank for Reconstruction and Development': ['ibrd', 'world bank', 'world bank ibrd'],
    'International Development Association': ['ida', 'world bank', 'world bank ida'],
    'International Finance Corporation': ['ifc'],
    'Islamic Development Bank': ['isdb', 'islamic development bank'],
    'New Development Bank': ['ndb'],
    'Republic of Korea': ['korea', 'south korea', 'republic of korea'],
    'Taipei,China': ['taipei china', 'taipei, china', 'chinese taipei', 'taiwan', 'republic of china', 'roc'],
    'United Kingdom': ['uk', 'united kingdom'],
    'United States': ['us', 'usa', 'united states'],
  },
  recipient: {
    "People's Republic of China": ['china', 'mainland china', 'prc', 'people s republic of china'],
    'Iran (Islamic Republic of)': ['iran'],
    'Kyrgyz Republic': ['kyrgyzstan', 'kyrgyz republic'],
    'Viet Nam': ['vietnam', 'viet nam'],
    "Lao People's Democratic Republic": ['lao', 'lao pdr', 'laos', 'lao people s democratic republic'],
    'Micronesia (Federated States of)': ['micronesia'],
    'Republic of Korea': ['korea', 'south korea', 'republic of korea', 'rok'],
    'Türkiye': ['turkey', 'turkiye', 'türkiye'],
  },
  region: {
    Oceania: ['oceania'],
  },
  recipient_ato_group: {
    'Asia-Pacific (ATO)': ['asia pacific', 'asia-pacific', 'asia and the pacific', 'ato', 'ato economies', 'ato region', 'ato group'],
  },
  recipient_ato_subgroup: {
    'Central and West Asia': ['central and west asia', 'central asia', 'west asia', 'western asia', 'cwa'],
    'South East Asia': ['south east asia', 'southeast asia', 'south-east asia', 'sea'],
    'South Asia': ['south asia'],
    'East Asia': ['east asia'],
    Pacific: ['pacific', 'pacific islands', 'oceania'],
    'Asia - Others': ['asia others', 'asia other', 'other asia'],
  },
  flow: {
    'Private Sector Instruments (PSI)': ['psi', 'private sector instrument', 'private sector instruments'],
    'Other Official Flows (non Export Credit)': ['oof', 'other official flows'],
    'ODA Grants': ['oda grant', 'oda grants', 'grant', 'grants'],
    'ODA Loans': ['oda loan', 'oda loans', 'loan', 'loans'],
  },
  mode: {
    Road: ['road', 'roads', 'highway', 'highways'],
    Rail: ['rail', 'railway', 'railways', 'train', 'trains'],
    Water: ['water', 'port', 'ports', 'maritime', 'shipping', 'sea', 'river'],
    Aviation: ['aviation', 'air', 'airport', 'airports'],
    Other: ['other', 'multimodal', 'unspecified', 'storage', 'logistics'],
  },
  scope: {
    economy: ['country', 'countries', 'economy', 'economies', 'recipient countries only'],
    regional: ['regional', 'regional recipient', 'regional recipients'],
  },
  tags: {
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
  },
};

const THEME_ALIASES = {
  theme: {
    'E-Mobility': ['e mobility', 'e-mobility', 'electric mobility', 'ev', 'electric vehicle', 'electric vehicles', 'e bus', 'e-bus', 'electric bus', 'electric buses', 'electric public transport'],
    'Active Transport': ['active transport', 'walking', 'cycling', 'non motorized', 'non-motorized'],
    'Urban Transport': ['urban transport', 'urban mobility', 'city transport', 'public transport'],
  },
  tags: {
    'Bus systems, BRT, and bus priority': ['brt', 'bus priority', 'bus systems'],
    'Charging and battery infrastructure': ['charging infrastructure', 'battery infrastructure', 'charging and battery'],
    'Complete streets and street redesign': ['complete streets', 'street redesign'],
    'Electric two- and three-wheelers': ['electric two and three wheelers', 'electric two wheelers', 'electric three wheelers', 'two and three wheeler', 'two and three wheelers'],
    'Safe active mobility and vulnerable road users': ['vulnerable road users', 'road user safety', 'active mobility safety'],
    'Urban development, TOD, and land-use integration': ['tod', 'transit oriented development', 'transit-oriented development', 'land use integration', 'land-use integration'],
    'Electric public transport': ['e bus', 'e-bus', 'electric bus', 'electric buses', 'electric public transport'],
  },
};

const CLIMATE_ALIASES = {
  region: {
    'East Asia & Pacific': ['east asia and pacific', 'east asia pacific', 'eap'],
    'South Asia': ['south asia'],
    'Central Asia & Eastern Europe': ['central asia and eastern europe', 'central asia eastern europe'],
  },
  destination_status: {
    LDC: ['ldc', 'least developed country', 'least developed countries'],
  },
  origin_status: {
    Advanced: ['advanced economies', 'advanced economy'],
    EMDE: ['emde', 'emdes', 'emerging market and developing economies'],
    LDC: ['ldc', 'least developed country', 'least developed countries'],
  },
  sector: {
    Transport: ['transport', 'mobility'],
    'Energy systems': ['energy', 'power'],
    'Buildings & infrastructure': ['buildings', 'infrastructure'],
  },
  instrument: {
    'Balance sheet financing (debt portion)': ['balance sheet debt', 'balance sheet financing debt', 'debt portion'],
    'Low-cost project debt': ['low cost debt', 'low-cost debt', 'low cost project debt'],
    Grant: ['grant', 'grants'],
    'Project-level market rate debt': ['market rate debt', 'project debt'],
  },
  institution_subtype: {
    'Commercial FIs': ['commercial financial institutions', 'commercial fis'],
    Governments: ['government actors', 'government', 'governments'],
    'Multilateral DFIs': ['mdb', 'mdbs', 'multilateral dfi', 'multilateral dfis', 'multilateral development bank', 'multilateral development banks'],
    'Bilateral DFIs': ['bilateral dfi', 'bilateral dfis'],
    'Multilateral Climate Funds': ['multilateral climate fund', 'multilateral climate funds', 'climate funds'],
  },
  use: {
    Mitigation: ['mitigation'],
    Adaptation: ['adaptation'],
    'Dual benefit': ['dual benefit', 'cross cutting'],
  },
  sub_sector: {
    'Rail & Public Transport': ['rail and public transport', 'rail public transport', 'public transport', 'rail transit'],
    'Private Road Transport': ['private road transport', 'road vehicles', 'private vehicles'],
    Aviation: ['aviation'],
  },
};

function num(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function round(value, digits = 4) {
  const factor = 10 ** digits;
  return Math.round(Number(value || 0) * factor) / factor;
}

function clean(value) {
  return String(value ?? '').trim() || 'Unknown';
}

function parseCsvRows(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const next = text[index + 1];
    if (char === '"') {
      if (inQuotes && next === '"') {
        field += '"';
        index += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === ',' && !inQuotes) {
      row.push(field);
      field = '';
    } else if ((char === '\n' || char === '\r') && !inQuotes) {
      if (char === '\r' && next === '\n') index += 1;
      row.push(field);
      if (row.some((value) => value !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += char;
    }
  }

  if (field || row.length) {
    row.push(field);
    if (row.some((value) => value !== '')) rows.push(row);
  }
  return rows;
}

async function loadCrsAtoLookup() {
  try {
    const text = await readFile(CRS_SOURCE_CSV, 'utf8');
    const rows = parseCsvRows(text);
    if (rows.length < 2) return new Map();
    rows[0][0] = rows[0][0].replace(/^\uFEFF/, '');
    const headers = rows[0];
    const groupIndex = headers.indexOf('recipient_ato_group');
    const subgroupIndex = headers.indexOf('recipient_ato_subgroup');
    if (groupIndex < 0 && subgroupIndex < 0) return new Map();
    const lookup = new Map();
    for (let index = 1; index < rows.length; index += 1) {
      lookup.set(index + 1, {
        group: rows[index][groupIndex] || '',
        subgroup: rows[index][subgroupIndex] || '',
      });
    }
    return lookup;
  } catch {
    return new Map();
  }
}

function inferAtoGroup(record, lookupEntry) {
  const group = lookupEntry?.group || record.recipient_ato_group || record.recipient_group || '';
  if (group) return group;
  if (['Asia', 'Europe', 'Oceania'].includes(record.region)) return 'Asia-Pacific (ATO)';
  return record.region || 'Unknown';
}

function inferAtoSubgroup(record, lookupEntry) {
  const subgroup = lookupEntry?.subgroup || record.recipient_ato_subgroup || record.recipient_subgroup || '';
  if (subgroup) return subgroup;
  return record.recipient_region_detail || record.region || 'Unknown';
}

function additiveMetricKeys(metricCatalog) {
  return Object.entries(metricCatalog)
    .filter(([, config]) => config.additive !== false)
    .map(([metric]) => metric);
}

function derivedMetricKeys(metricCatalog) {
  return Object.entries(metricCatalog)
    .filter(([, config]) => config.additive === false)
    .map(([metric]) => metric);
}

function recordCrsTags(record) {
  return CRS_TAG_FIELDS.filter((field) => {
    const value = record[field];
    return typeof value === 'boolean' ? value : num(value) > 0;
  });
}

function rowKey(row, columns) {
  return JSON.stringify(columns.map((column) => row[column]));
}

function addDimensionValue(dictionary, dimension, value) {
  if (!dictionary[dimension]) dictionary[dimension] = new Set();
  dictionary[dimension].add(value);
}

function mergeRows(current, row, metricKeys) {
  for (const metric of metricKeys) current[metric] = round(num(current[metric]) + num(row[metric]));
  return current;
}

function makeEncodedMart(config, inputRows) {
  const metricKeys = additiveMetricKeys(config.metricCatalog);
  const columns = ['y', ...config.dimensions, 'tags', ...metricKeys];
  const dictionary = Object.fromEntries(config.dimensions.map((dimension) => [dimension, new Set()]));
  const rows = new Map();
  const totals = Object.fromEntries(metricKeys.map((metric) => [metric, 0]));
  let minYear = Number.POSITIVE_INFINITY;
  let maxYear = Number.NEGATIVE_INFINITY;

  for (const inputRow of inputRows) {
    const y = Number.isFinite(Number(inputRow.y)) ? Number(inputRow.y) : null;
    const row = {
      y,
      tags: [...(inputRow.tags || [])].map(clean).filter((tag) => tag !== 'Unknown').sort(),
    };

    for (const dimension of config.dimensions) {
      row[dimension] = clean(inputRow[dimension]);
      addDimensionValue(dictionary, dimension, row[dimension]);
    }
    for (const metric of metricKeys) {
      row[metric] = round(inputRow[metric]);
      totals[metric] = round(totals[metric] + row[metric]);
    }

    const key = rowKey(row, columns);
    const existing = rows.get(key);
    if (existing) mergeRows(existing, row, metricKeys);
    else rows.set(key, row);

    if (y !== null) {
      minYear = Math.min(minYear, y);
      maxYear = Math.max(maxYear, y);
    }
  }

  const dictionaryOut = Object.fromEntries(
    Object.entries(dictionary).map(([dimension, values]) => [
      dimension,
      [...values].sort((a, b) => a.localeCompare(b)),
    ]),
  );
  const dictionaryIndexes = Object.fromEntries(
    Object.entries(dictionaryOut).map(([dimension, values]) => [
      dimension,
      new Map(values.map((value, index) => [value, index])),
    ]),
  );
  const tagFields = config.tagFields || [];
  const tagIndexes = new Map(tagFields.map((tag, index) => [tag, index]));

  function encodeRow(row) {
    return columns.map((column) => {
      if (config.dimensions.includes(column)) return dictionaryIndexes[column].get(row[column]);
      if (column === 'tags') return row.tags.map((tag) => tagIndexes.get(tag)).filter((index) => index !== undefined);
      return row[column];
    });
  }

  const coverage = {
    year_min: Number.isFinite(minYear) ? minYear : null,
    year_max: Number.isFinite(maxYear) ? maxYear : null,
    source_records: inputRows.length,
    compact_rows: rows.size,
  };
  for (const metric of metricKeys) {
    const outputField = config.metricCatalog[metric]?.output_field || metric;
    coverage[outputField] = round(totals[metric], metric === 'n' ? 0 : 1);
  }

  const mart = {
    version: 2,
    dataset_id: config.id,
    generated_at: config.generatedAt,
    source: config.source,
    notes: config.notes,
    metrics: Object.fromEntries(Object.entries(config.metricCatalog).map(([metric, info]) => [metric, info.output_field || metric])),
    metric_catalog: config.metricCatalog,
    default_metric: config.defaultMetric,
    encoded_dimensions: config.dimensions,
    tag_fields: tagFields,
    tags: config.tags || {},
    coverage,
    columns,
    dictionary: dictionaryOut,
    rows: [...rows.values()]
      .sort((a, b) => (a.y ?? 0) - (b.y ?? 0) || num(b[config.defaultMetric]) - num(a[config.defaultMetric]))
      .map(encodeRow),
  };

  const schema = {
    version: mart.version,
    generated_at: mart.generated_at,
    mart_file: config.martFile,
    dataset: {
      id: config.id,
      title: config.title,
      source: config.source,
      unit_note: config.unitNote,
      grain: config.grain,
      scope_note: config.scopeNote,
      caveats: config.caveats,
    },
    notes: mart.notes,
    metrics: mart.metrics,
    metric_catalog: config.metricCatalog,
    default_metric: config.defaultMetric,
    dimensions: config.dimensions,
    dimension_catalog: config.dimensionCatalog,
    encoded_dimensions: mart.encoded_dimensions,
    tag_fields: mart.tag_fields,
    tags: mart.tags,
    aliases: config.aliases || {},
    coverage: mart.coverage,
    dictionary: mart.dictionary,
    analysis_intents: COMMON_INTENTS,
    planning_rules: [...COMMON_PLANNING_RULES, ...(config.planningRules || [])],
    examples: config.examples || [],
    plan_contract: {
      kinds: ['aggregate', 'period_comparison', 'concentration'],
      metrics: Object.keys(config.metricCatalog),
      additiveMetrics: additiveMetricKeys(config.metricCatalog),
      derivedMetrics: derivedMetricKeys(config.metricCatalog),
      groupBy: ['y', ...config.dimensions, ...(tagFields.length ? ['tag'] : [])],
      maxGroupBy: 2,
      filters: ['yearMin', 'yearMax', ...config.dimensions, ...(tagFields.length ? ['tags'] : [])],
      sort: ['desc', 'asc'],
      maxLimit: 25,
      concentrationThresholdDefault: 80,
    },
  };

  return { mart, schema };
}

async function buildCrsDataset(generatedAt) {
  const index = JSON.parse(await readFile(path.join(CRS_SOURCE_DIR, 'index.json'), 'utf8'));
  const atoLookup = await loadCrsAtoLookup();
  const inputRows = [];

  for (const chunk of index.chunks) {
    const records = JSON.parse(await readFile(path.join(ROOT, 'public', chunk.file), 'utf8'));
    for (const record of records) {
      const ato = atoLookup.get(Number(record.row_number));
      inputRows.push({
        y: record.year,
        donor: record.donor,
        agency: record.agency,
        recipient: record.recipient,
        scope: record.recipient_scope,
        recipient_ato_group: inferAtoGroup(record, ato),
        recipient_ato_subgroup: inferAtoSubgroup(record, ato),
        region: record.region,
        mode: record.mode,
        mode_detail: record.mode_detail,
        flow: record.flow,
        purpose: record.purpose,
        tags: recordCrsTags(record),
        c: num(record.commitment_defl || record.commitment),
        d: num(record.disbursement_defl || record.disbursement),
        n: 1,
      });
    }
  }

  return makeEncodedMart({
    id: 'crs_transport',
    title: 'CRS transport development finance',
    martFile: 'analyst-mart.json',
    generatedAt,
    source: 'public/data/crs-decade-records',
    notes: [
      'Values are USD millions, constant 2024, using deflated CRS amounts when available.',
      'Rows are compact aggregates of CRS transport transaction lines for ATO-scoped dashboard analysis.',
      'n is the number of CRS transaction lines represented by each compact row.',
    ],
    unitNote: 'Monetary values are USD millions, constant 2024.',
    grain: 'Compact aggregate rows keyed by year, donor, agency, recipient, recipient scope, ATO recipient group/subgroup, source broad region, transport mode, detailed mode, finance flow, CRS purpose, and sustainability tag set.',
    scopeNote: 'Covers ATO economies and Asia regional recipients represented in the dashboard CRS transport finance dataset.',
    caveats: [
      'n counts CRS transaction lines, not unique infrastructure projects.',
      'Sustainability and UN Decade focus tags are analytical markers and may not be official OECD CRS classifications.',
      'Tagged rows can appear under multiple tag groupings.',
    ],
    dimensions: CRS_DIMENSIONS,
    dimensionCatalog: CRS_DIMENSION_CATALOG,
    metricCatalog: CRS_METRIC_CATALOG,
    defaultMetric: 'c',
    tagFields: CRS_TAG_FIELDS,
    tags: CRS_TAG_LABELS,
    aliases: CRS_ALIASES,
    planningRules: [
      'When the user says countries/economies only, exclude regional recipients with filters.scope = ["economy"].',
      'When the user says regional recipients only, use filters.scope = ["regional"].',
      'For CRS transport finance, use recipient_ato_group for region-level questions and recipient_ato_subgroup for subregion-level questions. Use region only when the user explicitly asks for the source broad/OECD region.',
    ],
    examples: [
      {
        question: 'Which countries received the bulk of commitments during 2015-2024, excluding regional recipients?',
        plan: { dataset: 'crs_transport', kind: 'concentration', metric: 'c', groupBy: ['recipient'], filters: { scope: ['economy'], yearMin: 2015, yearMax: 2024 }, limit: 25, sort: 'desc', threshold: 80 },
      },
      {
        question: 'How did transport mode commitments change after 2015?',
        plan: { dataset: 'crs_transport', kind: 'period_comparison', metric: 'c', groupBy: ['mode'], filters: {}, limit: 10, sort: 'desc', splitYear: 2015, threshold: null },
      },
    ],
  }, inputRows);
}

async function buildThemeDataset(generatedAt) {
  const recordsByTheme = JSON.parse(await readFile(THEME_RECORDS_FILE, 'utf8'));
  const tagSet = new Set();
  const inputRows = [];

  for (const [themeId, records] of Object.entries(recordsByTheme)) {
    const theme = THEME_LABELS[themeId] || themeId;
    for (const record of records) {
      const tags = Array.isArray(record.tags) ? record.tags.map(clean).filter((tag) => tag !== 'Unknown') : [];
      tags.forEach((tag) => tagSet.add(tag));
      inputRows.push({
        y: record.year,
        theme,
        donor: record.donor,
        recipient: record.recipient,
        mode: record.mode,
        flow: record.flow,
        tags,
        c: num(record.commitment_defl),
        d: num(record.disbursement_defl),
        n: 1,
      });
    }
  }

  const tagFields = [...tagSet].sort((a, b) => a.localeCompare(b));
  const tagLabels = Object.fromEntries(tagFields.map((tag) => [tag, tag]));

  return makeEncodedMart({
    id: 'theme_transport',
    title: 'Bespoke transport themes',
    martFile: 'analyst-theme-mart.json',
    generatedAt,
    source: 'public/data/theme-records.json',
    notes: [
      'Values are USD millions, constant 2024, using deflated CRS amounts when available.',
      'Rows are records tagged for bespoke dashboard themes: E-Mobility, Active Transport, and Urban Transport.',
      'A record can appear in more than one theme; cross-theme totals can double count overlapping records.',
    ],
    unitNote: 'Monetary values are USD millions, constant 2024.',
    grain: 'Compact aggregate rows keyed by year, bespoke theme, donor, recipient, transport mode, finance flow, and subtheme tag set.',
    scopeNote: 'Covers project records tagged for the Themes page.',
    caveats: [
      'Theme tags are analytical and indicative rather than official OECD CRS classifications.',
      'Cross-theme totals can double count records that belong to multiple bespoke themes.',
      'n counts tagged records within the theme dataset, not unique infrastructure projects.',
    ],
    dimensions: THEME_DIMENSIONS,
    dimensionCatalog: THEME_DIMENSION_CATALOG,
    metricCatalog: CRS_METRIC_CATALOG,
    defaultMetric: 'c',
    tagFields,
    tags: tagLabels,
    aliases: THEME_ALIASES,
    examples: [
      {
        question: 'Which recipients received the most e-mobility commitments?',
        plan: { dataset: 'theme_transport', kind: 'aggregate', metric: 'c', groupBy: ['recipient'], filters: { theme: ['E-Mobility'] }, limit: 10, sort: 'desc', splitYear: null, threshold: null },
      },
      {
        question: 'How have active transport commitments changed over time?',
        plan: { dataset: 'theme_transport', kind: 'aggregate', metric: 'c', groupBy: ['y'], filters: { theme: ['Active Transport'] }, limit: 25, sort: 'desc', splitYear: null, threshold: null },
      },
    ],
  }, inputRows);
}

async function parseClimateRecords() {
  const text = await readFile(CLIMATE_TS_FILE, 'utf8');
  const marker = 'export const CLIMATE_FINANCE_RECORDS: ClimateFinanceRecord[] = ';
  const start = text.indexOf(marker);
  if (start < 0) throw new Error('Could not find CLIMATE_FINANCE_RECORDS in climateFinanceData.ts');
  const jsonStart = start + marker.length;
  const jsonEnd = text.indexOf('];', jsonStart);
  if (jsonEnd < 0) throw new Error('Could not parse CLIMATE_FINANCE_RECORDS array.');
  return JSON.parse(text.slice(jsonStart, jsonEnd + 1));
}

async function buildClimateDataset(generatedAt) {
  const records = await parseClimateRecords();
  const inputRows = records.map((record) => ({
    y: record.year,
    region: record.region,
    origin_status: record.originStatus,
    destination_status: record.destinationStatus,
    institution_type: record.institutionType,
    institution_subtype: record.institutionSubtype,
    domestic_international: record.domesticInternational,
    instrument: record.instrument,
    use: record.use,
    sector: record.sector,
    sub_sector: record.subSector,
    tags: [],
    v: num(record.value),
    n: 1,
  }));

  return makeEncodedMart({
    id: 'climate_finance',
    title: 'CPI climate finance',
    martFile: 'analyst-climate-mart.json',
    generatedAt,
    source: 'src/app/data/climateFinanceData.ts',
    notes: [
      'Values are USD billions from the Climate Policy Initiative Global Landscape of Climate Finance 2025 dataset.',
      'Rows are filtered to destination regions in Central Asia & Eastern Europe, East Asia & Pacific, and South Asia.',
      'This dataset is not the OECD CRS transport finance dataset.',
    ],
    unitNote: 'Monetary values are USD billions.',
    grain: 'Compact aggregate rows keyed by year, destination region, origin status, destination status, institution type/subtype, domestic/international classification, instrument, climate objective, sector, and sub-sector.',
    scopeNote: 'Covers CPI climate finance flows deployed in selected Asia destination regions.',
    caveats: [
      'This is CPI climate finance data, not OECD CRS transport development finance.',
      'Values are USD billions and should not be mixed directly with CRS USD millions without conversion and methodological caution.',
      'Rows are not project-level CRS transaction lines.',
    ],
    dimensions: CLIMATE_DIMENSIONS,
    dimensionCatalog: CLIMATE_DIMENSION_CATALOG,
    metricCatalog: CLIMATE_METRIC_CATALOG,
    defaultMetric: 'v',
    tagFields: [],
    tags: {},
    aliases: CLIMATE_ALIASES,
    examples: [
      {
        question: 'Which climate finance sectors are largest in Asia?',
        plan: { dataset: 'climate_finance', kind: 'aggregate', metric: 'v', groupBy: ['sector'], filters: {}, limit: 10, sort: 'desc', splitYear: null, threshold: null },
      },
      {
        question: 'How did transport climate finance change from 2017 to 2023?',
        plan: { dataset: 'climate_finance', kind: 'aggregate', metric: 'v', groupBy: ['y'], filters: { sector: ['Transport'], yearMin: 2017, yearMax: 2023 }, limit: 25, sort: 'desc', splitYear: null, threshold: null },
      },
    ],
  }, inputRows);
}

async function writeDataset({ mart, schema }) {
  await writeFile(path.join(OUT_DIR, schema.mart_file), JSON.stringify(mart));
  const bytes = Buffer.byteLength(JSON.stringify(mart), 'utf8');
  console.log(`Wrote public\\data\\${schema.mart_file} (${mart.coverage.compact_rows.toLocaleString()} compact rows, ${(bytes / 1024 / 1024).toFixed(2)} MB)`);
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true });
  const generatedAt = new Date().toISOString();
  const datasets = [
    await buildCrsDataset(generatedAt),
    await buildThemeDataset(generatedAt),
    await buildClimateDataset(generatedAt),
  ];

  for (const dataset of datasets) await writeDataset(dataset);

  const schemaEnvelope = {
    version: 2,
    generated_at: generatedAt,
    default_dataset: 'crs_transport',
    dataset_order: datasets.map(({ schema }) => schema.dataset.id),
    datasets: Object.fromEntries(datasets.map(({ schema }) => [schema.dataset.id, schema])),
    routing_guidance: [
      'Use crs_transport for Regional Overview, Donor Profile, Recipient Profile, and UN Decade CRS focus-area questions.',
      'Use theme_transport for bespoke Themes page questions about E-Mobility, Active Transport, Urban Transport, or their subtheme tags.',
      'Use climate_finance for Climate Finance page questions, CPI climate finance, actors, instruments, mitigation/adaptation, sectors, and sub-sectors.',
    ],
  };

  await writeFile(SCHEMA_FILE, JSON.stringify(schemaEnvelope));
  const schemaBytes = Buffer.byteLength(JSON.stringify(schemaEnvelope), 'utf8');
  console.log(`Wrote public\\data\\analyst-schema.json (${(schemaBytes / 1024).toFixed(1)} KB, ${datasets.length} datasets)`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
