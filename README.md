# US Bridge Collapse Risk Dashboard

**Live dashboard:** [kalchikee.github.io/bridge-collapse-risk](https://kalchikee.github.io/bridge-collapse-risk)

An interactive national dashboard visualizing structural risk for **617,597 US highway bridges** using real FHWA National Bridge Inventory (NBI) inspection data. Every bridge receives a composite risk score based on structural condition, traffic exposure, age, detour impact, and scour vulnerability.

![Dashboard Preview](docs/preview.png)

---

## What It Shows

- **National map** — 617K+ bridges color-coded by risk tier (Critical / High / Elevated / Moderate / Low)
- **State & county rankings** — sortable bar charts ranking jurisdictions by deficient bridge count, % poor condition, or mean risk score
- **Find bridges near you** — enter any US address or ZIP code and see all high-risk bridges within a configurable radius
- **Methodology** — full explanation of the composite risk score formula

---

## Data Source

| Dataset | Source | Year |
|---------|--------|------|
| National Bridge Inventory (NBI) | [FHWA](https://www.fhwa.dot.gov/bridge/nbi/ascii.cfm) | 2023 |

The NBI contains inspection records for every highway bridge in the US: condition ratings (0–9 scale), average daily traffic, detour length, year built, scour criticality, and more.

---

## Risk Score Methodology

Each bridge receives a **0–1 composite risk score** from five weighted factors:

| Factor | Weight | Metric |
|--------|--------|--------|
| Structural Condition | 40% | Inverse of lowest FHWA condition rating (deck/superstructure/substructure) |
| Traffic Exposure | 20% | Normalized Average Daily Traffic (ADT) |
| Age Factor | 15% | Normalized bridge age |
| Detour Impact | 10% | Normalized detour length (km) |
| Scour Vulnerability | 15% | FHWA scour criticality flag |

**Risk Tiers:**
- **Critical** — top 5% (≈30,900 bridges)
- **High** — 85th–95th percentile (≈61,700 bridges)
- **Elevated** — 70th–85th percentile (≈92,800 bridges)
- **Moderate** — 40th–70th percentile
- **Low** — bottom 40%

> **Note:** A poor condition rating does not mean a bridge is unsafe to cross. State DOTs post weight restrictions or close bridges with immediate hazards. This is a portfolio-level screening tool using public inspection data.

---

## Repository Structure

```
/
├── index.html                    # Main dashboard (GitHub Pages entry point)
├── web/
│   ├── css/style.css             # Dark-theme dashboard styles
│   ├── js/app.js                 # Leaflet map, D3 charts, search logic
│   └── data/
│       ├── bridges_top.csv       # Critical + High tier bridges (92K rows, 7 MB)
│       ├── bridges_elevated.csv  # Elevated tier bridges (93K rows, 7 MB)
│       ├── state_summary.json    # Aggregated stats per state
│       ├── county_summary.json   # Aggregated stats per county
│       └── top100_risk.json      # Top 100 highest-risk bridges
├── notebooks/
│   └── process_nbi.py            # Full data processing pipeline
├── data/
│   └── processed/                # Full 617K bridge CSV (gitignored, too large)
└── docs/
    └── methodology.md            # Extended methodology documentation
```

---

## Running the Data Pipeline

```bash
# Install dependencies
pip install pandas numpy requests

# Download NBI data and process (downloads ~200MB of raw state files)
cd notebooks
python process_nbi.py
```

The script downloads all 54 state NBI files from FHWA, calculates risk scores, and outputs the web-ready CSV files.

---

## Tech Stack

- **Leaflet.js** — interactive map with marker clustering
- **Leaflet.MarkerCluster** — performance clustering for 185K+ points
- **PapaParse** — fast client-side CSV parsing
- **D3.js** — bar charts for state/county rankings
- **Nominatim / OSM** — free geocoding for bridge search
- **GitHub Pages** — static file hosting, no backend required

---

## Key Findings

- **92,657** bridges rated Critical or High risk nationally
- **Pennsylvania** has the most structurally deficient bridges of any state
- Scour-critical bridges cluster heavily along major river corridors in the Midwest and Appalachian regions
- Rural counties show disproportionately high rates of poor-condition bridges relative to population

---

*Data: FHWA National Bridge Inventory 2023 | Dashboard by Ethan Kalchik*
