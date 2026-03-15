"""
NBI Data Processing Pipeline
Bridge Collapse Risk Dashboard
================================
Processes National Bridge Inventory (FHWA 2023) to calculate composite risk scores.
"""

import os, glob, json, warnings
import numpy as np
import pandas as pd

warnings.filterwarnings("ignore")

RAW_DIR  = "../data/raw"
PROC_DIR = "../data/processed"
WEB_DIR  = "../web/data"
os.makedirs(PROC_DIR, exist_ok=True)
os.makedirs(WEB_DIR,  exist_ok=True)

# ── 1. Load all state files ─────────────────────────────────────────────────
print("Loading NBI state files...")
files = glob.glob(f"{RAW_DIR}/*.txt")
dfs = []
for f in sorted(files):
    try:
        df = pd.read_csv(f, low_memory=False)
        dfs.append(df)
    except Exception as e:
        print(f"  Skip {os.path.basename(f)}: {e}")

raw = pd.concat(dfs, ignore_index=True)
print(f"  Loaded {len(raw):,} total bridge records from {len(dfs)} files")

# ── 2. Select & clean key columns ───────────────────────────────────────────
cols = {
    "STATE_CODE_001":         "state_code",
    "COUNTY_CODE_003":        "county_code",
    "STRUCTURE_NUMBER_008":   "bridge_id",
    "FEATURES_DESC_006A":     "feature_carried",
    "FACILITY_CARRIED_007":   "facility_carried",
    "LOCATION_009":           "location",
    "LAT_016":                "lat_raw",
    "LONG_017":               "lon_raw",
    "YEAR_BUILT_027":         "year_built",
    "ADT_029":                "adt",
    "DETOUR_KILOS_019":       "detour_km",
    "DECK_COND_058":          "deck_cond",
    "SUPERSTRUCTURE_COND_059":"super_cond",
    "SUBSTRUCTURE_COND_060":  "sub_cond",
    "CULVERT_COND_062":       "culvert_cond",
    "STRUCTURAL_EVAL_067":    "structural_eval",
    "BRIDGE_CONDITION":       "bridge_condition",
    "LOWEST_RATING":          "lowest_rating",
    "STRUCTURE_LEN_MT_049":   "length_m",
    "DECK_WIDTH_MT_052":      "deck_width_m",
    "DECK_AREA":              "deck_area_sqm",
    "OPEN_CLOSED_POSTED_041": "status",
    "YEAR_RECONSTRUCTED_106": "year_reconstructed",
    "PERCENT_ADT_TRUCK_109":  "pct_truck",
    "SCOUR_CRITICAL_113":     "scour_critical",
    "STRUCTURE_KIND_043A":    "structure_kind",
    "STRUCTURE_TYPE_043B":    "structure_type",
}

df = raw[list(cols.keys())].rename(columns=cols).copy()

# ── 3. Convert lat/lon (NBI stores as DDMMSSN format) ───────────────────────
def nbi_to_dd(val):
    """Convert NBI lat/lon integer (DDMMSS.S) to decimal degrees."""
    try:
        v = float(val)
        if v <= 0:
            return np.nan
        dd  = int(v / 1000000)
        mm  = int((v % 1000000) / 10000)
        ss  = (v % 10000) / 100
        return dd + mm / 60 + ss / 3600
    except:
        return np.nan

print("Converting coordinates...")
df["lat"] = df["lat_raw"].apply(nbi_to_dd)
df["lon"] = df["lon_raw"].apply(lambda v: -abs(nbi_to_dd(v)) if nbi_to_dd(v) else np.nan)

# ── 4. Filter valid records ──────────────────────────────────────────────────
n0 = len(df)
df = df.dropna(subset=["lat", "lon"])
df = df[(df["lat"] > 17) & (df["lat"] < 72)]
df = df[(df["lon"] > -180) & (df["lon"] < -60)]
df = df[df["status"] != "K"]  # remove demolished bridges
print(f"  After coord filter: {len(df):,} (dropped {n0-len(df):,})")

