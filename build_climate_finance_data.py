import csv
import json
from collections import defaultdict
from pathlib import Path


ROOT = Path(__file__).resolve().parent
SOURCE_CSV = ROOT.parent / "glcf_data_17_23_m2025.csv"
OUT_TS = ROOT / "src" / "app" / "data" / "climateFinanceData.ts"

ASIA_REGIONS = [
    "Central Asia & Eastern Europe",
    "East Asia & Pacific",
    "South Asia",
]


def clean(value, fallback="Unknown"):
    text = str(value or "").strip()
    return text or fallback


def parse_int(value):
    try:
        return int(float(value or 0))
    except ValueError:
        return 0


def parse_float(value):
    try:
        return float(value or 0)
    except ValueError:
        return 0.0


def option_order(records, key):
    totals = defaultdict(float)
    for record in records:
        totals[record[key]] += record["value"]
    return [
        label
        for label, _ in sorted(
            totals.items(),
            key=lambda item: (-item[1], item[0]),
        )
    ]


def js(value, indent=None):
    return json.dumps(value, ensure_ascii=True, indent=indent)


def main():
    if not SOURCE_CSV.exists():
        raise FileNotFoundError(f"Missing source CSV: {SOURCE_CSV}")

    records = []
    with SOURCE_CSV.open("r", encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        for row in reader:
            region = clean(row.get("Region_Destination"))
            if region not in ASIA_REGIONS:
                continue
            records.append(
                {
                    "year": parse_int(row.get("Year")),
                    "region": region,
                    "originStatus": clean(row.get("Development_Status_Origin")),
                    "destinationStatus": clean(row.get("Development_Status_Destination")),
                    "institutionType": clean(row.get("Institution_Type_Layer1")),
                    "institutionSubtype": clean(row.get("Institution_Type_Layer2")),
                    "domesticInternational": clean(row.get("Domestic_International")),
                    "instrument": clean(row.get("Instrument")),
                    "use": clean(row.get("Use")),
                    "sector": clean(row.get("Sector")),
                    "subSector": clean(row.get("Sub_Sector")),
                    "value": round(parse_float(row.get("Value")), 5),
                }
            )

    records.sort(
        key=lambda item: (
            item["year"],
            ASIA_REGIONS.index(item["region"]),
            item["sector"],
            item["subSector"],
            item["institutionType"],
            item["instrument"],
            item["use"],
        )
    )

    years = [record["year"] for record in records if record["year"]]
    total_value = round(sum(record["value"] for record in records), 5)
    by_region = defaultdict(float)
    by_year = defaultdict(float)
    for record in records:
        by_region[record["region"]] += record["value"]
        by_year[record["year"]] += record["value"]

    options = {
        "regions": ASIA_REGIONS,
        "sectors": option_order(records, "sector"),
        "subSectors": option_order(records, "subSector"),
        "uses": option_order(records, "use"),
        "institutionTypes": option_order(records, "institutionType"),
        "institutionSubtypes": option_order(records, "institutionSubtype"),
        "domesticInternational": option_order(records, "domesticInternational"),
        "instruments": option_order(records, "instrument"),
        "originStatuses": option_order(records, "originStatus"),
        "destinationStatuses": option_order(records, "destinationStatus"),
    }

    content = f"""// Auto-generated from glcf_data_17_23_m2025.csv
// Do not edit manually. Rebuild with build_climate_finance_data.py.

export type ClimateFinanceRegion = {' | '.join(js(region) for region in ASIA_REGIONS)};

export interface ClimateFinanceRecord {{
  year: number;
  region: ClimateFinanceRegion;
  originStatus: string;
  destinationStatus: string;
  institutionType: string;
  institutionSubtype: string;
  domesticInternational: string;
  instrument: string;
  use: string;
  sector: string;
  subSector: string;
  value: number;
}}

export const CLIMATE_FINANCE_YEAR_MIN = {min(years) if years else 2017};
export const CLIMATE_FINANCE_YEAR_MAX = {max(years) if years else 2023};
export const CLIMATE_FINANCE_VALUE_UNIT = 'USD billions';
export const CLIMATE_FINANCE_SOURCE_NOTE = 'Climate Policy Initiative Global Landscape of Climate Finance 2025 dataset. Values are USD billions; rows are filtered to destination regions in Central Asia & Eastern Europe, East Asia & Pacific, and South Asia.';

export const CLIMATE_FINANCE_STATS = {js({
        "recordCount": len(records),
        "totalValue": total_value,
        "regionTotals": {region: round(by_region[region], 5) for region in ASIA_REGIONS},
        "yearTotals": {str(year): round(by_year[year], 5) for year in sorted(by_year)},
    }, indent=2)} as const;

export const CLIMATE_FINANCE_OPTIONS = {js(options, indent=2)} as const;

export const CLIMATE_FINANCE_RECORDS: ClimateFinanceRecord[] = {js(records)};

export const climateFinanceFmt = {{
  usdB(value: number): string {{
    if (!Number.isFinite(value)) return '-';
    const abs = Math.abs(value);
    if (abs >= 1000) return `$${{(value / 1000).toFixed(2)}}T`;
    if (abs >= 100) return `$${{value.toFixed(0)}}B`;
    if (abs >= 10) return `$${{value.toFixed(1)}}B`;
    if (abs >= 1) return `$${{value.toFixed(2)}}B`;
    return `$${{(value * 1000).toFixed(0)}}M`;
  }},
  num(value: number): string {{
    return value.toLocaleString();
  }},
  pct(value: number): string {{
    if (!Number.isFinite(value)) return '-';
    return `${{value.toFixed(1)}}%`;
  }},
}};
"""

    OUT_TS.write_text(content, encoding="utf-8")
    print(f"Wrote {OUT_TS} with {len(records):,} Asia climate finance rows")


if __name__ == "__main__":
    main()
