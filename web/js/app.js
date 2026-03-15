/* ============================================================
   Bridge Collapse Risk Dashboard — app.js
   FHWA National Bridge Inventory 2023 | 617,597 bridges
   ============================================================ */

"use strict";

// ── Tier config ──────────────────────────────────────────────────────────────
const TIER_COLOR = {
  Critical: "#d32f2f",
  High:     "#f57c00",
  Elevated: "#fbc02d",
};
const TIER_RADIUS = { Critical: 7, High: 5, Elevated: 4 };

// ── Basemap layers ───────────────────────────────────────────────────────────
const BASEMAPS = {
  "carto-dark": L.tileLayer(
    "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png",
    { attribution: "&copy; CartoDB &copy; OSM", maxZoom: 19 }
  ),
  "carto-light": L.tileLayer(
    "https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png",
    { attribution: "&copy; CartoDB &copy; OSM", maxZoom: 19 }
  ),
  "osm": L.tileLayer(
    "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
    { attribution: "&copy; OpenStreetMap contributors", maxZoom: 19 }
  ),
};

// ── State ────────────────────────────────────────────────────────────────────
let map, currentBasemap;
let allBridges = [];      // all loaded rows from CSV
let layerGroups = {};     // tier -> L.MarkerClusterGroup
let stateData = [];
let countyData = [];

// ── Init map ─────────────────────────────────────────────────────────────────
function initMap() {
  map = L.map("map", {
    center: [39.5, -98.35],
    zoom: 4,
    zoomControl: true,
    preferCanvas: true,
  });

  currentBasemap = BASEMAPS["carto-dark"];
  currentBasemap.addTo(map);

  document.getElementById("basemap-select").addEventListener("change", e => {
    map.removeLayer(currentBasemap);
    currentBasemap = BASEMAPS[e.target.value];
    currentBasemap.addTo(map);
  });
}

// ── Circle marker factory ─────────────────────────────────────────────────────
function makeMarker(row) {
  const tier  = row.tier === "4" ? "Critical" : row.tier === "3" ? "High" : "Elevated";
  const color = TIER_COLOR[tier];
  const r     = TIER_RADIUS[tier];

  const marker = L.circleMarker([+row.lat, +row.lon], {
    radius: r,
    fillColor: color,
    color: "rgba(0,0,0,0.4)",
    weight: 0.5,
    fillOpacity: 0.85,
    interactive: true,
  });

  const condLabel = row.cond ? `${(+row.cond).toFixed(1)}/9` : "N/A";
  const risk      = row.risk ? (+row.risk * 100).toFixed(1) : "N/A";
  const yrBuilt   = row.yr && +row.yr > 0 ? row.yr : "Unknown";
  const adtFmt    = row.adt ? (+row.adt).toLocaleString() : "0";

  marker.bindPopup(`
    <div style="min-width:230px">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
        <span style="font-weight:700;font-size:14px">${row.name || "Bridge"}</span>
        <span style="background:${color};color:${tier==="Elevated"?"#000":"#fff"};padding:2px 8px;border-radius:3px;font-size:11px;font-weight:700">${tier}</span>
      </div>
      <table style="width:100%;font-size:12px;border-collapse:collapse">
        <tr><td style="color:#8b949e;padding:2px 4px 2px 0">Bridge ID</td><td style="font-weight:600">${row.id || "—"}</td></tr>
        <tr><td style="color:#8b949e;padding:2px 4px 2px 0">State</td><td>${row.state || "—"}</td></tr>
        <tr><td style="color:#8b949e;padding:2px 4px 2px 0">Year Built</td><td>${yrBuilt}</td></tr>
        <tr><td style="color:#8b949e;padding:2px 4px 2px 0">Min Condition</td><td style="font-weight:600;color:${color}">${condLabel}</td></tr>
        <tr><td style="color:#8b949e;padding:2px 4px 2px 0">Risk Score</td><td style="font-weight:700;color:${color}">${risk}%</td></tr>
        <tr><td style="color:#8b949e;padding:2px 4px 2px 0">Daily Traffic</td><td>${adtFmt} vehicles</td></tr>
      </table>
    </div>
  `);

  marker.on("click", () => showBridgeDetail(row, tier, color));
  return marker;
}

