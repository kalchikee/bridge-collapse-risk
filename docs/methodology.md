# Methodology: US Bridge Collapse Risk Score

## Overview

This document describes the data processing pipeline and risk scoring methodology used in the Bridge Collapse Risk Dashboard. All code is available in `/notebooks/process_nbi.py`.

## Data Source

The **National Bridge Inventory (NBI)** is maintained by the Federal Highway Administration (FHWA) under the National Bridge Inspection Standards (NBIS). Every highway bridge longer than 20 feet (6.1 meters) must be inspected at least every 24 months and reported to the NBI. The dataset is updated annually and published as ASCII-delimited text files at [fhwa.dot.gov/bridge/nbi](https://www.fhwa.dot.gov/bridge/nbi/ascii.cfm).

The 2023 NBI contains **621,581 records** across 123 data fields. After removing records with missing or invalid coordinates and demolished bridges, **617,597 bridges** remain in the analysis.

## Key NBI Fields Used

| NBI Field | Code | Description |
|-----------|------|-------------|
| Deck Condition | 058 | Rating of the bridge deck (0–9) |
| Superstructure Condition | 059 | Rating of the superstructure (0–9) |
| Substructure Condition | 060 | Rating of the substructure (0–9) |
| Culvert Condition | 062 | Rating for culvert bridges (0–9) |
| Average Daily Traffic | 029 | Vehicle count per day |
| Detour Length | 019 | Length of detour if bridge closes (km) |
| Year Built | 027 | Year of original construction |
| Scour Critical | 113 | Scour criticality rating (0–9 + codes) |
| Open/Closed/Posted | 041 | Operational status |

### Condition Rating Scale (FHWA)
| Rating | Description |
|--------|-------------|
| 9 | Excellent |
| 8 | Very Good |
| 7 | Good |
| 6 | Satisfactory |
| 5 | Fair |
| 4 | Poor |
| 3 | Serious |
| 2 | Critical |
| 1 | "Imminent Failure" |
| 0 | Failed |

Bridges with a minimum rating ≤ 4 are classified as **poor condition** by FHWA.

## Composite Risk Score

The risk score is a weighted linear combination of five normalized sub-scores, each scaled 0–1 where 1 = maximum risk.

### 1. Structural Condition Score (40% weight)

```
structural_score = normalize(9 - min(deck, superstructure, substructure))
```

The minimum of the three component ratings (deck, superstructure, substructure) is inverted so that lower condition = higher risk score. For culvert bridges where deck/super/sub ratings are absent, the culvert condition rating is used.

### 2. Traffic Exposure Score (20% weight)

```
traffic_score = normalize(ADT, clip_upper=99th percentile of ADT)
```

Higher traffic volumes mean more people are exposed to risk if the bridge fails. ADT is clipped at the 99th percentile to prevent extreme outliers from distorting the normalization.

### 3. Age Factor Score (15% weight)

```
age = 2023 - year_built
age_score = normalize(age, clip_upper=150 years)
```

Older bridges are more likely to have material degradation, outdated design standards, and lower load ratings. Age is clipped at 150 years.

### 4. Detour Impact Score (10% weight)

```
detour_score = normalize(detour_km, clip_upper=99th percentile)
```

Longer detours represent greater community disruption and economic impact if the bridge must be closed. This captures the indirect risk to communities that depend on a bridge.

### 5. Scour Vulnerability Score (15% weight)

```
scour_score = 1.0  if scour_critical ∈ {3, 4, 5}   # Scour critical
            = 0.5  if scour_critical ∈ {0, 6, 7}   # Unknown or waterway N/A
            = 0.2  otherwise                          # Not scour critical
```

FHWA codes 3, 4, and 5 indicate bridges that are scour-critical — the foundation is vulnerable to undermining during flood events. This is a major failure mechanism for bridge collapses.

### Composite Formula

```
risk_score = 0.40 × structural_score
           + 0.20 × traffic_score
           + 0.15 × age_score
           + 0.10 × detour_score
           + 0.15 × scour_score
```

## Risk Tier Classification

Tiers are defined by percentile cutoffs in the national distribution:

| Tier | Percentile Range | Count | Share |
|------|-----------------|-------|-------|
| Critical | ≥ 95th | ~30,900 | 5.0% |
| High | 85th–95th | ~61,700 | 10.0% |
| Elevated | 70th–85th | ~92,800 | 15.0% |
| Moderate | 40th–70th | ~185,400 | 30.0% |
| Low | < 40th | ~246,700 | 39.9% |

## Limitations

1. **Inspection quality varies**: NBI inspection data quality depends on individual state DOT inspection programs. Some states have more conservative rating practices than others.

2. **Missing data**: ~0.6% of bridges were excluded due to missing or invalid coordinates. Some bridges have null condition ratings (particularly for non-applicable components).

3. **Scour proxy**: The scour vulnerability score is a coarse proxy. Bridge-level flood exposure varies significantly within counties and requires hydraulic modeling for precise assessment.

4. **No material data**: Material type (steel, concrete, timber) significantly affects deterioration rates but was not included to keep the formula interpretable.

5. **Point-in-time snapshot**: The 2023 NBI is a snapshot. Condition ratings change between inspection cycles.

6. **"Poor condition" ≠ "unsafe"**: A poor condition rating does not mean a bridge will collapse. State DOTs apply weight restrictions or close bridges with imminent safety concerns. Poor condition means the bridge needs repair or replacement.

## References

- FHWA (2023). *National Bridge Inventory ASCII Files*. https://www.fhwa.dot.gov/bridge/nbi/ascii.cfm
- FHWA (2019). *Recording and Coding Guide for the Structure Inventory and Appraisal of the Nation's Bridges*. FHWA-PD-96-001.
- FHWA (2012). *Evaluating Scour at Bridges, 5th Ed.* HEC-18.
