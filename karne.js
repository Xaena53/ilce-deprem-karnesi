"use strict";
(async function () {
  const NS = "http://www.w3.org/2000/svg";
  const $ = (id) => document.getElementById(id);
  const KY = 110.57; // km / derece enlem
  const AYLAR = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
  const GUVEN = { A: "A: kanıtlanmış aktif", B: "B: belirgin yüzey izi", C: "C: az kanıtlı" };
  const TURKIYE = [[25.6, 35.8], [44.9, 42.15]];
  const AZ_HAREKET = matchMedia("(prefers-reduced-motion: reduce)");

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
  const SON_YIL = +meta.katalog_son.slice(0, 4);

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
  // ondalık yıl: 2023-02-06 → 2023,10
  const yilKesri = (t) => { const y = +t.slice(0, 4), a = +t.slice(5, 7), g = +t.slice(8, 10); return y + (a - 1) / 12 + (g - 1) / 365.25; };
  const SINIR = meta.sinirlar;
  const RENK = ["--s0", "--s1", "--s2", "--s3", "--s4", "--s5"].map((v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim());
  const masaustu = () => innerWidth > 960;

  // ---------- ipucu ----------
  const ipucu = $("ipucu");
  function ipucuGoster(html, x, y) {
    ipucu.innerHTML = html;
    ipucu.hidden = false;
    const r = ipucu.getBoundingClientRect();
    let px = x + 16, py = y + 16;
    if (px + r.width > innerWidth - 8) px = x - r.width - 16;
    if (py + r.height > innerHeight - 8) py = y - r.height - 16;
    ipucu.style.left = Math.max(8, px) + "px";
    ipucu.style.top = Math.max(8, py) + "px";
  }
  const ipucuGizle = () => (ipucu.hidden = true);
  const depremHtml = (d, u) =>
    `<b>M${ondalik(d[3])}</b> · ${tarih(d[0])}<br>${kacis(yerAdi(d))}<br><small>derinlik ${d[4]} km · ${kacis(d[5] || "")}${u !== undefined ? ` · seçili ilçeye ${km(u)}` : ""}</small>`;
  const fayHtml = (f) =>
    `<b>${kacis(f.z || "Adı verilmemiş fay")}</b><br>${kacis(f.y || "hareket türü bilinmiyor")}<br><small>güvenilirlik ${kacis(GUVEN[f.g])}${f.k ? `<br>kaynak: ${kacis(f.k)}` : ""}</small>`;

  // ---------- sismogram izi üretici ----------
  // Sabit tohumlu gürültü + her deprem için sönümlü salınım. Genlik büyüklükle üstel artar (log ölçek).
  function tohumlu(s) { s = (s % 2147483646) + 1; return () => ((s = (s * 16807) % 2147483647) / 2147483647) - 0.5; }
  function izUret(genislik, olaylar, genlik, tohum, adim = 0.5, gurultu = 0.9) {
    const N = Math.ceil(genislik / adim) + 1, ys = new Float32Array(N), r = tohumlu(tohum);
    for (let k = 0; k < N; k++) ys[k] = r() * gurultu;
    const parcalar = [];
    for (const o of olaylar) {
      const A = genlik(o.m), sure = 2.2 + 3 * Math.pow(Math.max(0, o.m - 3.7), 1.5);
      const tau = sure / 3.4, faz = (o.m * 7.3) % 6.28;
      const bas = Math.max(0, Math.floor(o.x / adim)), son = Math.min(N, bas + Math.ceil((sure * 1.8) / adim));
      for (let k = bas; k < son; k++) {
        const t = (k - bas) * adim, zarf = (t / tau) * Math.exp(1 - t / tau);
        ys[k] += A * zarf * Math.sin((2 * Math.PI * t) / 1.8 + faz);
      }
      parcalar.push({ ...o, bas, son, sure });
    }
    return { ys, parcalar, adim };
  }
  const yolYaz = (ys, adim, x0, y0, bas = 0, son = ys.length) => {
    let d = "";
    for (let k = bas; k < son; k++) d += (k === bas ? "M" : "L") + (x0 + k * adim).toFixed(1) + " " + (y0 + ys[k]).toFixed(1);
    return d;
  };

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
  const KEMIK = "#ebebeb", ZEMIN = "#000000", KIZIL = "#e8003d";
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
      { id: "kara", type: "background", paint: { "background-color": "#161616" } },
      { id: "ilce-dolgu", type: "fill", source: "ilceler", paint: { "fill-color": dolguRengi, "fill-opacity": 0.9 } },
      { id: "kabartma", type: "hillshade", source: "dem",
        paint: { "hillshade-exaggeration": 0.6, "hillshade-shadow-color": "rgba(0,0,0,0.62)", "hillshade-highlight-color": "rgba(255,255,255,0.15)",
          "hillshade-accent-color": "rgba(0,0,0,0.35)", "hillshade-illumination-direction": 315 } },
      { id: "su", type: "fill", source: "omt", "source-layer": "water",
        filter: ["!=", ["get", "brunnel"], "tunnel"], paint: { "fill-color": "#060606" } },
      { id: "akarsu", type: "line", source: "omt", "source-layer": "waterway", minzoom: 6.5,
        filter: ["==", ["get", "class"], "river"],
        paint: { "line-color": "#1d1d1d", "line-width": ["interpolate", ["linear"], ["zoom"], 6.5, 0.5, 10, 1.6] } },
      { id: "yol", type: "line", source: "omt", "source-layer": "transportation", minzoom: 7,
        filter: ["match", ["get", "class"], ["motorway", "trunk", "primary"], true, false],
        paint: { "line-color": "rgba(235,235,235,0.12)", "line-width": ["interpolate", ["linear"], ["zoom"], 7, 0.4, 11, 1.6] } },
      { id: "ilce-cizgi", type: "line", source: "ilceler",
        paint: { "line-color": "rgba(0,0,0,0.55)", "line-width": ["interpolate", ["linear"], ["zoom"], 5, 0.25, 8, 0.8, 11, 1.4] } },
      { id: "il-cizgi", type: "line", source: "iller",
        paint: { "line-color": "rgba(235,235,235,0.2)", "line-width": ["interpolate", ["linear"], ["zoom"], 5, 0.5, 9, 1.2] } },
      { id: "ulke", type: "line", source: "omt", "source-layer": "boundary",
        filter: ["all", ["==", ["get", "admin_level"], 2], ["!=", ["get", "maritime"], 1]],
        paint: { "line-color": "#5a5a5a", "line-width": ["interpolate", ["linear"], ["zoom"], 5, 0.7, 9, 1.3], "line-dasharray": [4, 2] } },
      { id: "fay-c", type: "line", source: "faylar", filter: ["==", ["get", "g"], "C"],
        layout: { "line-cap": "round" },
        paint: { "line-color": "#9a9a9a", "line-opacity": 0.6, "line-width": ["interpolate", ["linear"], ["zoom"], 5, 0.5, 9, 1.2, 12, 1.8],
          "line-dasharray": [2.5, 1.8] } },
      { id: "fay-ab", type: "line", source: "faylar", filter: ["!=", ["get", "g"], "C"],
        layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": KEMIK, "line-opacity": 0.92, "line-width": ["interpolate", ["linear"], ["zoom"], 5, 0.8, 9, 1.9, 12, 2.8] } },
      { id: "secili-hale", type: "line", source: "ilceler", filter: ["==", ["get", "n"], -1],
        paint: { "line-color": ZEMIN, "line-width": 6, "line-opacity": 0.85 } },
      { id: "secili", type: "line", source: "ilceler", filter: ["==", ["get", "n"], -1],
        paint: { "line-color": KEMIK, "line-width": 2.2 } },
      { id: "uzerinde", type: "line", source: "ilceler",
        paint: { "line-color": KEMIK, "line-width": 1.3, "line-opacity": ["case", ["boolean", ["feature-state", "uzerinde"], false], 0.9, 0] } },
      { id: "deprem", type: "circle", source: "depremler",
        layout: { "circle-sort-key": ["get", "m"] },
        paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"],
          5, ["+", 1.2, ["*", ["-", ["get", "m"], 4], 1.7]],
          9, ["+", 2.6, ["*", ["-", ["get", "m"], 4], 4.2]]] } },
      { id: "kasaba", type: "symbol", source: "omt", "source-layer": "place", minzoom: 8,
        filter: ["==", ["get", "class"], "town"],
        layout: { "text-field": adIfadesi, "text-font": ["Noto Sans Regular"], "text-size": 11 },
        paint: { "text-color": "#a8a8a8", "text-halo-color": "rgba(0,0,0,0.85)", "text-halo-width": 1.3 } },
      { id: "sehir", type: "symbol", source: "omt", "source-layer": "place", minzoom: 5.2,
        filter: ["==", ["get", "class"], "city"],
        layout: { "text-field": adIfadesi, "text-font": ["Noto Sans Bold"], "text-size": ["interpolate", ["linear"], ["zoom"], 5, 10.5, 9, 13.5],
          "text-letter-spacing": 0.03 },
        paint: { "text-color": "#ebebeb", "text-halo-color": "rgba(0,0,0,0.88)", "text-halo-width": 1.5 } },
      { id: "ulke-ad", type: "symbol", source: "omt", "source-layer": "place",
        filter: ["all", ["==", ["get", "class"], "country"], ["!=", ["get", "iso_a2"], "TR"]],
        layout: { "text-field": adIfadesi, "text-font": ["Noto Sans Regular"], "text-size": 11, "text-transform": "uppercase", "text-letter-spacing": 0.2 },
        paint: { "text-color": "#666666", "text-halo-color": "rgba(0,0,0,0.8)", "text-halo-width": 1 } },
    ],
  };

  // ---------- görünüm kipleri ----------
  // genel: renk ölçeği öne çıkar, büyük depremler yalnız halka olarak görünür
  // secim: renk ölçeği soluklaşır, seçili ilçenin 100 km çevresindeki depremler dolu daire olur
  const vurguMu = ["boolean", ["feature-state", "vurgu"], false];
  const disaridaMi = ["boolean", ["feature-state", "disarida"], false];
  const KIP = {
    genel: {
      "ilce-dolgu": { "fill-opacity": 0.9 },
      deprem: {
        "circle-color": KEMIK, "circle-opacity": 0,
        "circle-stroke-color": KEMIK, "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 5, 0.9, 9, 1.3],
        "circle-stroke-opacity": ["interpolate", ["linear"], ["zoom"], 5, ["case", [">=", ["get", "m"], 6.5], 0.8, 0], 6, ["case", [">=", ["get", "m"], 6], 0.85, 0], 7.2, ["case", [">=", ["get", "m"], 5], 0.85, 0.5]],
      },
    },
    secim: {
      "ilce-dolgu": { "fill-opacity": ["case", ["boolean", ["feature-state", "soluk"], false], 0.1, 0.5] },
      deprem: {
        "circle-color": ["case", vurguMu, KEMIK, [">=", ["get", "m"], 6], "#ff5577", KIZIL],
        "circle-opacity": ["case", vurguMu, 1, disaridaMi, 0.14, 0.82],
        "circle-stroke-color": ["case", vurguMu, KIZIL, ZEMIN],
        "circle-stroke-width": ["case", vurguMu, 3, 0.9],
        "circle-stroke-opacity": ["case", vurguMu, 1, disaridaMi, 0.2, 0.9],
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

  // lejant ve geri düğmesi haritanın köşelerinde: kadraj onlara yer bırakır
  const bosluk = (genel) => (masaustu() ? { top: genel ? 40 : 64, left: 40, right: 64, bottom: genel ? 110 : 40 } : 16);
  const harita = new maplibregl.Map({
    container: "harita", style: STIL, bounds: TURKIYE, fitBoundsOptions: { padding: bosluk(true) },
    minZoom: 3.5, maxZoom: 12, dragRotate: false, pitchWithRotate: false, touchPitch: false,
    attributionControl: { compact: true }, maxBounds: [[14, 27], [56, 50]],
    // dar ekranda harita sayfanın kaydırılmasını yutmasın: tek parmak sayfayı, iki parmak haritayı kaydırır
    cooperativeGestures: !masaustu(),
    locale: {
      "CooperativeGesturesHandler.WindowsHelpText": "Haritayı yakınlaştırmak için Ctrl tuşuna basılı tutup kaydırın",
      "CooperativeGesturesHandler.MacHelpText": "Haritayı yakınlaştırmak için ⌘ tuşuna basılı tutup kaydırın",
      "CooperativeGesturesHandler.MobileHelpText": "Haritayı kaydırmak için iki parmak kullanın",
      "NavigationControl.ZoomIn": "Yakınlaştır", "NavigationControl.ZoomOut": "Uzaklaştır",
      "AttributionControl.ToggleAttribution": "Kaynakları göster",
    },
  });
  harita.touchZoomRotate.disableRotation();
  harita.keyboard.disableRotation();
  harita.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
  let yuklendi = false;
  const hazir = new Promise((tamam) => harita.on("load", () => {
    yuklendi = true;
    $("yukleniyor").hidden = true;
    // harita dar olduğunda kaynak satırı lejantın üstüne binmesin: kapalı başlasın (ⓘ ile açılır)
    if (harita.getContainer().clientWidth < 1000) document.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show");
    tamam();
  }));

  const tuval = harita.getCanvas();
  let uzerindeki = null;
  // genel kipte halkanın çizildiği eşikle aynı: z<5,3 için M6,5+, sonra M6+, z≥6,6'da hepsi
  const gorunur = (m) => kip === "secim" || harita.getZoom() >= 6.6 || m >= (harita.getZoom() < 5.3 ? 6.5 : 6);
  function noktadakiler(p) {
    const kutu = [[p.x - 5, p.y - 5], [p.x + 5, p.y + 5]];
    const d = harita.queryRenderedFeatures(kutu, { layers: ["deprem"] })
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

  // ---------- sismogram (helikorder): her satır bir on yıl ----------
  const heli = $("heli");
  let heliVeri = null;
  function heliCiz(olaylar, tohum, yaz = false) {
    heliVeri = [olaylar, tohum];
    heli.innerHTML = "";
    const G = Math.max(300, heli.clientWidth || 416);
    const sol = 40, sag = 10, ust = 14, satirY = 22, ilkOn = 1900, sonOn = Math.floor(SON_YIL / 10) * 10;
    const satirlar = (sonOn - ilkOn) / 10 + 1, W = G - sol - sag;
    const Y = ust + satirlar * satirY + 26;
    const svg = el("svg", { viewBox: `0 0 ${G} ${Y}`, width: G, height: Y, role: "img" }, heli);
    const tabanY = (r) => ust + r * satirY + satirY / 2;
    const genlik = (m) => Math.min(satirY * 3.4, 1.5 * Math.pow(10, 0.45 * (m - 4)));
    // kâğıt: yıl çizgileri
    for (let y = 0; y <= 10; y++) {
      const x = sol + (W * y) / 10;
      el("line", { x1: x, x2: x, y1: ust - 4, y2: tabanY(satirlar - 1) + satirY / 2, class: "kagit" }, svg);
      if (y < 10) el("text", { x: x + W / 20, y: Y - 6, "text-anchor": "middle", class: "yil" }, svg).textContent = y;
    }
    el("text", { x: sol - 8, y: Y - 6, "text-anchor": "end", class: "yil" }, svg).textContent = "+yıl";
    // 1990 öncesi / sonrası ayracı
    const ayracY = tabanY((1990 - ilkOn) / 10) - satirY / 2;
    el("line", { x1: sol - 34, x2: G, y1: ayracY, y2: ayracY, class: "ayrac" }, svg);
    // izler kâğıdın kenarında kesilir: büyük depremler komşu satırlara taşar ama alttaki yazılara binmez
    const kirp = "heli-kirp-" + Math.random().toString(36).slice(2, 8);
    el("rect", { x: sol - 2, y: 0, width: W + sag + 2, height: tabanY(satirlar - 1) + satirY * 0.9 }, el("clipPath", { id: kirp }, el("defs", {}, svg)));
    const izKatman = el("g", { "clip-path": `url(#${kirp})` }, svg);

    const izler = [], kizillar = [], parcaHepsi = [];
    for (let r = 0; r < satirlar; r++) {
      const onYil = ilkOn + r * 10, y0 = tabanY(r);
      el("text", { x: sol - 8, y: y0 + 3.5, "text-anchor": "end", class: "yil" }, svg).textContent = onYil;
      const bu = olaylar.filter(([d]) => { const t = yilKesri(d[0]); return t >= onYil && t < onYil + 10; })
        .map(([d, u, k]) => ({ x: ((yilKesri(d[0]) - onYil) / 10) * W, m: d[3], d, u, k }));
      // son satırda kalem bugüne kadar yazar
      const bitis = onYil === sonOn ? ((yilKesri(meta.katalog_son) - onYil) / 10) * W : W;
      const { ys, parcalar, adim } = izUret(bitis, bu, genlik, tohum * 31 + r);
      izler.push(el("path", { d: yolYaz(ys, adim, sol, y0), class: "iz" + (onYil < 1990 ? " eski" : "") }, izKatman));
      parcalar.forEach((p) => {
        p.satir = r; p.x0 = sol + p.x; p.y0 = y0;
        parcaHepsi.push(p);
        if (p.m >= 6) kizillar.push([el("path", { d: yolYaz(ys, adim, sol, y0, p.bas, p.son), class: "iz buyuk" }, izKatman), r, p.x / W]);
      });
      if (onYil === sonOn) el("circle", { cx: sol + bitis, cy: y0, r: 2.6, class: "isaret" }, svg);
    }
    // en büyük üç depreme etiket: patlamanın sağında, satır tabanının üstünde
    const etiketler = [];
    parcaHepsi.slice().sort((a, b) => b.m - a.m).slice(0, 6).forEach((p) => {
      if (etiketler.length >= 3 || p.m < 5) return;
      const metin = `M${ondalik(p.m)} · ${p.d[0].slice(0, 4)}`, w = metin.length * 6.3;
      let lx = p.x0 + p.sure * 1.3 + 4;
      if (lx + w > G) lx = p.x0 - w - 6;
      const ly = p.y0 - 6;
      if (etiketler.some((e) => Math.abs(e.y - ly) < 12 && lx < e.x + e.w + 6 && lx + w > e.x - 6)) return;
      etiketler.push({ x: lx, y: ly, w });
      el("text", { x: lx, y: ly, class: "etk" }, svg).textContent = metin;
    });

    const sayi90 = olaylar.filter((o) => o[0][0] >= "1990").length;
    const enb = parcaHepsi.reduce((a, b) => (!a || b.m > a.m ? b : a), null);
    svg.setAttribute("aria-label", `Sismogram, 1900'den ${SON_YIL}'ye: 100 km içinde ${olaylar.length} deprem, ${sayi90} tanesi 1990'dan sonra.` +
      (enb ? ` En büyüğü M${ondalik(enb.m)}, ${tarih(enb.d[0])}.` : ""));

    // kalem yazıyor: satırlar soldan sağa sırayla çizilir
    if (yaz && !AZ_HAREKET.matches) {
      izler.forEach((p, r) => {
        const L = p.getTotalLength();
        p.style.strokeDasharray = L;
        p.animate([{ strokeDashoffset: L }, { strokeDashoffset: 0 }], { duration: 520, delay: 120 + r * 70, easing: "cubic-bezier(.4,.1,.3,1)", fill: "backwards" });
      });
      // büyük depremlerin kızıl izi, kalem o noktaya varınca belirir
      kizillar.forEach(([p, r, f]) => p.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, delay: 120 + r * 70 + 520 * f, fill: "backwards" }));
    }

    // üzerine gelince: satırdaki en yakın deprem
    const imlec = el("line", { class: "imlec", y1: 0, y2: 0, x1: 0, x2: 0, opacity: 0 }, svg);
    let onceki = null;
    const birak = () => { imlec.setAttribute("opacity", 0); if (onceki) { vurgula(null); onceki = null; } ipucuGizle(); };
    svg.addEventListener("mousemove", (e) => {
      const r = svg.getBoundingClientRect(), s = G / r.width;
      const mx = (e.clientX - r.left) * s, my = (e.clientY - r.top) * s;
      const satir = Math.round((my - ust - satirY / 2) / satirY);
      let en = null, ed = 7;
      for (const p of parcaHepsi) {
        if (p.satir !== satir) continue;
        const dd = mx < p.x0 ? p.x0 - mx : mx > p.x0 + p.sure * 1.4 ? mx - p.x0 - p.sure * 1.4 : 0;
        if (dd < ed || (dd === ed && en && p.m > en.m) || (dd === 0 && en && ed === 0 && p.m > en.m)) { ed = dd; en = p; }
      }
      if (!en) return birak();
      imlec.setAttribute("x1", en.x0); imlec.setAttribute("x2", en.x0);
      imlec.setAttribute("y1", en.y0 - satirY * 0.7); imlec.setAttribute("y2", en.y0 + satirY * 0.7);
      imlec.setAttribute("opacity", 1);
      if (en !== onceki) { vurgula(en.k); onceki = en; }
      ipucuGoster(depremHtml(en.d, en.u), e.clientX, e.clientY);
    });
    svg.addEventListener("mouseleave", birak);
  }
  new ResizeObserver(() => { if (heliVeri && !$("karne").hidden) heliCiz(...heliVeri); }).observe(heli);

  // ---------- Türkiye şeridi: 973 ilçe içinde bu ilçenin yeri ----------
  const serit = $("serit");
  let seritN = -1;
  function seritCiz(n) {
    seritN = n;
    serit.innerHTML = "";
    const G = Math.max(280, serit.clientWidth || 416), Y = 58, sol = 2, sag = 2;
    const tepe = Math.max(...ilceler.map((i) => i.n4_50));
    const x = (v) => sol + (Math.log1p(v) / Math.log1p(tepe)) * (G - sol - sag);
    const svg = el("svg", { viewBox: `0 0 ${G} ${Y}`, width: G, height: Y, role: "img",
      "aria-label": `Türkiye'deki ${meta.ilce_sayisi} ilçe arasında ${ilceler[n].n4_50} depremle ${ilceler[n].sira}. sırada; ortanca ${meta.n4_ortanca}.` }, serit);
    let d = "";
    for (const i of ilceler) { const px = x(i.n4_50).toFixed(1); d += `M${px} 20V34`; }
    el("path", { d, class: "tik" }, svg);
    const om = x(meta.n4_ortanca);
    el("line", { x1: om, x2: om, y1: 16, y2: 38, class: "ortanca" }, svg);
    const sx = x(ilceler[n].n4_50);
    el("line", { x1: sx, x2: sx, y1: 8, y2: 40, class: "secili" }, svg);
    const ad = `${tamAd(ilceler[n])} · ${sayi(ilceler[n].n4_50)}`;
    const capa = sx > G * 0.75 ? "end" : sx < G * 0.25 ? "start" : "middle";
    el("text", { x: sx, y: 4, "text-anchor": capa, class: "secili-yazi", "dominant-baseline": "hanging" }, svg).textContent = ad;
    const altYazi = `ortanca ${meta.n4_ortanca}`;
    if (Math.abs(om - sx) > 60) el("text", { x: om, y: 50, "text-anchor": "middle" }, svg).textContent = altYazi;
    [[0, "0"], [10, "10"], [100, "100"], [tepe, `${tepe}`]].forEach(([v, s], k) => {
      if (Math.abs(x(v) - om) < 34 && Math.abs(om - sx) > 60) return;
      el("text", { x: x(v), y: 50, "text-anchor": k === 0 ? "start" : k === 3 ? "end" : "middle" }, svg).textContent = s;
    });
  }
  new ResizeObserver(() => { if (seritN >= 0 && !$("karne").hidden) seritCiz(seritN); }).observe(serit);

  // ---------- fay simgesi (jeoloji haritası gösterimi) ----------
  function fayTuru(y) {
    if (!y) return "";
    if (y.startsWith("sağ yanal")) return "D";
    if (y.startsWith("sol yanal")) return "S";
    if (y.startsWith("normal")) return "N";
    if (y.startsWith("ters")) return "R";
    if (y.startsWith("bindirme")) return "T";
    return "";
  }
  function simgeCiz(tur) {
    const s = $("fay-simge");
    s.innerHTML = "";
    el("path", { d: "M4 20H60", class: "hat" }, s);
    if (tur === "D" || tur === "S") {
      const sag = tur === "D";
      el("path", { d: sag ? "M14 11H44M39 7L44 11" : "M50 11H20M25 7L20 11", class: "ok" }, s);
      el("path", { d: sag ? "M50 29H20M25 33L20 29" : "M14 29H44M39 33L44 29", class: "ok" }, s);
    } else if (tur === "N") {
      [12, 24, 36, 48].forEach((x) => el("path", { d: `M${x} 20V28`, class: "ok" }, s));
      [12, 24, 36, 48].forEach((x) => el("circle", { cx: x, cy: 29.5, r: 1.8, class: "dis" }, s));
    } else if (tur === "R" || tur === "T") {
      [10, 26, 42].forEach((x) => el("path", { d: `M${x} 20L${x + 6} ${tur === "T" ? 10 : 12}L${x + 12} 20Z`, class: "dis" }, s));
    }
  }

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
    harita.fitBounds([[x0 - dx, y0 - dy], [x1 + dx, y1 + dy]], { padding: bosluk(), duration: uc ? 1400 : 0, maxZoom: 10 });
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
    const karne = $("karne");
    karne.hidden = false;
    karne.classList.remove("gelis"); void karne.offsetWidth; karne.classList.add("gelis");

    $("k-ad").textContent = tamAd(i);
    $("k-il").textContent = i.ad === "Merkez" ? `${i.il} ili, merkez ilçe` : `${i.il} ili`;
    $("k-koord").textContent = `${ondalik(i.lat, 2)}° K  ${ondalik(i.lon, 2)}° D`;

    heliCiz(bolge, n + 1, true);

    $("k-n4").textContent = sayi(i.n4_50);
    const fark = i.n4_50 / Math.max(1, meta.n4_ortanca);
    $("k-n4-not").textContent = `${sayi(meta.ilce_sayisi)} ilçe içinde ${sayi(i.sira)}. sırada.`;
    $("k-n4-sira").textContent = `Her çizgi bir ilçe (logaritmik ölçek). Türkiye'deki ilçelerin ortancası ${meta.n4_ortanca}` +
      (i.n4_50 === 0 ? "." : fark >= 1.5 ? `; ${tamAd(i)} onun ${ondalik(fark)} katı.` : fark <= 0.67 ? `; ${tamAd(i)} ortancanın altında.` : `; ${tamAd(i)} ortancaya yakın.`);
    seritCiz(n);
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
      simgeCiz(fayTuru(f.y));
      $("k-fay-ad").textContent = f.z || "Adı verilmemiş fay";
      $("k-fay-tur").textContent = f.y || "hareket türü bilinmiyor";
      $("k-fay").textContent = km(i.fay_ab.km);
      $("k-fay-kisa").textContent = f.z || "Adı verilmemiş fay";
      $("k-fay-not").textContent = (i.fay_ab.km === 0 ? "İlçe sınırları içinden geçiyor. " : "") + `Güvenilirlik ${GUVEN[f.g]}.` +
        (f.k ? ` Kaynak: ${f.k}.` : "");
    } else {
      simgeCiz("");
      $("k-fay-ad").textContent = "Yakında kanıtlı fay yok";
      $("k-fay-tur").textContent = "";
      $("k-fay").textContent = "—";
      $("k-fay-kisa").textContent = "300 km içinde yok";
      $("k-fay-not").textContent = "300 km içinde A ya da B sınıfı fay yok.";
    }
    const digerleri = i.zonlar.filter(([k]) => !f || faylar[k].z !== f.z);
    const azKanitli = i.fay && faylar[i.fay.i].g === "C" && (!i.fay_ab || i.fay.km + 0.5 < i.fay_ab.km) ? faylar[i.fay.i] : null;
    const parcalar = [];
    if (digerleri.length) parcalar.push(`30 km içindeki diğer adlı faylar: ${digerleri.map(([k, u]) => `<b>${kacis(faylar[k].z)}</b> ${km(u)}`).join(", ")}.`);
    if (azKanitli) parcalar.push(`Az kanıtlı (C) bir fay ${km(i.fay.km)} uzakta.`);
    $("k-zonlar").innerHTML = parcalar.join(" ");
    $("k-zonlar").hidden = !parcalar.length;

    const ol = $("enbuyuk");
    ol.innerHTML = "";
    enb.slice(0, 5).forEach(([d, u, k]) => {
      const li = document.createElement("li");
      const b = document.createElement("button");
      b.type = "button";
      b.innerHTML = `<span class="m"><span class="gizli">M</span>${ondalik(d[3])}</span>` +
        `<span><span class="t">${tarih(d[0])} · ${u === 0 ? "ilçe içinde" : `ilçe sınırına ${km(u)}`}</span><span class="y">${kacis(yerAdi(d))} · ${d[4]} km derinlik</span></span>`;
      b.addEventListener("mouseenter", () => vurgula(k));
      b.addEventListener("mouseleave", () => vurgula(null));
      b.addEventListener("click", () => {
        vurgula(k);
        if (!masaustu()) $("harita").scrollIntoView({ behavior: AZ_HAREKET.matches ? "auto" : "smooth", block: "center" });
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
    if (odakla) $("k-ad").focus({ preventScroll: masaustu() });
    if (uc && !masaustu()) karne.scrollIntoView({ behavior: AZ_HAREKET.matches ? "auto" : "smooth" });
  }

  function turkiye() {
    secili = -1; sonUz = null;
    if (yuklendi) {
      seciliTemizle();
      kipAyarla("genel");
      harita.setFilter("secili", ["==", ["get", "n"], -1]);
      harita.setFilter("secili-hale", ["==", ["get", "n"], -1]);
      harita.fitBounds(TURKIYE, { padding: bosluk(true), duration: 1100 });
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
    else if (e.key === "Escape") { kapat(); kutu.blur(); }
  });
  kutu.addEventListener("blur", () => setTimeout(kapat, 150));
  // "/" ile aramaya geç
  addEventListener("keydown", (e) => {
    if (e.key === "/" && document.activeElement !== kutu && !/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) { e.preventDefault(); kutu.focus(); }
  });

  // ---------- giriş: Türkiye geneli ----------
  const icerde90 = depremler.filter((d) => d[7] === 0 && d[0] >= "1990" && d[3] >= 4);
  const icerdeEnb = depremler.filter((d) => d[7] === 0).reduce((a, b) => (b[3] > a[3] ? b : a));
  const kanitli = faylar.filter((f) => f.g !== "C").length;
  $("ulusal").innerHTML =
    `<div><dt>1990'dan beri ilçe sınırları içinde M4+ deprem</dt><dd>${sayi(icerde90.length)}</dd></div>` +
    `<div><dt>1900'den beri en büyüğü: ${tarih(icerdeEnb[0])}, ${kacis(tamAd(ilceler[icerdeEnb[6]]))}</dt><dd>M${ondalik(icerdeEnb[3])}</dd></div>` +
    `<div><dt>haritadaki kanıtlı (A, B) aktif fay parçası</dt><dd>${sayi(kanitli)}</dd></div>`;

  // ---------- sıralama: her ilçe için 1990'dan bugüne mini sismogram ----------
  const ilk = ilceler.map((_, n) => n).sort((a, b) => ilceler[b].n4_50 - ilceler[a].n4_50 || a - b).slice(0, 15);
  const siraOgeleri = ilk.map((n) => {
    const i = ilceler[n];
    const li = document.createElement("li");
    li.innerHTML = `<button type="button"><span class="no">${i.sira}</span><span class="ad"><b>${kacis(tamAd(i))}</b><small>${kacis(i.il)}</small></span>` +
      `<svg viewBox="0 0 120 26" aria-hidden="true"></svg><span class="n">${sayi(i.n4_50)}</span></button>`;
    li.firstChild.addEventListener("click", () => sec(n, { uc: true }));
    $("siralama").appendChild(li);
    return [n, li.querySelector("svg")];
  });
  // mini izler ilk boyamayı geciktirmesin
  (window.requestIdleCallback || ((f) => setTimeout(f, 60)))(() => {
    const W = 120, bas = 1990, son = yilKesri(meta.katalog_son);
    siraOgeleri.forEach(([n, svg]) => {
      const uz = uzaklikHesapla(n);
      const olay = [];
      uz.forEach((u, k) => { const d = depremler[k]; if (u <= meta.yakin && d[3] >= 4 && d[0] >= "1990") olay.push({ x: ((yilKesri(d[0]) - bas) / (son - bas)) * W, m: d[3] }); });
      const { ys, adim } = izUret(W, olay, (m) => Math.min(12, 0.8 * Math.pow(10, 0.42 * (m - 4))), n + 7, 0.5, 0.5);
      el("path", { d: yolYaz(ys, adim, 0, 13) }, svg);
    });
  });

  const bul = (anahtar) => ilceler.findIndex((i) => anahtarOf(i) === anahtar);
  document.querySelectorAll(".ornekler button").forEach((b) => b.addEventListener("click", () => { const n = bul(b.dataset.ilce); if (n >= 0) sec(n, { uc: true }); }));

  // ---------- başlangıç ----------
  const istek = new URL(location.href).searchParams.get("ilce");
  const bas = istek ? bul(istek) : -1;
  if (bas >= 0) sec(bas);
  window.karne = { sec, ilceler, harita, uzaklikHesapla, turkiye };
})();
