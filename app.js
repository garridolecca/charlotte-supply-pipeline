require([
  "esri/Map",
  "esri/views/SceneView",
  "esri/Graphic",
  "esri/layers/GraphicsLayer",
  "esri/layers/SceneLayer",
  "esri/geometry/Point",
  "esri/geometry/Polygon",
  "esri/renderers/SimpleRenderer",
  "esri/symbols/MeshSymbol3D",
  "esri/symbols/FillSymbol3DLayer",
  "esri/widgets/Legend",
  "esri/widgets/Expand"
], (Map, SceneView, Graphic, GraphicsLayer, SceneLayer, Point, Polygon,
    SimpleRenderer, MeshSymbol3D, FillSymbol3DLayer, Legend, Expand) => {

  // ---------- config ----------
  const STATUS_ORDER = ["Subject Site", "Completed", "Under Construction", "Planned", "Prospective"];
  const STATUS_COLOR = {
    "Subject Site":       [255, 210, 74],
    "Completed":          [90, 215, 255],
    "Under Construction": [255, 138, 61],
    "Planned":            [74, 222, 128],
    "Prospective":        [192, 132, 252]
  };
  const PRODUCT_ORDER = [
    { code: "MF",    label: "MF"    },
    { code: "AFFMF", label: "Aff MF"},
    { code: "TH",    label: "TH"    },
    { code: "SFH",   label: "SFH"   }
  ];

  // sqrt scaling — large projects grow in plan IRL, not just up.
  // base + sqrt(units)*k :  100u→17m (5 stories), 268u→22m (7), 754u→33m (10)
  const HEIGHT_BASE_M   = 8;
  const HEIGHT_K        = 0.9;
  const BUILDING_W_M    = 22;      // cube width — typical apartment footprint
  const BUILDING_D_M    = 22;
  const MIN_HEIGHT_M    = 8;       // ~2–3 stories floor for tiny SFH/TH counts

  // ---------- state ----------
  const data = window.SUPPLY_DATA;
  const state = {
    statusOn:   new Set(STATUS_ORDER),
    productOn:  new Set(PRODUCT_ORDER.map(p => p.code)),
    yearFrom:   2020,
    radius:     "all"
  };

  // ---------- map ----------
  // real-world OSM 3D buildings as gray context (Esri public service)
  const osmBuildings = new SceneLayer({
    url: "https://basemaps3d.arcgis.com/arcgis/rest/services/OpenStreetMap3D_Buildings_v1/SceneServer",
    title: "OSM 3D Buildings",
    renderer: new SimpleRenderer({
      symbol: new MeshSymbol3D({
        symbolLayers: [new FillSymbol3DLayer({
          material: { color: [70, 78, 95, 0.95], colorMixMode: "replace" },
          edges: { type: "solid", color: [120, 138, 165, 0.55], size: 0.4 }
        })]
      })
    })
  });

  const layer = new GraphicsLayer({
    elevationInfo: { mode: "on-the-ground" }
  });

  // 2D screen-space markers floating above each cube. Z is meters above ground.
  const iconsLayer = new GraphicsLayer({
    elevationInfo: { mode: "relative-to-ground" }
  });

  const map = new Map({
    basemap: "dark-gray-3d",
    ground: "world-elevation",
    layers: [osmBuildings, layer, iconsLayer]
  });

  const view = new SceneView({
    container: "viewDiv",
    map,
    camera: {
      position: { longitude: -80.78, latitude: 35.10, z: 14000 },
      heading: 25,
      tilt: 62
    },
    environment: {
      lighting: { type: "virtual" },
      atmosphere: { quality: "high" },
      starsEnabled: false
    },
    qualityProfile: "high",
    ui: { components: ["attribution", "compass", "navigation-toggle", "zoom"] }
  });

  // ---------- build graphics ----------
  function baseHeight(d) {
    return Math.max(MIN_HEIGHT_M, HEIGHT_BASE_M + Math.sqrt(d.units || 0) * HEIGHT_K);
  }

  function cubeSymbol(d, height) {
    const isSubject = d.status === "Subject Site";
    const color = STATUS_COLOR[d.status] || [200, 200, 200];
    return {
      type: "point-3d",
      symbolLayers: [{
        type: "object",
        resource: { primitive: isSubject ? "diamond" : "cube" },
        anchor: "bottom",
        width:  isSubject ? BUILDING_W_M * 1.4 : BUILDING_W_M,
        depth:  isSubject ? BUILDING_D_M * 1.4 : BUILDING_D_M,
        height: height,
        material: { color: [...color, isSubject ? 1.0 : 0.95] }
      }]
    };
  }

  function iconSymbol(d) {
    const isSubject = d.status === "Subject Site";
    const color = STATUS_COLOR[d.status] || [200, 200, 200];
    return {
      type: "point-3d",
      symbolLayers: [{
        type: "icon",
        resource: { primitive: isSubject ? "kite" : "circle" },
        size: isSubject ? 18 : 11,
        material: { color: [...color, 1] },
        outline: { color: [255, 255, 255, 0.95], size: 1.4 }
      }],
      verticalOffset: { screenLength: isSubject ? 50 : 28, maxWorldLength: 1500, minWorldLength: 0 },
      callout: { type: "line", size: isSubject ? 1.2 : 0.7, color: [...color, 0.85] }
    };
  }

  const popupTemplate = {
    title: "{name}",
    content: `
      <div style="line-height:1.55">
        <div style="color:#7d8aa3;font-size:11px;letter-spacing:.12em;margin-bottom:4px">
          {status} · {product} · {submarket}
        </div>
        <div>{address}</div>
        <hr style="border:0;border-top:1px solid rgba(120,160,220,.2);margin:8px 0">
        <table style="width:100%;font-size:12px">
          <tr><td style="color:#7d8aa3">Units</td><td style="text-align:right"><b>{units}</b></td></tr>
          <tr><td style="color:#7d8aa3">Year</td><td style="text-align:right">{year}</td></tr>
          <tr><td style="color:#7d8aa3">Distance</td><td style="text-align:right">{distance} mi</td></tr>
          <tr><td style="color:#7d8aa3">Developer</td><td style="text-align:right">{developer}</td></tr>
          <tr><td style="color:#7d8aa3">Manager</td><td style="text-align:right">{manager}</td></tr>
        </table>
      </div>`
  };

  function commonAttrs(d) {
    return {
      OBJECTID: d.id,
      name: d.name,
      address: `${d.address}, ${d.city}, ${d.state}`,
      status: d.status,
      product: d.productLabel,
      productRaw: d.productRaw,
      units: d.units,
      year: d.year || "—",
      developer: d.developer || "—",
      manager: d.manager || "—",
      submarket: d.submarket,
      distance: d.distance,
      mileRadius: d.mileRadius,
      productCode: d.product
    };
  }

  // build cube + icon pairs. heights[] tracks current world height per index
  // so the OSM-context pass can update both later.
  const heights = data.map(d => baseHeight(d));
  const allGraphics = data.map((d, i) =>
    new Graphic({
      geometry: new Point({ longitude: d.lon, latitude: d.lat, hasZ: false }),
      symbol: cubeSymbol(d, heights[i]),
      attributes: commonAttrs(d),
      popupTemplate
    })
  );
  const iconGraphics = data.map((d, i) =>
    new Graphic({
      geometry: new Point({ longitude: d.lon, latitude: d.lat, z: heights[i], hasZ: true }),
      symbol: iconSymbol(d),
      attributes: commonAttrs(d),
      popupTemplate
    })
  );
  layer.addMany(allGraphics);
  iconsLayer.addMany(iconGraphics);

  function setHeight(i, h) {
    heights[i] = h;
    const d = data[i];
    allGraphics[i].symbol = cubeSymbol(d, h);
    iconGraphics[i].geometry = new Point({ longitude: d.lon, latitude: d.lat, z: h, hasZ: true });
  }

  // real OSM footprint extrusions per site (filled in later by Overpass)
  const footprintsBySite = data.map(() => []);
  function hasFootprint(i) { return footprintsBySite[i].length > 0; }

  // ---------- filtering ----------
  function matches(d) {
    if (!state.statusOn.has(d.status)) return false;
    if (!state.productOn.has(d.product)) return false;
    if (d.status !== "Subject Site" && d.year && d.year < state.yearFrom) return false;
    if (state.radius !== "all") {
      // accept subject site always; otherwise mile radius bucket must match or be tighter
      if (d.status !== "Subject Site") {
        const ord = { "3 mi": 1, "5 mi": 2, "10 mi": 3 };
        const want = ord[state.radius];
        const have = ord[d.mileRadius] || 99;
        if (have > want) return false;
      }
    }
    return true;
  }

  // animated count-up for stat numbers
  const tweens = new Map();           // statId -> { current, target, raf }
  function tweenNumber(id, target) {
    const el = document.getElementById(id);
    if (!el) return;
    const prev = tweens.get(id) || { current: 0, raf: 0 };
    if (prev.raf) cancelAnimationFrame(prev.raf);
    const start = performance.now();
    const from  = prev.current;
    const dur   = 650;
    const ease  = t => 1 - Math.pow(1 - t, 3);
    function step(now) {
      const t = Math.min(1, (now - start) / dur);
      const v = Math.round(from + (target - from) * ease(t));
      el.textContent = v.toLocaleString();
      const entry = tweens.get(id) || { current: v };
      entry.current = v;
      if (t < 1) entry.raf = requestAnimationFrame(step);
      else { entry.current = target; entry.raf = 0; el.textContent = target.toLocaleString(); }
      tweens.set(id, entry);
    }
    tweens.set(id, { current: from, target, raf: requestAnimationFrame(step) });
  }

  function applyFilter() {
    let sites = 0, units = 0, comp = 0, uc = 0, pipe = 0;
    allGraphics.forEach((g, i) => {
      const d = data[i];
      const visible = matches(d);
      const useFP = hasFootprint(i);
      // hide the cube when we have a real footprint; show it only as a fallback
      g.visible = visible && !useFP;
      iconGraphics[i].visible = visible;
      footprintsBySite[i].forEach(fp => fp.visible = visible);
      if (!visible || d.status === "Subject Site") return;
      sites++;
      units += d.units;
      if (d.status === "Completed") comp += d.units;
      if (d.status === "Under Construction") uc += d.units;
      if (d.status === "Under Construction" || d.status === "Planned" || d.status === "Prospective") {
        pipe += d.units;
      }
    });
    tweenNumber("stSites", sites);
    tweenNumber("stUnits", units);
    tweenNumber("stComp",  comp);
    tweenNumber("stUC",    uc);
    tweenNumber("stPipe",  pipe);
  }

  // ---------- UI wiring ----------
  // status list + meta total
  const statusList = document.getElementById("statusList");
  const statusMeta = document.getElementById("statusMeta");
  if (statusMeta) statusMeta.textContent = `${data.length} SITES`;
  STATUS_ORDER.forEach(s => {
    const count = data.filter(d => d.status === s).length;
    const li = document.createElement("li");
    li.dataset.status = s;
    const rgb = STATUS_COLOR[s];
    li.innerHTML = `
      <span class="dot" style="background:rgb(${rgb.join(",")});color:rgb(${rgb.join(",")})"></span>
      <span class="label">${s}</span>
      <span class="count">${count}</span>`;
    li.addEventListener("click", () => {
      if (state.statusOn.has(s)) state.statusOn.delete(s); else state.statusOn.add(s);
      li.classList.toggle("off", !state.statusOn.has(s));
      applyFilter();
    });
    statusList.appendChild(li);
  });

  // product pills
  const productRow = document.getElementById("productRow");
  PRODUCT_ORDER.forEach(p => {
    const b = document.createElement("button");
    b.className = "pill active";
    b.textContent = p.label;
    b.dataset.code = p.code;
    b.addEventListener("click", () => {
      if (state.productOn.has(p.code)) state.productOn.delete(p.code);
      else state.productOn.add(p.code);
      b.classList.toggle("active", state.productOn.has(p.code));
      applyFilter();
    });
    productRow.appendChild(b);
  });

  // year histogram — stacked bars showing units delivered by year × status
  const yearHisto = document.getElementById("yearHisto");
  const yearMeta  = document.getElementById("yearMeta");
  const Y_MIN = 2020, Y_MAX = 2028;
  const yearAgg = {};
  for (let y = Y_MIN; y <= Y_MAX; y++) yearAgg[y] = { total: 0, by: {} };
  data.forEach(d => {
    if (!d.year || d.year < Y_MIN || d.year > Y_MAX) return;
    yearAgg[d.year].total += d.units;
    yearAgg[d.year].by[d.status] = (yearAgg[d.year].by[d.status] || 0) + d.units;
  });
  const histoMax = Math.max(...Object.values(yearAgg).map(y => y.total)) || 1;
  for (let y = Y_MIN; y <= Y_MAX; y++) {
    const col = document.createElement("div");
    col.className = "histo-col";
    col.dataset.year = y;
    const yd = yearAgg[y];
    const colHeightPct = (yd.total / histoMax) * 100;
    STATUS_ORDER.forEach(s => {
      const u = yd.by[s] || 0;
      if (!u || s === "Subject Site") return;
      const segPct = (u / histoMax) * 100;
      const seg = document.createElement("div");
      seg.className = "histo-seg";
      seg.style.height = segPct + "%";
      seg.style.background = `rgb(${STATUS_COLOR[s].join(",")})`;
      seg.title = `${s} · ${y}: ${u.toLocaleString()} units`;
      col.appendChild(seg);
    });
    if (yd.total === 0) col.style.opacity = 0.25;
    col.title = `${y}: ${yd.total.toLocaleString()} units`;
    yearHisto.appendChild(col);
  }
  function refreshHistoDim() {
    document.querySelectorAll(".histo-col").forEach(c => {
      const y = parseInt(c.dataset.year, 10);
      c.classList.toggle("dim", state.yearFrom > Y_MIN && y < state.yearFrom);
    });
  }

  // year slider
  const slider = document.getElementById("yearSlider");
  const yearVal = document.getElementById("yearVal");
  slider.addEventListener("input", e => {
    state.yearFrom = parseInt(e.target.value, 10);
    const label = state.yearFrom === Y_MIN ? "All" : `≥ ${state.yearFrom}`;
    yearVal.textContent = label;
    if (yearMeta) yearMeta.textContent = state.yearFrom === Y_MIN ? "ALL" : `≥ ${state.yearFrom}`;
    refreshHistoDim();
    applyFilter();
  });

  // mile radius
  const radiusRow = document.getElementById("radiusRow");
  radiusRow.querySelectorAll(".pill").forEach(btn => {
    if (btn.dataset.radius === "all") btn.classList.add("active");
    btn.addEventListener("click", () => {
      state.radius = btn.dataset.radius;
      radiusRow.querySelectorAll(".pill").forEach(b => b.classList.toggle("active", b === btn));
      applyFilter();
    });
  });

  // collapse
  const panel = document.getElementById("filterPanel");
  document.getElementById("collapseBtn").addEventListener("click", () => {
    panel.classList.toggle("collapsed");
  });

  // ---------- initial render ----------
  applyFilter();

  // cinematic intro: high orbit → graceful sweep to subject site → settle
  view.when(async () => {
    const subj = data.find(d => d.status === "Subject Site");
    if (!subj) return;
    try {
      await view.goTo({
        target: [subj.lon, subj.lat],
        zoom: 12,
        tilt: 55,
        heading: 12
      }, { duration: 2200, easing: "out-cubic" });
      await view.goTo({
        target: [subj.lon, subj.lat],
        zoom: 13,
        tilt: 65,
        heading: 28
      }, { duration: 1800, easing: "in-out-cubic" });
    } catch (e) { /* user can interrupt — fine */ }
  });

  // ---------- OSM-context height adjustment ----------
  // For each site, query the OSM 3D Buildings layer within ~250m and blend
  // the project's unit-based height with the local building context, so sites
  // near uptown towers read tall and suburban sites stay low.
  const ctxBadge = document.getElementById("ctxBadge");
  const ctxLabel = document.getElementById("ctxLabel");
  function dismissBadge(msg) {
    if (!ctxBadge) return;
    if (msg && ctxLabel) ctxLabel.textContent = msg;
    setTimeout(() => ctxBadge.classList.add("done"), 700);
  }

  view.when(async () => {
    try {
      await osmBuildings.load();
      const heightField =
        osmBuildings.fields?.find(f => /heightroof/i.test(f.name))?.name ||
        osmBuildings.fields?.find(f => /^(bldg)?height$/i.test(f.name))?.name ||
        osmBuildings.fields?.find(f => /height/i.test(f.name))?.name;
      if (!heightField) {
        console.warn("[osm-context] no height field — fields:", osmBuildings.fields?.map(f => f.name));
        dismissBadge("OSM CONTEXT UNAVAILABLE");
        return;
      }
      console.log("[osm-context] using field:", heightField);

      const RADIUS_M = 250;
      const BATCH = 12;
      let adjustedCount = 0;

      const bboxAt = (lon, lat) => {
        const dLat = RADIUS_M / 111000;
        const dLon = RADIUS_M / (111000 * Math.cos(lat * Math.PI / 180));
        return {
          xmin: lon - dLon, ymin: lat - dLat,
          xmax: lon + dLon, ymax: lat + dLat,
          spatialReference: { wkid: 4326 }
        };
      };

      for (let i = 0; i < data.length; i += BATCH) {
        const slice = data.slice(i, i + BATCH).map((d, k) => ({ d, idx: i + k }));
        await Promise.all(slice.map(async ({ d, idx }) => {
          if (d.status === "Subject Site") return;
          try {
            const q = osmBuildings.createQuery();
            q.geometry = bboxAt(d.lon, d.lat);
            q.spatialRelationship = "intersects";
            q.outFields = [heightField];
            q.returnGeometry = false;
            q.num = 40;
            const r = await osmBuildings.queryFeatures(q);
            const hs = r.features
              .map(f => f.attributes[heightField])
              .filter(h => typeof h === "number" && h > 5);
            if (!hs.length) return;
            hs.sort((a, b) => a - b);
            const ctx = hs[Math.floor(hs.length * 0.9)];
            const base = heights[idx];
            const adjusted = Math.max(base, Math.min(ctx * 0.85, base + ctx * 0.6));
            if (adjusted !== base) { setHeight(idx, adjusted); adjustedCount++; }
          } catch (e) { /* per-feature failure is fine */ }
        }));
        if (ctxLabel) ctxLabel.textContent = `CALIBRATING · ${Math.min(i + BATCH, data.length)} / ${data.length}`;
      }
      console.log("[osm-context] done");
    } catch (e) {
      console.warn("[osm-context] failed:", e);
    }

    // ----- OSM real footprints via Overpass API -----
    // Replace cubes with actual building footprints from raw OpenStreetMap.
    // Pipeline sites with no matching OSM building (planned/prospective) keep
    // their cube — visually distinguishing "built" from "future".
    try {
      if (ctxLabel) ctxLabel.textContent = "FETCHING OSM FOOTPRINTS";
      const FOOT_R = 75;       // meters: claim radius from each site
      const BATCH  = 35;       // sites per Overpass query
      const PACE_MS = 350;     // delay between batches (polite)

      // Haversine distance, meters
      const haversine = (la1, lo1, la2, lo2) => {
        const R = 6371000, toRad = d => d * Math.PI / 180;
        const dLa = toRad(la2 - la1), dLo = toRad(lo2 - lo1);
        const a = Math.sin(dLa/2)**2 + Math.cos(toRad(la1))*Math.cos(toRad(la2))*Math.sin(dLo/2)**2;
        return R * 2 * Math.asin(Math.sqrt(a));
      };
      const centroid = nodes => {
        let sx = 0, sy = 0;
        nodes.forEach(p => { sx += p.lon; sy += p.lat; });
        return { lon: sx / nodes.length, lat: sy / nodes.length };
      };

      let matched = 0;
      for (let i = 0; i < data.length; i += BATCH) {
        const slice = data.slice(i, i + BATCH).map((d, k) => ({ d, idx: i + k }));
        const queryParts = slice
          .filter(({ d }) => d.status !== "Subject Site")
          .map(({ d }) => `way["building"](around:${FOOT_R},${d.lat},${d.lon});`)
          .join("");
        if (!queryParts) continue;
        const ql = `[out:json][timeout:30];(${queryParts});out geom tags;`;

        try {
          const res = await fetch("https://overpass-api.de/api/interpreter", {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: "data=" + encodeURIComponent(ql)
          });
          if (!res.ok) throw new Error("HTTP " + res.status);
          const json = await res.json();
          const buildings = (json.elements || [])
            .filter(e => e.type === "way" && Array.isArray(e.geometry) && e.geometry.length >= 3)
            .map(b => ({ ...b, c: centroid(b.geometry) }));

          // for each site, find the closest qualifying building and extrude it
          for (const { d, idx } of slice) {
            if (d.status === "Subject Site") continue;
            let best = null, bestD = Infinity;
            for (const b of buildings) {
              const dd = haversine(d.lat, d.lon, b.c.lat, b.c.lon);
              if (dd <= FOOT_R && dd < bestD) { bestD = dd; best = b; }
            }
            if (!best) continue;

            // height from OSM tags if present, else our computed height
            let h = heights[idx];
            const t = best.tags || {};
            if (t.height) {
              const m = parseFloat(t.height);
              if (!isNaN(m) && m > 3) h = m;
            } else if (t["building:levels"]) {
              const lv = parseFloat(t["building:levels"]);
              if (!isNaN(lv) && lv > 0) h = lv * 3.2;
            }

            const ring = best.geometry.map(n => [n.lon, n.lat]);
            // ensure closed
            const first = ring[0], last = ring[ring.length - 1];
            if (first[0] !== last[0] || first[1] !== last[1]) ring.push(first);

            const color = STATUS_COLOR[d.status] || [200,200,200];
            const fp = new Graphic({
              geometry: new Polygon({
                rings: [ring],
                spatialReference: { wkid: 4326 }
              }),
              symbol: {
                type: "polygon-3d",
                symbolLayers: [{
                  type: "extrude",
                  size: h,
                  material: { color: [...color, 0.92] },
                  edges: { type: "solid", color: [...color, 1], size: 0.6 }
                }]
              },
              attributes: commonAttrs(d),
              popupTemplate
            });
            footprintsBySite[idx].push(fp);
            layer.add(fp);
            // lift the icon to top of the real footprint height
            setHeight(idx, h);
            matched++;
          }

          if (ctxLabel) {
            const done = Math.min(i + BATCH, data.length);
            ctxLabel.textContent = `FOOTPRINTS · ${done} / ${data.length} · ${matched} MATCHED`;
          }
        } catch (e) {
          console.warn("[overpass]", e);
        }
        // pace requests
        await new Promise(r => setTimeout(r, PACE_MS));
      }

      applyFilter(); // refresh visibility now that footprints exist
      console.log("[overpass] done — matched", matched, "of", data.length);

      // Hide gray OSM 3D buildings underneath our colored footprints by setting
      // a disjoint spatial filter on the SceneLayerView. The mask is a single
      // polygon with one ring per matched footprint.
      if (matched > 0) {
        try {
          const osmLV = await view.whenLayerView(osmBuildings);
          const maskRings = [];
          footprintsBySite.forEach(arr =>
            arr.forEach(g => g.geometry.rings.forEach(r => maskRings.push(r)))
          );
          if (maskRings.length) {
            osmLV.filter = {
              geometry: new Polygon({
                rings: maskRings,
                spatialReference: { wkid: 4326 }
              }),
              spatialRelationship: "disjoint"
            };
            console.log("[osm-mask] applied —", maskRings.length, "rings");
          }
        } catch (e) {
          console.warn("[osm-mask] failed:", e);
        }
      }

      dismissBadge(`REAL FOOTPRINTS · ${matched} OF ${data.length}`);
    } catch (e) {
      console.warn("[overpass] failed:", e);
      dismissBadge("FOOTPRINT FETCH UNAVAILABLE");
    }
  });
});
