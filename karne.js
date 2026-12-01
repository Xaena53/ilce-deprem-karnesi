"use strict";
(async function () {
  const NS = "http://www.w3.org/2000/svg";
  const $ = (id) => document.getElementById(id);
  const KY = 110.57; // km / derece enlem
  const AYLAR = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
  const GUVEN = { A: "A: kanıtlanmış aktif", B: "B: belirgin yüzey izi", C: "C: az kanıtlı" };
  const TURKIYE = [[25.6, 35.8], [44.9, 42.15]];

  // ---------- veri ----------
  let ilceVeri, sinirlar, ilSinir, depremler, faylar;
  try {
    [ilceVeri, sinirlar, ilSinir, depremler, faylar] = await Promise.all(
      ["veri/ilceler.json", "veri/ilceler.geojson", "veri/iller.geojson", "veri/depremler.json", "veri/faylar.json"].map((u) =>
        fetch(u).then((r) => { if (!r.ok) throw new Error(u); return r.json(); }))
    );
  } catch (e) {
    $("yukleniyor").textContent = "Veri yüklenemedi. Sayfayı yenilemeyi deneyin.";
    $("yukleniyor").classList.add("hata");
    return;
  }
  const { meta, ilceler } = ilceVeri;

  // ---------- yardımcılar ----------
  const el = (ad, ozellik = {}, ebeveyn) => {
    const e = document.createElementNS(NS, ad);
    for (const [k, v] of Object.entries(ozellik)) e.setAttribute(k, v);
    if (ebeveyn) ebeveyn.appendChild(e);
    return e;
  };
  const kacis = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const sade = (s) =>
    s.toLocaleLowerCase("tr").replace(/[çğıöşüâîû]/g, (c) => ({ ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", â: "a", î: "i", û: "u" })[c]);
  const sayi = (x) => x.toLocaleString("tr-TR");
  const ondalik = (x, b = 1) => x.toLocaleString("tr-TR", { minimumFractionDigits: b, maximumFractionDigits: b });
  const tarih = (t) => { const [y, a, g] = t.slice(0, 10).split("-"); return `${+g} ${AYLAR[+a - 1]} ${y}`; };
  const km = (u) => (u === 0 ? "0 km" : u < 1 ? "1 km'den az" : `${sayi(Math.round(u))} km`);
  const tamAd = (i) => (i.ad === "Merkez" ? `${i.il} Merkez` : i.ad);
  const yerAdi = (d) => {
    const i = ilceler[d[6]];
    const ad = i.ad === "Merkez" ? `${i.il} Merkez` : `${i.ad}, ${i.il}`;
    return d[7] === 0 ? ad : `${ad} sınırına ${km(d[7])}`;
  };
  const anahtarOf = (i) => `${i.il}/${i.ad}`;
  const SINIR = meta.sinirlar;
  const RENK = ["--s0", "--s1", "--s2", "--s3", "--s4", "--s5"].map((v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim());

  // ---------- ipucu ----------
  const ipucu = $("ipucu");
  function ipucuGoster(html, x, y) {
    ipucu.innerHTML = html;
    ipucu.hidden = false;
    const r = ipucu.getBoundingClientRect();
    let px = x + 14, py = y + 14;
    if (px + r.width > innerWidth - 8) px = x - r.width - 14;
    if (py + r.height > innerHeight - 8) py = y - r.height - 14;
    ipucu.style.left = Math.max(8, px) + "px";
    ipucu.style.top = Math.max(8, py) + "px";
  }
  const ipucuGizle = () => (ipucu.hidden = true);
  const depremHtml = (d, u) =>
    `<b>M${ondalik(d[3])}</b> · ${tarih(d[0])}<br>${kacis(yerAdi(d))}<br><small>derinlik ${d[4]} km · ${kacis(d[5] || "")}${u !== undefined ? ` · seçili ilçeye ${km(u)}` : ""}</small>`;
  const fayHtml = (f) =>
    `<b>${kacis(f.z || "Adı verilmemiş fay")}</b><br>${kacis(f.y || "hareket türü bilinmiyor")}<br><small>güvenilirlik ${kacis(GUVEN[f.g])}${f.k ? `<br>kaynak: ${kacis(f.k)}` : ""}</small>`;

  // ---------- lejant ----------
  SINIR.forEach((s, k) => {
    const li = document.createElement("li");
    const ust = SINIR[k + 1];
    li.innerHTML = `<i style="background:${RENK[k]}"></i><span>${s === 0 ? "0" : ust ? (ust - 1 === s ? s : `${s}–${ust - 1}`) : `${s}+`}</span>`;
    $("olcek").appendChild(li);
  });

  // ---------- harita ----------
  const depremGeo = {
    type: "FeatureCollection",
    features: depremler.map((d, k) => ({ type: "Feature", id: k, properties: { m: d[3] }, geometry: { type: "Point", coordinates: [d[2], d[1]] } })),
  };
  const fayGeo = {
    type: "FeatureCollection",
    features: faylar.map((f, k) => ({ type: "Feature", id: k, properties: { i: k, g: f.g }, geometry: { type: "LineString", coordinates: f.c } })),
  };
  const adIfadesi = ["coalesce", ["get", "name:tr"], ["get", "name:latin"], ["get", "name"]];
  const dolguRengi = ["step", ["get", "d"], RENK[0], ...SINIR.slice(1).flatMap((v, k) => [v, RENK[k + 1]])];
  const STIL = {
    version: 8,
    glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
    sources: {
      omt: { type: "vector", url: "https://tiles.openfreemap.org/planet",
        attribution: '<a href="https://openfreemap.org/">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/">OpenMapTiles</a> © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' },
      dem: { type: "raster-dem", tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"], encoding: "terrarium",
        tileSize: 256, maxzoom: 11, attribution: '<a href="https://registry.opendata.aws/terrain-tiles/">Terrain Tiles</a>' },
      ilceler: { type: "geojson", data: sinirlar, attribution: '<a href="https://www.geoboundaries.org/">geoBoundaries</a>' },
      iller: { type: "geojson", data: ilSinir },
      faylar: { type: "geojson", data: fayGeo, attribution: '<a href="https://doi.org/10.5194/essd-14-4489-2022">AFEAD</a>' },
      depremler: { type: "geojson", data: depremGeo, attribution: '<a href="https://earthquake.usgs.gov/">USGS</a>' },
    },
    layers: [
      { id: "kara", type: "background", paint: { "background-color": "#e9e3d7" } },
      { id: "ilce-dolgu", type: "fill", source: "ilceler",
        paint: { "fill-color": dolguRengi, "fill-opacity": 0.92 } },
      { id: "kabartma", type: "hillshade", source: "dem",
        paint: { "hillshade-exaggeration": 0.42, "hillshade-shadow-color": "rgba(52,38,24,0.62)", "hillshade-highlight-color": "rgba(255,252,244,0.38)",
          "hillshade-accent-color": "rgba(52,38,24,0.25)", "hillshade-illumination-direction": 315 } },
      { id: "su", type: "fill", source: "omt", "source-layer": "water",
        filter: ["!=", ["get", "brunnel"], "tunnel"], paint: { "fill-color": "#cfd9db" } },
      { id: "akarsu", type: "line", source: "omt", "source-layer": "waterway", minzoom: 6.5,
        filter: ["==", ["get", "class"], "river"],
        paint: { "line-color": "#aebfc4", "line-width": ["interpolate", ["linear"], ["zoom"], 6.5, 0.4, 10, 1.4] } },
      { id: "yol", type: "line", source: "omt", "source-layer": "transportation", minzoom: 7,
        filter: ["match", ["get", "class"], ["motorway", "trunk", "primary"], true, false],
        paint: { "line-color": "rgba(80,70,58,0.32)", "line-width": ["interpolate", ["linear"], ["zoom"], 7, 0.4, 11, 1.6] } },
      { id: "ilce-cizgi", type: "line", source: "ilceler",
        paint: { "line-color": "rgba(251,249,244,0.8)", "line-width": ["interpolate", ["linear"], ["zoom"], 5, 0.25, 8, 0.8, 11, 1.4] } },
      { id: "il-cizgi", type: "line", source: "iller",
        paint: { "line-color": "rgba(40,34,28,0.5)", "line-width": ["interpolate", ["linear"], ["zoom"], 5, 0.5, 9, 1.3] } },
      { id: "ulke", type: "line", source: "omt", "source-layer": "boundary",
        filter: ["all", ["==", ["get", "admin_level"], 2], ["!=", ["get", "maritime"], 1]],
        paint: { "line-color": "#5d564b", "line-width": ["interpolate", ["linear"], ["zoom"], 5, 0.7, 9, 1.4], "line-dasharray": [4, 2] } },
      { id: "fay-c", type: "line", source: "faylar", filter: ["==", ["get", "g"], "C"],
        layout: { "line-cap": "round" },
        paint: { "line-color": "#3a332b", "line-opacity": 0.7, "line-width": ["interpolate", ["linear"], ["zoom"], 5, 0.5, 9, 1.3, 12, 2],
          "line-dasharray": [2.5, 1.8] } },
      { id: "fay-ab", type: "line", source: "faylar", filter: ["!=", ["get", "g"], "C"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#1c1a17", "line-width": ["interpolate", ["linear"], ["zoom"], 5, 0.9, 9, 2.1, 12, 3] } },
      { id: "secili-hale", type: "line", source: "ilceler", filter: ["==", ["get", "n"], -1],
        paint: { "line-color": "#fbf9f4", "line-width": 6, "line-opacity": 0.9 } },
      { id: "secili", type: "line", source: "ilceler", filter: ["==", ["get", "n"], -1],
        paint: { "line-color": "#1c1a17", "line-width": 2.4 } },
      { id: "uzerinde", type: "line", source: "ilceler",
        paint: { "line-color": "#1c1a17", "line-width": 1.4, "line-opacity": ["case", ["boolean", ["feature-state", "uzerinde"], false], 1, 0] } },
      { id: "deprem", type: "circle", source: "depremler",
        layout: { "circle-sort-key": ["get", "m"] },
        paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"],
          5, ["+", 1.2, ["*", ["-", ["get", "m"], 4], 1.7]],
          9, ["+", 2.6, ["*", ["-", ["get", "m"], 4], 4.2]]] } },
      { id: "kasaba", type: "symbol", source: "omt", "source-layer": "place", minzoom: 8,
        filter: ["==", ["get", "class"], "town"],
        layout: { "text-field": adIfadesi, "text-font": ["Noto Sans Regular"], "text-size": 11 },
        paint: { "text-color": "#3a342c", "text-halo-color": "rgba(251,249,244,0.9)", "text-halo-width": 1.3 } },
      { id: "sehir", type: "symbol", source: "omt", "source-layer": "place", minzoom: 5.2,
        filter: ["==", ["get", "class"], "city"],
        layout: { "text-field": adIfadesi, "text-font": ["Noto Sans Bold"], "text-size": ["interpolate", ["linear"], ["zoom"], 5, 10.5, 9, 13.5],
          "text-letter-spacing": 0.02 },
        paint: { "text-color": "#1c1a17", "text-halo-color": "rgba(251,249,244,0.92)", "text-halo-width": 1.5 } },
      { id: "ulke-ad", type: "symbol", source: "omt", "source-layer": "place",
        filter: ["all", ["==", ["get", "class"], "country"], ["!=", ["get", "iso_a2"], "TR"]],
        layout: { "text-field": adIfadesi, "text-font": ["Noto Sans Regular"], "text-size": 11, "text-transform": "uppercase", "text-letter-spacing": 0.15 },
        paint: { "text-color": "#7d7567", "text-halo-color": "rgba(233,227,215,0.9)", "text-halo-width": 1.2 } },
    ],
  };

  // ---------- görünüm kipleri ----------
  // genel: renk ölçeği öne çıkar, büyük depremler yalnız halka olarak görünür
  // secim: renk ölçeği soluklaşır, seçili ilçenin 100 km çevresindeki depremler dolu daire olur
  const vurguMu = ["boolean", ["feature-state", "vurgu"], false];
  const disaridaMi = ["boolean", ["feature-state", "disarida"], false];
  const KIP = {
    genel: {
      "ilce-dolgu": { "fill-opacity": 0.92 },
      deprem: {
        "circle-color": "#1c1a17", "circle-opacity": 0,
        "circle-stroke-color": "#1c1a17", "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 5, 0.9, 9, 1.3],
        "circle-stroke-opacity": ["interpolate", ["linear"], ["zoom"], 6, ["case", [">=", ["get", "m"], 6], 0.85, 0], 7.2, ["case", [">=", ["get", "m"], 5], 0.85, 0.5]],
      },
    },
    secim: {
      "ilce-dolgu": { "fill-opacity": ["case", ["boolean", ["feature-state", "soluk"], false], 0.16, 0.55] },
      deprem: {
        "circle-color": ["case", vurguMu, "#1c1a17", [">=", ["get", "m"], 6], "#6f2214", "#a9432a"],
        "circle-opacity": ["case", vurguMu, 1, disaridaMi, 0.12, 0.72],
        "circle-stroke-color": ["case", vurguMu, "#fbf9f4", "#fbf9f4"],
        "circle-stroke-width": ["case", vurguMu, 2.5, 0.8],
        "circle-stroke-opacity": ["case", vurguMu, 1, disaridaMi, 0.15, 0.9],
      },
    },
  };
  let kip = "genel";
  function kipAyarla(ad) {
    if (kip === ad) return;
    kip = ad;
    for (const [katman, boya] of Object.entries(KIP[ad])) for (const [k, v] of Object.entries(boya)) harita.setPaintProperty(katman, k, v);
    $("lejant").classList.toggle("secim", ad === "secim");
    document.querySelector("#lejant .l-yazi").textContent = ad === "secim" ? "deprem, 100 km içinde" : "M6+ deprem";
  }
  Object.assign(STIL.layers.find((l) => l.id === "deprem").paint, KIP.genel.deprem);

  const harita = new maplibregl.Map({
    container: "harita", style: STIL, bounds: TURKIYE, fitBoundsOptions: { padding: 24 },
    minZoom: 4, maxZoom: 12, dragRotate: false, pitchWithRotate: false, touchPitch: false,
    attributionControl: { compact: true }, maxBounds: [[18, 30], [52, 47]],
  });
  harita.touchZoomRotate.disableRotation();
  harita.keyboard.disableRotation();
  harita.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
  let yuklendi = false;
  const hazir = new Promise((tamam) => harita.on("load", () => {
    yuklendi = true;
    $("yukleniyor").hidden = true;
    // dar ekranda kaynak satırı lejantın üstüne binmesin: kapalı başlasın (ⓘ ile açılır)
    if (innerWidth <= 960) document.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show");
    tamam();
  }));


  const tuval = harita.getCanvas();
  let uzerindeki = null;
  // genel kipte halkanın çizildiği eşikle aynı: z<5,3 için M6,5+, sonra M6+, z≥6,6'da hepsi
  const gorunur = (m) => kip === "secim" || harita.getZoom() >= 6.6 || m >= (harita.getZoom() < 5.3 ? 6.5 : 6);
  function noktadakiler(p) {
    const kutu = [[p.x - 5, p.y - 5], [p.x + 5, p.y + 5]];
    let d = harita.queryRenderedFeatures(kutu, { layers: ["deprem"] })
      .filter((f) => gorunur(f.properties.m) && !harita.getFeatureState({ source: "depremler", id: f.id }).disarida);
    d.sort((a, b) => b.properties.m - a.properties.m);
    const f = harita.queryRenderedFeatures([[p.x - 4, p.y - 4], [p.x + 4, p.y + 4]], { layers: ["fay-ab", "fay-c"] });
    const i = harita.queryRenderedFeatures(p, { layers: ["ilce-dolgu"] });
    return { deprem: d[0], fay: f[0], ilce: i[0] };
  }
  function uzerindeAyarla(id) {
    if (uzerindeki === id || !yuklendi) return;
    if (uzerindeki !== null) harita.setFeatureState({ source: "ilceler", id: uzerindeki }, { uzerinde: false });
    uzerindeki = id;
    if (id !== null) harita.setFeatureState({ source: "ilceler", id }, { uzerinde: true });
  }
  harita.on("mousemove", (e) => {
    const { deprem, fay, ilce } = noktadakiler(e.point);
    const ox = e.originalEvent.clientX, oy = e.originalEvent.clientY;
    tuval.classList.toggle("isaret", !!ilce);
    uzerindeAyarla(ilce ? ilce.id : null);
    if (deprem) { const k = deprem.id; return ipucuGoster(depremHtml(depremler[k], sonUz ? sonUz[k] : undefined), ox, oy); }
    if (fay) return ipucuGoster(fayHtml(faylar[fay.properties.i]), ox, oy);
    if (ilce) {
      const i = ilceler[ilce.id];
      return ipucuGoster(`<b>${kacis(tamAd(i))}</b>, ${kacis(i.il)}<br>50 km içinde ${sayi(i.n4_50)} deprem <small>(M4+, 1990'dan beri)</small>`, ox, oy);
    }
    ipucuGizle();
  });
  harita.getContainer().addEventListener("mouseleave", () => { ipucuGizle(); uzerindeAyarla(null); });
  harita.on("movestart", ipucuGizle);
  harita.on("click", (e) => {
    const { deprem, fay, ilce } = noktadakiler(e.point);
    const dokunma = matchMedia("(pointer: coarse)").matches;
    if (dokunma) ipucuGizle();
    if (dokunma && (deprem || fay) && (!ilce || ilce.id === secili)) {
      const ox = e.originalEvent.clientX, oy = e.originalEvent.clientY;
      ipucuGoster(deprem ? depremHtml(depremler[deprem.id], sonUz ? sonUz[deprem.id] : undefined) : fayHtml(faylar[fay.properties.i]), ox, oy);
      clearTimeout(ipucuGoster.t); ipucuGoster.t = setTimeout(ipucuGizle, 3500);
      return;
    }
    if (ilce && ilce.id !== secili) sec(ilce.id, { uc: true });
  });

  // ---------- uzaklık (ilçe sınırına, sitedeki sadeleştirilmiş sınırla) ----------
  function halkalar(n) {
    const g = sinirlar.features[n].geometry;
    return g.type === "Polygon" ? g.coordinates : g.coordinates.flat();
  }
  function uzaklikHesapla(n) {
    const i = ilceler[n], hs = halkalar(n);
    const kx = 111.32 * Math.cos((((i.kutu[1] + i.kutu[3]) / 2) * Math.PI) / 180);
    const [bx0, by0, bx1, by1] = i.kutu, dLat = 150 / KY, dLon = 150 / kx;
    return depremler.map((d) => {
      const lon = d[2], lat = d[1];
      if (lon < bx0 - dLon || lon > bx1 + dLon || lat < by0 - dLat || lat > by1 + dLat) return Infinity;
      let ic = false, en = Infinity;
      for (const h of hs) {
        for (let k = 0, j = h.length - 1; k < h.length; j = k++) {
          const [x1, y1] = h[j], [x2, y2] = h[k];
          if ((y1 > lat) !== (y2 > lat) && lon < x1 + ((lat - y1) * (x2 - x1)) / (y2 - y1)) ic = !ic;
          const ax = (x1 - lon) * kx, ay = (y1 - lat) * KY, bx = (x2 - lon) * kx, by = (y2 - lat) * KY;
          const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
          const t = L ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L)) : 0;
          const u = Math.hypot(ax + t * dx, ay + t * dy);
          if (u < en) en = u;
        }
      }
      return ic ? 0 : en;
    });
  }

  // ---------- büyüklük–zaman grafiği ----------
  const mt = $("mt");
  let mtVeri = null, mtNoktalar = [];
  function mtCiz(olaylar) {
    mtVeri = olaylar;
    mt.innerHTML = "";
    const G = Math.max(300, mt.clientWidth || 380), Y = 196;
    const sol = 26, sag = 6, ust = 18, alt = 22;
    const svg = el("svg", { viewBox: `0 0 ${G} ${Y}`, width: G, height: Y, role: "img" }, mt);
    const son = new Date(meta.katalog_son).getFullYear() + 1;
    // iki dönem: 1900–1990 (yalnız M5,5+) dar, 1990–bugün (M4+) geniş
    const ayrac = sol + (G - sol - sag) * 0.3, bosluk = 10;
    const x = (t) => {
      const y = t.getUTCFullYear() + t.getUTCMonth() / 12 + t.getUTCDate() / 365;
      return y < 1990 ? sol + ((y - 1900) / 90) * (ayrac - sol - bosluk / 2)
        : ayrac + bosluk / 2 + ((y - 1990) / (son - 1990)) * (G - sag - ayrac - bosluk / 2);
    };
    const enUst = Math.max(7.5, Math.ceil((Math.max(0, ...olaylar.map((o) => o[0][3])) + 0.15) * 2) / 2);
    const yy = (m) => Y - alt - ((m - 4) / (enUst - 4)) * (Y - alt - ust);
    const dar = G < 370;
    const defs = el("defs", {}, svg);
    const desen = el("pattern", { id: "tarama", width: 5, height: 5, patternUnits: "userSpaceOnUse", patternTransform: "rotate(45)" }, defs);
    el("line", { x1: 0, y1: 0, x2: 0, y2: 5, stroke: "#d6cdbb", "stroke-width": 1.4 }, desen);
    // eşik altı (1990 öncesi M5,5 altı katalogda yok)
    el("rect", { x: sol, y: yy(5.5), width: ayrac - bosluk / 2 - sol, height: yy(4) - yy(5.5), class: "esik" }, svg);
    el("text", { x: (sol + ayrac - bosluk / 2) / 2, y: (yy(5.5) + yy(4)) / 2 + 3.5, "text-anchor": "middle", class: "esik-yazi" }, svg)
      .textContent = "kayıt yok";
    for (let m = 4; m <= enUst + 0.01; m += 1) {
      el("line", { x1: sol, x2: G - sag, y1: yy(m), y2: yy(m), class: m === 4 ? "taban" : "izgara" }, svg);
      el("text", { x: sol - 6, y: yy(m) + 3.5, "text-anchor": "end", class: "eksen" }, svg).textContent = m;
    }
    [[1900, "1900"], [1950, "1950"], [1990, "1990"], [2000, "2000"], [2010, "2010"], [2020, "2020"]].forEach(([y, s]) => {
      const px = x(new Date(Date.UTC(y, 0, 1)));
      el("text", { x: y === 1990 ? px + 1 : px, y: Y - 6, "text-anchor": y === 1900 ? "start" : "middle", class: "eksen" }, svg).textContent = s;
    });
    el("text", { x: sol, y: ust - 7, class: "donem" }, svg).textContent = dar ? "M5,5+" : "1900–1989 · M5,5+";
    el("text", { x: ayrac + bosluk / 2, y: ust - 7, class: "donem" }, svg).textContent = "1990'dan beri · M4+";
    el("line", { x1: ayrac, x2: ayrac, y1: ust - 2, y2: Y - alt, stroke: "#b8ad99", "stroke-dasharray": "2 3" }, svg);

    const sirali = olaylar.slice().sort((a, b) => a[0][3] - b[0][3]);
    mtNoktalar = sirali.map(([d, u, k]) => {
      const t = new Date(d[0] + ":00Z");
      const px = x(t), py = yy(d[3]), r = 1.8 + (d[3] - 4) * 1.55;
      const c = el("circle", { cx: px.toFixed(1), cy: py.toFixed(1), r: r.toFixed(1), class: "olay" + (d[3] >= 6 ? " b" : "") }, svg);
      return { px, py, r, d, u, k, c };
    });
    // en büyük üç olaya etiket: diğer etiketlere ve büyük noktalara binmeyen ilk konum seçilir
    const etiketler = [], buyukler = mtNoktalar.filter((p) => p.r >= 3);
    const carpar = (x0, y0, x1, y1, kendi) =>
      etiketler.some((e) => x0 < e.x1 + 3 && x1 > e.x0 - 3 && y0 < e.y1 + 2 && y1 > e.y0 - 2) ||
      buyukler.some((p) => p !== kendi && p.px + p.r > x0 && p.px - p.r < x1 && p.py + p.r > y0 && p.py - p.r < y1) ||
      x0 < sol || x1 > G - sag || y0 < ust - 2 || y1 > Y - alt;
    sirali.slice().reverse().slice(0, 8).forEach(([d]) => {
      if (etiketler.length >= 3) return;
      const n = mtNoktalar.find((p) => p.d === d);
      const metin = `M${ondalik(d[3])} · ${d[0].slice(0, 4)}`;
      const w = metin.length * 6.2, h = 11;
      const adaylar = [
        [n.px - w / 2, n.py - n.r - 4 - h],      // üstte
        [n.px - n.r - 5 - w, n.py - h / 2 - 1],  // solda
        [n.px + n.r + 5, n.py - h / 2 - 1],      // sağda
        [n.px - w / 2, n.py + n.r + 4],          // altta
      ];
      const yer = adaylar.find(([x0, y0]) => !carpar(x0, y0, x0 + w, y0 + h, n));
      if (!yer) return;
      etiketler.push({ x0: yer[0], y0: yer[1], x1: yer[0] + w, y1: yer[1] + h });
      el("text", { x: yer[0] + w / 2, y: yer[1] + h - 2, "text-anchor": "middle", class: "etk" }, svg).textContent = metin;
    });
    const say90 = olaylar.filter((o) => o[0][0] >= "1990").length;
    svg.setAttribute("aria-label", `Büyüklük-zaman grafiği: 100 km içinde ${olaylar.length} deprem, ${say90} tanesi 1990'dan sonra.` +
      (olaylar.length ? ` En büyüğü M${ondalik(sirali[sirali.length - 1][0][3])}, ${tarih(sirali[sirali.length - 1][0][0])}.` : ""));
    let onceki = null;
    const birak = () => { if (onceki) { onceki.c.classList.remove("on"); vurgula(null); onceki = null; } ipucuGizle(); };
    svg.addEventListener("mousemove", (e) => {
      const r = svg.getBoundingClientRect(), s = G / r.width;
      const mx = (e.clientX - r.left) * s, my = (e.clientY - r.top) * s;
      let en = null, ed = 12 * s;
      for (const p of mtNoktalar) {
        const dd = Math.hypot(p.px - mx, p.py - my) - p.r;
        if (dd < ed) { ed = dd; en = p; }
      }
      if (!en) return birak();
      if (en !== onceki) { birak(); en.c.classList.add("on"); vurgula(en.k); onceki = en; }
      ipucuGoster(depremHtml(en.d, en.u), e.clientX, e.clientY);
    });
    svg.addEventListener("mouseleave", birak);
  }
  new ResizeObserver(() => { if (mtVeri && !$("karne").hidden) mtCiz(mtVeri); }).observe(mt);

  // ---------- harita vurgusu ----------
  let vurgulu = null;
  function vurgula(k) {
    if (!yuklendi) return;
    if (vurgulu !== null) harita.setFeatureState({ source: "depremler", id: vurgulu }, { vurgu: false });
    vurgulu = k;
    if (k !== null) harita.setFeatureState({ source: "depremler", id: k }, { vurgu: true });
  }

  // ---------- seçim ----------
  let secili = -1, sonUz = null;
  function seciliTemizle() {
    if (!yuklendi) return;
    harita.removeFeatureState({ source: "depremler" });
    harita.removeFeatureState({ source: "ilceler" });
    vurgulu = null; uzerindeki = null;
  }
  function haritadaSec(n, uz, uc) {
    seciliTemizle();
    const i = ilceler[n];
    uz.forEach((u, k) => { if (u > meta.bolge) harita.setFeatureState({ source: "depremler", id: k }, { disarida: true }); });
    ilceler.forEach((_, m) => { if (m !== n) harita.setFeatureState({ source: "ilceler", id: m }, { soluk: true }); });
    kipAyarla("secim");
    harita.setFilter("secili", ["==", ["get", "n"], n]);
    harita.setFilter("secili-hale", ["==", ["get", "n"], n]);
    const [x0, y0, x1, y1] = i.kutu, dy = meta.bolge / KY, dx = meta.bolge / (111.32 * Math.cos(((y0 + y1) / 2) * Math.PI / 180));
    harita.fitBounds([[x0 - dx, y0 - dy], [x1 + dx, y1 + dy]], { padding: 16, duration: uc ? 1200 : 0, maxZoom: 10 });
  }
  function sec(n, { uc = false, odakla = false } = {}) {
    secili = n;
    const i = ilceler[n];
    const uz = (sonUz = uzaklikHesapla(n));
    const bolge = [];
    uz.forEach((u, k) => { if (u <= meta.bolge) bolge.push([depremler[k], u, k]); });
    const animasyon = uc && yuklendi;
    hazir.then(() => { if (secili === n) haritadaSec(n, uz, animasyon); });
    $("geri").hidden = false;

    $("giris").hidden = true;
    $("karne").hidden = false;
    $("k-ad").textContent = tamAd(i);
    $("k-il").textContent = i.ad === "Merkez" ? `${i.il} ili, merkez ilçe` : `${i.il} ili`;
    $("k-n4").textContent = sayi(i.n4_50);
    const fark = i.n4_50 / Math.max(1, meta.n4_ortanca);
    $("k-n4-not").textContent = `${sayi(meta.ilce_sayisi)} ilçe içinde ${sayi(i.sira)}. sırada. Türkiye'deki ilçelerin ortancası ${meta.n4_ortanca}` +
      (i.n4_50 === 0 ? "." : fark >= 1.5 ? `; bu ilçe onun ${ondalik(fark)} katı.` : fark <= 0.67 ? "; bu ilçe ortancanın altında." : "; bu ilçe ortancaya yakın.");
    $("k-n5").textContent = sayi(i.n5_100);

    const m6 = bolge.filter(([d]) => d[3] >= 6 && d[0] >= "1990").length;
    $("k-n5-not").textContent = m6 ? `Bunların ${m6} tanesi M6 ve üstü.` : "M6 ve üstü yok.";
    const enb = bolge.slice().sort((a, b) => b[0][3] - a[0][3] || a[1] - b[1]);
    if (enb.length) {
      const [d, u] = enb[0];
      $("k-enb").textContent = "M" + ondalik(d[3]);
      $("k-enb-not").textContent = `${tarih(d[0])}, ${u === 0 ? "ilçe sınırları içinde" : `ilçe sınırına ${km(u)}`}` +
        (u === 0 ? "" : ` (${yerAdi(d).replace(/ sınırına .*$/, "")} yakını)`);
    } else {
      $("k-enb").textContent = "—";
      $("k-enb-not").textContent = "100 km içinde kayıtlı deprem yok.";
    }

    const f = i.fay_ab ? faylar[i.fay_ab.i] : null;
    if (f) {
      $("k-fay").textContent = km(i.fay_ab.km);
      $("k-fay-not").textContent = `${f.z || "Adı verilmemiş bir fay"}${f.y ? `, ${f.y}` : ""}. ` +
        (i.fay_ab.km === 0 ? "İlçe sınırları içinden geçiyor. " : "") + `Güvenilirlik ${GUVEN[f.g]}.`;
    } else {
      $("k-fay").textContent = "—";
      $("k-fay-not").textContent = "300 km içinde A ya da B sınıfı fay yok.";
    }
    const digerleri = i.zonlar.filter(([k]) => !f || faylar[k].z !== f.z);
    const azKanitli = i.fay && faylar[i.fay.i].g === "C" && (!i.fay_ab || i.fay.km + 0.5 < i.fay_ab.km) ? faylar[i.fay.i] : null;
    const parcalar = [];
    if (digerleri.length) parcalar.push(`30 km içindeki diğer adlı faylar: ${digerleri.map(([k, u]) => `<b>${kacis(faylar[k].z)}</b> ${km(u)}`).join(", ")}.`);
    if (azKanitli) parcalar.push(`Az kanıtlı (C) bir fay ${km(i.fay.km)} uzakta.`);
    $("k-zonlar").innerHTML = parcalar.join(" ");
    $("k-zonlar").hidden = !parcalar.length;

    mtCiz(bolge);

    const ol = $("enbuyuk");
    ol.innerHTML = "";
    enb.slice(0, 5).forEach(([d, u, k]) => {
      const li = document.createElement("li");
      const b = document.createElement("button");
      b.type = "button";
      b.innerHTML = `<span class="m"><span class="gizli">M</span>${ondalik(d[3])}</span><span class="t">${tarih(d[0])} · ${u === 0 ? "ilçe içinde" : `ilçe sınırına ${km(u)}`}</span><span class="y">${kacis(yerAdi(d))} · ${d[4]} km derinlik</span>`;
      b.title = "Haritada göster";
      b.addEventListener("mouseenter", () => vurgula(k));
      b.addEventListener("mouseleave", () => vurgula(null));
      b.addEventListener("click", () => {
        vurgula(k);
        if (innerWidth <= 960) document.querySelector(".harita-alan").scrollIntoView({ behavior: "smooth", block: "start" });
        harita.easeTo({ center: [d[2], d[1]], zoom: Math.max(harita.getZoom(), 8.5), duration: 900 });
      });
      li.appendChild(b);
      ol.appendChild(li);
    });
    if (!enb.length) ol.innerHTML = "<li class='bos'>100 km içinde kayıtlı deprem yok.</li>";

    const url = new URL(location.href);
    url.searchParams.set("ilce", anahtarOf(i));
    history.replaceState(null, "", url);
    document.title = `${tamAd(i)}, ${i.il} · İlçe Deprem Karnesi`;
    $("durum").textContent = `${tamAd(i)}, ${i.il} karnesi gösteriliyor.`;
    $("panel").scrollTop = 0;
    if (odakla) $("k-ad").focus({ preventScroll: innerWidth > 960 });
    if (uc && innerWidth <= 960) $("karne").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }

  function turkiye() {
    secili = -1; sonUz = null;
    if (yuklendi) {
      seciliTemizle();
      kipAyarla("genel");
      harita.setFilter("secili", ["==", ["get", "n"], -1]);
      harita.setFilter("secili-hale", ["==", ["get", "n"], -1]);
      harita.fitBounds(TURKIYE, { padding: 24, duration: 1000 });
    }
    $("geri").hidden = true;
    $("karne").hidden = true;
    $("giris").hidden = false;
    const url = new URL(location.href);
    url.searchParams.delete("ilce");
    history.replaceState(null, "", url);
    document.title = "İlçe Deprem Karnesi";
    $("durum").textContent = "Türkiye görünümüne dönüldü.";
    kutu.focus();
  }
  $("geri").addEventListener("click", turkiye);

  $("paylas").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(location.href);
      $("paylas-durum").textContent = "Bağlantı kopyalandı.";
    } catch {
      $("paylas-durum").textContent = location.href;
    }
    clearTimeout($("paylas").t);
    $("paylas").t = setTimeout(() => ($("paylas-durum").textContent = ""), 3000);
  });

  // ---------- arama ----------
  const kutu = $("ara-kutu"), liste = $("ara-liste");
  const anahtarlar = ilceler.map((i) => sade(`${tamAd(i)} ${i.il}`));
  let sonuclar = [], imlec = -1;
  function listeyiCiz(bos) {
    liste.innerHTML = "";
    sonuclar.forEach((n, k) => {
      const li = document.createElement("li");
      li.setAttribute("role", "option");
      li.id = "secenek-" + k;
      li.setAttribute("aria-selected", k === imlec ? "true" : "false");
      li.innerHTML = `${kacis(tamAd(ilceler[n]))} <span>${kacis(ilceler[n].il)}</span>`;
      li.addEventListener("mousedown", (e) => { e.preventDefault(); kapat(); kutu.value = ""; sec(n, { uc: true, odakla: true }); });
      liste.appendChild(li);
    });
    if (bos) {
      const li = document.createElement("li");
      li.className = "bos"; li.textContent = "Eşleşen ilçe yok";
      li.setAttribute("role", "option"); li.setAttribute("aria-disabled", "true"); li.id = "secenek-yok";
      liste.appendChild(li);
    }
    liste.hidden = !sonuclar.length && !bos;
    if (!liste.hidden) $("durum").textContent = bos ? "Eşleşen ilçe yok." : `${sonuclar.length} ilçe bulundu.`;
    kutu.setAttribute("aria-expanded", String(!liste.hidden));
    if (imlec >= 0) { kutu.setAttribute("aria-activedescendant", "secenek-" + imlec); $("secenek-" + imlec).scrollIntoView({ block: "nearest" }); }
    else kutu.removeAttribute("aria-activedescendant");
  }
  function kapat() { sonuclar = []; imlec = -1; listeyiCiz(false); }
  kutu.addEventListener("input", () => {
    const q = sade(kutu.value.trim());
    if (!q) return kapat();
    const parcalar = q.split(/[\s,/]+/).filter(Boolean);
    const puanli = [];
    anahtarlar.forEach((a, n) => {
      if (!parcalar.every((p) => a.includes(p))) return;
      const ad = sade(tamAd(ilceler[n])), il = sade(ilceler[n].il);
      const puan = ad === parcalar[0] ? 0 : ad.startsWith(parcalar[0]) ? 1 : il.startsWith(parcalar[0]) ? 2 : 3;
      puanli.push([puan, n]);
    });
    puanli.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    sonuclar = puanli.slice(0, 12).map((p) => p[1]);
    imlec = sonuclar.length ? 0 : -1;
    listeyiCiz(!sonuclar.length);
  });
  kutu.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" && sonuclar.length) { imlec = (imlec + 1) % sonuclar.length; listeyiCiz(); e.preventDefault(); }
    else if (e.key === "ArrowUp" && sonuclar.length) { imlec = (imlec - 1 + sonuclar.length) % sonuclar.length; listeyiCiz(); e.preventDefault(); }
    else if (e.key === "Enter" && imlec >= 0) { const n = sonuclar[imlec]; kapat(); kutu.value = ""; sec(n, { uc: true, odakla: true }); }
    else if (e.key === "Escape") { kapat(); }
  });
  kutu.addEventListener("blur", () => setTimeout(kapat, 150));

  // ---------- sıralama ----------
  const ilk = ilceler.map((_, n) => n).sort((a, b) => ilceler[b].n4_50 - ilceler[a].n4_50 || a - b).slice(0, 15);
  const tepeN = ilceler[ilk[0]].n4_50;
  ilk.forEach((n) => {
    const i = ilceler[n];
    const li = document.createElement("li");
    li.innerHTML = `<button type="button"><span class="no">${i.sira}.</span><span class="ad">${kacis(tamAd(i))} <small>${kacis(i.il)}</small></span>` +
      `<span class="cubuk" style="width:${Math.max(3, (84 * i.n4_50) / tepeN).toFixed(1)}px"></span><span class="n">${sayi(i.n4_50)}</span></button>`;
    li.firstChild.addEventListener("click", () => sec(n, { uc: true }));
    $("siralama").appendChild(li);
  });

  const bul = (anahtar) => ilceler.findIndex((i) => anahtarOf(i) === anahtar);
  document.querySelectorAll(".ornekler button").forEach((b) => b.addEventListener("click", () => { const n = bul(b.dataset.ilce); if (n >= 0) sec(n, { uc: true }); }));

  // ---------- başlangıç ----------
  const istek = new URL(location.href).searchParams.get("ilce");
  const bas = istek ? bul(istek) : -1;
  if (bas >= 0) sec(bas);
  window.karne = { sec, ilceler, harita, uzaklikHesapla, turkiye };
})();