# ── 5. Clean numeric fields ──────────────────────────────────────────────────
for col in ["deck_cond", "super_cond", "sub_cond", "culvert_cond", "structural_eval"]:
    df[col] = pd.to_numeric(df[col], errors="coerce")

df["adt"]        = pd.to_numeric(df["adt"],        errors="coerce").fillna(0)
df["detour_km"]  = pd.to_numeric(df["detour_km"],  errors="coerce").fillna(0)
df["year_built"] = pd.to_numeric(df["year_built"], errors="coerce")
df["pct_truck"]  = pd.to_numeric(df["pct_truck"],  errors="coerce").fillna(0)
df["scour_critical"] = pd.to_numeric(df["scour_critical"], errors="coerce").fillna(0)

# ── 6. Derived fields ────────────────────────────────────────────────────────
CURRENT_YEAR = 2023

df["age"] = CURRENT_YEAR - df["year_built"].fillna(CURRENT_YEAR - 40)
df["age"] = df["age"].clip(0, 200)

# Min structural condition (deck/super/sub or culvert for culverts)
df["min_cond"] = df[["deck_cond", "super_cond", "sub_cond"]].min(axis=1)
# For pure culverts, use culvert rating if structural ratings are NaN
culvert_mask = df["min_cond"].isna() & df["culvert_cond"].notna()
df.loc[culvert_mask, "min_cond"] = df.loc[culvert_mask, "culvert_cond"]

# Flag poor condition (FHWA: rating ≤ 4 = poor)
df["is_poor"]     = (df["min_cond"] <= 4).astype(int)
df["is_critical"] = (df["min_cond"] <= 2).astype(int)

# ── 7. Composite Risk Score ──────────────────────────────────────────────────
# Weights: Structural 40%, Traffic 20%, Age 15%, Detour 10%, Hazard 15%

def minmax(s, clip_upper=None):
    """0-1 normalization, higher = more risk."""
    if clip_upper:
        s = s.clip(upper=clip_upper)
    mn, mx = s.min(), s.max()
    if mx == mn:
        return pd.Series(0.0, index=s.index)
    return (s - mn) / (mx - mn)

# Structural: invert condition (lower rating = higher risk)
# If min_cond is NaN, assume moderate risk (5)
cond_filled = df["min_cond"].fillna(5)
df["score_structural"] = minmax(9 - cond_filled)  # 9-rating so higher=worse

# Traffic exposure: normalized ADT
df["score_traffic"] = minmax(df["adt"], clip_upper=df["adt"].quantile(0.99))

# Age factor
df["score_age"] = minmax(df["age"], clip_upper=150)

# Detour impact (km)
df["score_detour"] = minmax(df["detour_km"], clip_upper=df["detour_km"].quantile(0.99))

# Hazard proxy: scour critical (0-9, lower=more scour vulnerable)
# Scour code 3,4,5 = scour critical; U = unknown
scour_risk = df["scour_critical"].apply(
    lambda v: 1.0 if v in [3, 4, 5] else (0.5 if v in [0, 6, 7] else 0.2)
)
df["score_hazard"] = scour_risk

# Composite
df["risk_score"] = (
    0.40 * df["score_structural"] +
    0.20 * df["score_traffic"]    +
    0.15 * df["score_age"]        +
    0.10 * df["score_detour"]     +
    0.15 * df["score_hazard"]
).round(4)

# ── 8. Risk Tier Classification ──────────────────────────────────────────────
p95 = df["risk_score"].quantile(0.95)
p85 = df["risk_score"].quantile(0.85)
p70 = df["risk_score"].quantile(0.70)
p40 = df["risk_score"].quantile(0.40)

def risk_tier(s):
    if s >= p95: return "Critical"
    if s >= p85: return "High"
    if s >= p70: return "Elevated"
    if s >= p40: return "Moderate"
    return "Low"

df["risk_tier"] = df["risk_score"].apply(risk_tier)