// ── Show detail sidebar ──────────────────────────────────────────────────────
function showBridgeDetail(row, tier, color) {
  const el = document.getElementById("bridge-detail");
  const content = document.getElementById("detail-content");
  el.style.display = "block";

  const risk    = row.risk ? (+row.risk * 100).toFixed(1) : "N/A";
  const yrBuilt = row.yr && +row.yr > 0 ? row.yr : "Unknown";
  const age     = yrBuilt !== "Unknown" ? `${2023 - +yrBuilt} yrs` : "—";

  content.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
      <div class="detail-risk" style="color:${color}">${risk}%</div>
      <span style="background:${color};color:${tier==="Elevated"?"#000":"#fff"};padding:2px 8px;border-radius:3px;font-size:11px;font-weight:700">${tier}</span>
    </div>
    <div style="font-size:13px;font-weight:600;margin-bottom:8px">${row.name || row.id || "Bridge"}</div>
    <div class="detail-row"><span>State</span><strong>${row.state || "—"}</strong></div>
    <div class="detail-row"><span>Year Built</span><strong>${yrBuilt} (${age})</strong></div>
    <div class="detail-row"><span>Min Condition</span><strong style="color:${color}">${row.cond ? (+row.cond).toFixed(1) : "—"}/9</strong></div>
    <div class="detail-row"><span>Daily Traffic</span><strong>${row.adt ? (+row.adt).toLocaleString() : "0"}</strong></div>
    <div class="detail-row"><span>Bridge ID</span><strong>${row.id || "—"}</strong></div>
  `;
}

// ── Load bridge CSV and render ────────────────────────────────────────────────
function loadBridges() {
  const setStatus = (msg, done = false) => {
    const el = document.getElementById("load-status");
    document.getElementById("load-msg").textContent = msg;
    if (done) el.classList.add("done");
  };

  // Create cluster groups per tier
  const tierKeys = ["Critical", "High", "Elevated"];
  tierKeys.forEach(t => {
    layerGroups[t] = L.markerClusterGroup({
      maxClusterRadius: 40,
      showCoverageOnHover: false,
      zoomToBoundsOnClick: true,
      iconCreateFunction: count => {
        const color = TIER_COLOR[t];
        const n = count.getChildCount();
        const size = n > 1000 ? 40 : n > 100 ? 32 : 24;
        return L.divIcon({
          html: `<div style="background:${color};color:#fff;border-radius:50%;width:${size}px;height:${size}px;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:700;opacity:0.9">${n > 999 ? Math.round(n/1000)+"k" : n}</div>`,
          className: "",
          iconSize: [size, size],
          iconAnchor: [size/2, size/2],
        });
      },
    });
  });

  setStatus("Loading Critical & High risk bridges...");

  Papa.parse("web/data/bridges_top.csv", {
    download: true,
    header: true,
    skipEmptyLines: true,
    complete: result => {
      const rows = result.data;
      allBridges = rows;

      let critCount = 0, highCount = 0;
      const cMarkers = [], hMarkers = [];

      rows.forEach(row => {
        const t = +row.tier;
        if (t === 4) { cMarkers.push(makeMarker(row)); critCount++; }
        else if (t === 3) { hMarkers.push(makeMarker(row)); highCount++; }
      });

      layerGroups["Critical"].addLayers(cMarkers);
      layerGroups["High"].addLayers(hMarkers);
      layerGroups["Critical"].addTo(map);
      layerGroups["High"].addTo(map);

      document.getElementById("cnt-critical").textContent = `(${critCount.toLocaleString()})`;
      document.getElementById("cnt-high").textContent     = `(${highCount.toLocaleString()})`;

      // Populate state filter
      const states = [...new Set(rows.map(r => r.state).filter(Boolean))].sort();
      const sel = document.getElementById("state-filter");
      states.forEach(s => {
        const opt = document.createElement("option");
        opt.value = s; opt.textContent = s;
        sel.appendChild(opt);
      });

      setStatus(`Loaded ${rows.length.toLocaleString()} bridges`, true);
      loadElevated();
    },
    error: err => setStatus("Error loading data"),
  });
}

// ── Load Elevated tier (secondary) ──────────────────────────────────────────
function loadElevated() {
  Papa.parse("web/data/bridges_elevated.csv", {
    download: true,
    header: true,
    skipEmptyLines: true,
    complete: result => {
      const rows = result.data;
      const eMarkers = rows.map(row => {
        const color = TIER_COLOR["Elevated"];
        const marker = L.circleMarker([+row.lat, +row.lon], {
          radius: 3,
          fillColor: color,
          color: "rgba(0,0,0,0.3)",
          weight: 0.5,
          fillOpacity: 0.75,
          interactive: true,
        });
        marker.bindPopup(`
          <div style="min-width:200px">
            <div style="font-weight:700;margin-bottom:6px">${row.name || "Bridge"} <span style="background:#fbc02d;color:#000;padding:1px 6px;border-radius:3px;font-size:11px">Elevated</span></div>
            <div style="font-size:12px;color:#8b949e">State: ${row.state} &nbsp; Year: ${row.yr || "?"}</div>
            <div style="font-size:12px;color:#8b949e">Condition: ${row.cond || "—"}/9 &nbsp; ADT: ${row.adt ? (+row.adt).toLocaleString() : "0"}</div>
            <div style="font-size:13px;font-weight:700;color:#fbc02d;margin-top:4px">Risk: ${(+row.risk * 100).toFixed(1)}%</div>
          </div>
        `);
        return marker;
      });

      layerGroups["Elevated"].addLayers(eMarkers);
      document.getElementById("cnt-elevated").textContent = `(${rows.length.toLocaleString()})`;

      // Add all to allBridges for search
      rows.forEach(r => { r.tier = "2"; allBridges.push(r); });
    },
  });
}

// ── Tier checkboxes ───────────────────────────────────────────────────────────
function initFilters() {
  ["critical", "high", "elevated"].forEach(t => {
    const tier = t.charAt(0).toUpperCase() + t.slice(1);
    document.getElementById(`chk-${t}`).addEventListener("change", e => {
      if (e.target.checked) layerGroups[tier].addTo(map);
      else map.removeLayer(layerGroups[tier]);
    });
  });

  document.getElementById("state-filter").addEventListener("change", e => {
    const state = e.target.value;
    if (!state) {
      map.setView([39.5, -98.35], 4);
      return;
    }
    // Zoom to state bounds (approximate)
    const stateRows = allBridges.filter(r => r.state === state);
    if (!stateRows.length) return;
    const lats = stateRows.map(r => +r.lat).filter(Boolean);
    const lons = stateRows.map(r => +r.lon).filter(Boolean);
    const minLat = Math.min(...lats), maxLat = Math.max(...lats);
    const minLon = Math.min(...lons), maxLon = Math.max(...lons);
    map.fitBounds([[minLat, minLon], [maxLat, maxLon]], { padding: [30, 30] });
  });
}

// ── Rankings chart ────────────────────────────────────────────────────────────
function renderRankings() {
  const metric   = document.getElementById("rank-metric").value;
  const view     = document.getElementById("rank-view").value;
  const container = document.getElementById("rankings-chart");
  container.innerHTML = "";

  let data = view === "state" ? stateData : countyData;
  if (!data.length) return;

  // Sort & take top N
  const sorted = [...data].sort((a, b) => b[metric] - a[metric]).slice(0, view === "state" ? data.length : 50);
  const maxVal = sorted[0][metric];

  const labels = {
    poor_bridges:     { fmt: v => (+v).toLocaleString(), sub: d => `${d.pct_poor}% of total` },
    pct_poor:         { fmt: v => `${(+v).toFixed(1)}%`,  sub: d => `${(+d.poor_bridges).toLocaleString()} bridges` },
    critical_bridges: { fmt: v => (+v).toLocaleString(), sub: d => `${d.pct_critical || "—"}% critical` },
    mean_risk:        { fmt: v => `${(+v * 100).toFixed(1)}%`, sub: d => `${(+d.total_bridges).toLocaleString()} bridges` },
  };
  const { fmt, sub } = labels[metric];

  sorted.forEach(d => {
    const label = view === "state" ? d.state_abbr : `${d.state_abbr}-${d.county_code}`;
    const val   = +d[metric];
    const pct   = (val / maxVal * 100).toFixed(1);
    const color = metric === "critical_bridges" ? "#d32f2f" :
                  metric === "mean_risk"         ? "#f57c00" : "#58a6ff";

    const row = document.createElement("div");
    row.className = "bar-row";
    row.innerHTML = `
      <div class="bar-label">${label}</div>
      <div class="bar-track"><div class="bar-fill" style="width:${pct}%;background:${color}"></div></div>
      <div class="bar-value">${fmt(val)}</div>
      <div class="bar-sub">${sub(d)}</div>
    `;
    container.appendChild(row);
  });
}

function initRankings() {
  fetch("web/data/state_summary.json")
    .then(r => r.json())
    .then(data => {
      stateData = data;
      // Update stat banner
      const total = data.reduce((s, d) => s + +d.total_bridges, 0);
      const poor  = data.reduce((s, d) => s + +d.poor_bridges, 0);
      const adt   = data.reduce((s, d) => s + +d.total_adt, 0);
      document.getElementById("stat-poor").textContent = poor.toLocaleString();
      document.getElementById("stat-adt").textContent  = (adt/1e6).toFixed(1) + "M";
      if (document.getElementById("panel-rankings").classList.contains("active")) renderRankings();
    })
    .catch(() => {});

  fetch("web/data/county_summary.json")
    .then(r => r.json())
    .then(data => { countyData = data; })
    .catch(() => {});

  document.getElementById("rank-metric").addEventListener("change", renderRankings);
  document.getElementById("rank-view").addEventListener("change", renderRankings);
}

// ── Search (Nominatim geocode + haversine filter) ─────────────────────────────
function haversine(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat/2)**2 + Math.cos(lat1*Math.PI/180)*Math.cos(lat2*Math.PI/180)*Math.sin(dLon/2)**2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

async function doSearch() {
  const query  = document.getElementById("search-input").value.trim();
  const radius = +document.getElementById("search-radius").value;
  const status = document.getElementById("search-status");
  const results = document.getElementById("search-results");

  if (!query) { status.textContent = "Please enter a location."; return; }

  status.textContent = "Geocoding location...";
  results.innerHTML = "";

  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}&countrycodes=us&limit=1`;
    const res  = await fetch(url, { headers: { "Accept-Language": "en" } });
    const data = await res.json();

    if (!data.length) { status.textContent = "Location not found. Try a different search."; return; }

    const { lat, lon, display_name } = data[0];
    status.textContent = `Searching within ${radius} km of "${display_name}"...`;

    const nearby = allBridges
      .filter(r => r.lat && r.lon)
      .map(r => ({ ...r, dist: haversine(+lat, +lon, +r.lat, +r.lon) }))
      .filter(r => r.dist <= radius)
      .sort((a, b) => b.risk - a.risk)
      .slice(0, 200);

    if (!nearby.length) {
      status.textContent = `No high-risk bridges found within ${radius} km.`;
      return;
    }

    const tierLabel = { "4": "Critical", "3": "High", "2": "Elevated", "1": "Moderate", "0": "Low" };

    const table = document.createElement("table");
    table.className = "result-table";
    table.innerHTML = `
      <thead>
        <tr>
          <th>Risk</th><th>Tier</th><th>Bridge</th><th>State</th>
          <th>Yr Built</th><th>Condition</th><th>ADT</th><th>Dist (km)</th>
        </tr>
      </thead>
    `;
    const tbody = document.createElement("tbody");

    nearby.forEach(r => {
      const tier  = tierLabel[r.tier] || "Low";
      const color = TIER_COLOR[tier] || "#1976d2";
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td style="font-weight:700;color:${color}">${(+r.risk*100).toFixed(1)}%</td>
        <td><span class="tier-badge tier-${tier}">${tier}</span></td>
        <td>${r.name || r.id || "—"}</td>
        <td>${r.state}</td>
        <td>${r.yr && +r.yr > 0 ? r.yr : "—"}</td>
        <td style="color:${color}">${r.cond ? (+r.cond).toFixed(1) : "—"}/9</td>
        <td>${r.adt ? (+r.adt).toLocaleString() : "0"}</td>
        <td>${r.dist.toFixed(1)}</td>
      `;
      tbody.appendChild(tr);
    });

    table.appendChild(tbody);
    results.appendChild(table);
    status.textContent = `Found ${nearby.length} bridges (showing top 200 by risk score) within ${radius} km.`;

    // Zoom map to location
    if (document.getElementById("panel-map").classList.contains("active")) {
      map.setView([+lat, +lon], 10);
    }
  } catch (err) {
    status.textContent = "Error: " + err.message;
  }
}

// ── Navigation ────────────────────────────────────────────────────────────────
function initNav() {
  document.querySelectorAll(".nav-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      const panel = btn.dataset.panel;
      document.querySelectorAll(".nav-btn").forEach(b => b.classList.remove("active"));
      document.querySelectorAll(".panel").forEach(p => p.classList.remove("active"));
      btn.classList.add("active");
      document.getElementById(`panel-${panel}`).classList.add("active");
      if (panel === "rankings") renderRankings();
      if (panel === "map") setTimeout(() => map.invalidateSize(), 50);
    });
  });

  document.getElementById("search-btn").addEventListener("click", doSearch);
  document.getElementById("search-input").addEventListener("keydown", e => {
    if (e.key === "Enter") doSearch();
  });
}

// ── Boot ──────────────────────────────────────────────────────────────────────
window.addEventListener("DOMContentLoaded", () => {
  initMap();
  initFilters();
  initNav();
  initRankings();
  loadBridges();
});