tier_counts = df["risk_tier"].value_counts()
print("\nRisk Tier Distribution:")
for tier in ["Critical", "High", "Elevated", "Moderate", "Low"]:
    n = tier_counts.get(tier, 0)
    print(f"  {tier:10s}: {n:>7,}  ({n/len(df)*100:.1f}%)")

# ── 9. State name lookup ─────────────────────────────────────────────────────
STATE_MAP = {
    1:"AL",2:"AK",4:"AZ",5:"AR",6:"CA",8:"CO",9:"CT",10:"DE",11:"DC",
    12:"FL",13:"GA",15:"HI",16:"ID",17:"IL",18:"IN",19:"IA",20:"KS",
    21:"KY",22:"LA",23:"ME",24:"MD",25:"MA",26:"MI",27:"MN",28:"MS",
    29:"MO",30:"MT",31:"NE",32:"NV",33:"NH",34:"NJ",35:"NM",36:"NY",
    37:"NC",38:"ND",39:"OH",40:"OK",41:"OR",42:"PA",44:"RI",45:"SC",
    46:"SD",47:"TN",48:"TX",49:"UT",50:"VT",51:"VA",53:"WA",54:"WV",
    55:"WI",56:"WY",66:"GU",72:"PR",78:"VI"
}
df["state_abbr"] = df["state_code"].map(STATE_MAP).fillna("??")

# ── 10. Save full processed CSV ──────────────────────────────────────────────
output_cols = [
    "bridge_id", "state_code", "state_abbr", "county_code",
    "lat", "lon", "year_built", "age",
    "feature_carried", "facility_carried", "location",
    "deck_cond", "super_cond", "sub_cond", "min_cond",
    "adt", "detour_km", "pct_truck", "scour_critical",
    "structural_eval", "bridge_condition", "status",
    "is_poor", "is_critical",
    "score_structural", "score_traffic", "score_age",
    "score_detour", "score_hazard", "risk_score", "risk_tier",
    "length_m", "deck_area_sqm"
]
output_cols = [c for c in output_cols if c in df.columns]
df_out = df[output_cols].copy()
df_out.to_csv(f"{PROC_DIR}/bridges_national.csv", index=False)
print(f"\nSaved {len(df_out):,} bridges to bridges_national.csv")

# ── 11. County-level summary ─────────────────────────────────────────────────
print("Building county summary...")
county_grp = df.groupby(["state_code", "state_abbr", "county_code"]).agg(
    total_bridges  = ("bridge_id",    "count"),
    poor_bridges   = ("is_poor",      "sum"),
    critical_bridges = ("is_critical","sum"),
    mean_risk      = ("risk_score",   "mean"),
    max_risk       = ("risk_score",   "max"),
    mean_cond      = ("min_cond",     "mean"),
    total_adt      = ("adt",          "sum"),
).reset_index()
county_grp["pct_poor"] = (county_grp["poor_bridges"] / county_grp["total_bridges"] * 100).round(1)
county_grp["mean_risk"] = county_grp["mean_risk"].round(4)
county_grp["max_risk"]  = county_grp["max_risk"].round(4)
county_grp["mean_cond"] = county_grp["mean_cond"].round(2)
county_grp.to_csv(f"{PROC_DIR}/county_summary.csv", index=False)
county_grp.to_json(f"{WEB_DIR}/county_summary.json", orient="records", indent=2)
print(f"  County summary: {len(county_grp):,} counties")

# ── 12. State-level summary ──────────────────────────────────────────────────
print("Building state summary...")
state_grp = df.groupby(["state_code", "state_abbr"]).agg(
    total_bridges    = ("bridge_id",    "count"),
    poor_bridges     = ("is_poor",      "sum"),
    critical_bridges = ("is_critical",  "sum"),
    mean_risk        = ("risk_score",   "mean"),
    mean_cond        = ("min_cond",     "mean"),
    total_adt        = ("adt",          "sum"),
).reset_index()
state_grp["pct_poor"]   = (state_grp["poor_bridges"]   / state_grp["total_bridges"] * 100).round(1)
state_grp["pct_critical"] = (state_grp["critical_bridges"] / state_grp["total_bridges"] * 100).round(1)
state_grp["mean_risk"]  = state_grp["mean_risk"].round(4)
state_grp["mean_cond"]  = state_grp["mean_cond"].round(2)
state_grp = state_grp.sort_values("poor_bridges", ascending=False)
state_grp.to_csv(f"{PROC_DIR}/state_summary.csv", index=False)
state_grp.to_json(f"{WEB_DIR}/state_summary.json", orient="records", indent=2)
print(f"  State summary: {len(state_grp)} states")

# ── 13. Web GeoJSON: Critical + High risk only (for map layer) ───────────────
print("Building web GeoJSON...")
tier_order = {"Critical": 0, "High": 1, "Elevated": 2, "Moderate": 3, "Low": 4}
df_web = df[df["risk_tier"].isin(["Critical", "High", "Elevated"])].copy()
df_web = df_web.sort_values("risk_score", ascending=False)

TIER_COLOR = {
    "Critical": "#d32f2f",
    "High":     "#f57c00",
    "Elevated": "#fbc02d",
    "Moderate": "#388e3c",
    "Low":      "#1976d2",
}

features = []
for _, row in df_web.iterrows():
    props = {
        "id":        str(row.get("bridge_id","")).strip(),
        "state":     row.get("state_abbr",""),
        "feature":   str(row.get("feature_carried","")).strip()[:60],
        "location":  str(row.get("location","")).strip()[:80],
        "yr_built":  int(row["year_built"]) if pd.notna(row.get("year_built")) else None,
        "age":       int(row["age"]) if pd.notna(row.get("age")) else None,
        "deck":      float(row["deck_cond"])  if pd.notna(row.get("deck_cond"))  else None,
        "super":     float(row["super_cond"]) if pd.notna(row.get("super_cond")) else None,
        "sub":       float(row["sub_cond"])   if pd.notna(row.get("sub_cond"))   else None,
        "min_cond":  float(row["min_cond"])   if pd.notna(row.get("min_cond"))   else None,
        "adt":       int(row["adt"])          if pd.notna(row.get("adt"))        else 0,
        "detour_km": float(row["detour_km"])  if pd.notna(row.get("detour_km")) else 0,
        "risk":      float(row["risk_score"]),
        "tier":      row["risk_tier"],
        "color":     TIER_COLOR[row["risk_tier"]],
        "cond_label": row.get("bridge_condition",""),
    }
    features.append({
        "type": "Feature",
        "geometry": {"type": "Point", "coordinates": [round(row["lon"], 5), round(row["lat"], 5)]},
        "properties": props
    })

geojson = {"type": "FeatureCollection", "features": features}
with open(f"{WEB_DIR}/bridges_risk.geojson", "w") as f:
    json.dump(geojson, f, separators=(",", ":"))

print(f"  Web GeoJSON: {len(features):,} bridges (Critical+High+Elevated)")

# ── 14. All bridges lightweight CSV (for search) ────────────────────────────
print("Building search CSV...")
search_cols = ["bridge_id", "state_abbr", "county_code", "lat", "lon",
               "risk_score", "risk_tier", "min_cond", "adt", "year_built",
               "feature_carried", "location"]
search_cols = [c for c in search_cols if c in df.columns]
df_search = df[search_cols].copy()
df_search["lat"] = df_search["lat"].round(5)
df_search["lon"] = df_search["lon"].round(5)
df_search["risk_score"] = df_search["risk_score"].round(3)
df_search.to_csv(f"{WEB_DIR}/bridges_search.csv", index=False)
print(f"  Search CSV: {len(df_search):,} bridges -> {os.path.getsize(WEB_DIR+'/bridges_search.csv')/1e6:.1f} MB")

print("\nDone!")
