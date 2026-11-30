"use strict";
(async function () {
  const NS = "http://www.w3.org/2000/svg";
  const $ = (id) => document.getElementById(id);
  const [ilceVeri, depremler, faylar] = await Promise.all(
    ["veri/ilceler.json", "veri/depremler.json", "veri/faylar.json"].map((u) => fetch(u).then((r) => r.json()))
  );
  const { meta, ilceler } = ilceVeri;
  const P = meta.izdusum;
  const KY = 110.57;
  const AYLAR = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];

  // ---------- yardımcılar ----------
  const el = (ad, ozellik = {}, ebeveyn) => {
    const e = document.createElementNS(NS, ad);
    for (const [k, v] of Object.entries(ozellik)) e.setAttribute(k, v);
    if (ebeveyn) ebeveyn.appendChild(e);
    return e;
  };
  const sade = (s) =>
    s.toLocaleLowerCase("tr").replace(/[çğıöşüâî]/g, (c) => ({ ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", â: "a", î: "i" })[c]);
  const ondalik = (x, b = 1) => x.toLocaleString("tr-TR", { minimumFractionDigits: b, maximumFractionDigits: b });
  const tarih = (t) => {
    const [y, a, g] = t.slice(0, 10).split("-");
    return `${+g} ${AYLAR[+a - 1]} ${y}`;
  };
  const xy = (lon, lat) => [(lon - P.bx0) * P.kx * P.olcek, (P.by1 - lat) * P.olcek];
  const lonlat = (x, y) => [x / (P.kx * P.olcek) + P.bx0, P.by1 - y / P.olcek];
  const yerAdi = (d) => {
    const i = ilceler[d[6]];
    const ad = i.ad === "Merkez" ? `${i.il} Merkez` : `${i.ad} (${i.il})`;
    return d[7] === 0 ? ad : `en yakın ilçe ${ad}, ${d[7]} km`;
  };
  const tamAd = (i) => (i.ad === "Merkez" ? `${i.il} Merkez` : i.ad);

  // ---------- ipucu ----------
  const ipucu = $("ipucu");
  function ipucuGoster(html, olay) {
    ipucu.innerHTML = html;
    ipucu.hidden = false;
    const r = ipucu.getBoundingClientRect();
    let x = olay.clientX + 14, y = olay.clientY + 14;
    if (x + r.width > innerWidth - 8) x = olay.clientX - r.width - 14;
    if (y + r.height > innerHeight - 8) y = olay.clientY - r.height - 14;
    ipucu.style.left = x + "px";
    ipucu.style.top = y + "px";
  }
  const ipucuGizle = () => (ipucu.hidden = true);

  // ---------- ana harita ----------
  const SINIR = [0, 1, 5, 15, 40, 100];
  const sinif = (n) => SINIR.filter((s) => n >= s).length - 1;
  const RENK = ["--s0", "--s1", "--s2", "--s3", "--s4", "--s5"].map((v) => `var(${v})`);
  const olcek = $("olcek");
  SINIR.forEach((s, k) => {
    const li = document.createElement("li");
    const ust = SINIR[k + 1];
    li.innerHTML = `<i style="background:${RENK[k]}"></i><span>${s === 0 ? "0" : ust ? `${s}–${ust - 1}` : `${s}+`}</span>`;
    olcek.appendChild(li);
  });
  const harita = $("harita");
  harita.setAttribute("viewBox", `0 0 ${meta.genislik} ${meta.yukseklik}`);
  const yollar = ilceler.map((i, n) => {
    const p = el("path", { d: i.yol, fill: RENK[sinif(i.n4_50)], "data-n": n }, harita);
    return p;
  });
  harita.addEventListener("mousemove", (e) => {
    const n = e.target.dataset && e.target.dataset.n;
    if (n === undefined) return ipucuGizle();
    const i = ilceler[n];
    ipucuGoster(`<b>${tamAd(i)}</b>, ${i.il}<br>50 km yakınında ${i.n4_50} deprem (M4+, 1990'dan beri)`, e);
  });
  harita.addEventListener("mouseleave", ipucuGizle);
  harita.addEventListener("click", (e) => {
    const n = e.target.dataset && e.target.dataset.n;
    if (n !== undefined) sec(+n, true);
  });

  // ---------- arama ----------
  const kutu = $("ara-kutu"), liste = $("ara-liste"), ara = kutu.closest(".ara");
  const anahtarlar = ilceler.map((i) => sade(`${i.ad} ${i.il} ${i.il} ${i.ad}`));
  let sonuclar = [], imlec = -1;
  function listeyiCiz() {
    liste.innerHTML = "";
    sonuclar.forEach((n, k) => {
      const li = document.createElement("li");
      li.setAttribute("role", "option");
      li.id = "secenek-" + k;
      li.setAttribute("aria-selected", k === imlec ? "true" : "false");
      li.innerHTML = `${tamAd(ilceler[n])} <span>${ilceler[n].il}</span>`;
      li.addEventListener("mousedown", (e) => { e.preventDefault(); sec(n, true); kapat(); });
      liste.appendChild(li);
    });
    liste.hidden = sonuclar.length === 0;
    ara.setAttribute("aria-expanded", String(!liste.hidden));
    kutu.setAttribute("aria-activedescendant", imlec >= 0 ? "secenek-" + imlec : "");
  }
  function kapat() { sonuclar = []; imlec = -1; listeyiCiz(); }
  kutu.addEventListener("input", () => {
    const q = sade(kutu.value.trim());
    if (!q) return kapat();
    const parcalar = q.split(/[\s,]+/).filter(Boolean);
    const bas = [], ic = [];
    anahtarlar.forEach((a, n) => {
      if (!parcalar.every((p) => a.includes(p))) return;
      (sade(ilceler[n].ad).startsWith(parcalar[0]) || sade(ilceler[n].il).startsWith(parcalar[0]) ? bas : ic).push(n);
    });
    sonuclar = bas.concat(ic).slice(0, 12);
    imlec = sonuclar.length ? 0 : -1;
    listeyiCiz();
  });
  kutu.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" && sonuclar.length) { imlec = (imlec + 1) % sonuclar.length; listeyiCiz(); e.preventDefault(); }
    else if (e.key === "ArrowUp" && sonuclar.length) { imlec = (imlec - 1 + sonuclar.length) % sonuclar.length; listeyiCiz(); e.preventDefault(); }
    else if (e.key === "Enter" && imlec >= 0) { sec(sonuclar[imlec], true); kapat(); kutu.blur(); }
    else if (e.key === "Escape") kapat();
  });
  kutu.addEventListener("blur", () => setTimeout(kapat, 120));

  // ---------- uzaklık (ilçe sınırına) ----------
  function halkalar(yol) {
    return yol.split("M").filter(Boolean).map((h) =>
      h.replace("Z", "").split("L").map((p) => { const [x, y] = p.split(" ").map(Number); return lonlat(x, y); })
    );
  }
  function uzaklikHesapla(i) {
    const hs = halkalar(i.yol);
    const kx = 111.32 * Math.cos((i.lat * Math.PI) / 180);
    return depremler.map((d) => {
      const lon = d[2], lat = d[1];
      if (Math.abs(lat - i.lat) > 3.5 || Math.abs(lon - i.lon) > 4.5) return Infinity;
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

  // ---------- zaman çizelgesi ----------
  const zaman = $("zaman");
  let sonZaman = null;
  function zamanCiz(sayilar) {
    sonZaman = sayilar;
    zaman.innerHTML = "";
    const G = zaman.clientWidth || 520, Y = 150, sol = 28, alt = 18, ust = 16;
    const svg = el("svg", { viewBox: `0 0 ${G} ${Y}`, role: "img",
      "aria-label": "Yıllara göre deprem sayısı: " + sayilar.filter((s) => s.n).map((s) => `${s.y}: ${s.n}`).join(", ") }, zaman);
    const enCok = Math.max(1, ...sayilar.map((s) => s.n));
    const adim = enCok <= 4 ? 1 : enCok <= 10 ? 2 : enCok <= 25 ? 5 : enCok <= 60 ? 10 : enCok <= 150 ? 25 : enCok <= 400 ? 100 : 200;
    const tepe = Math.ceil(enCok / adim) * adim;
    const h = (v) => ((Y - alt - ust) * v) / tepe;
    for (let v = 0; v <= tepe; v += adim) {
      const yy = Y - alt - h(v);
      el("line", { x1: sol, x2: G, y1: yy, y2: yy, class: "izgara" }, svg);
      el("text", { x: sol - 5, y: yy + 3, "text-anchor": "end", class: "eksen" }, svg).textContent = v;
    }
    const w = (G - sol) / sayilar.length;
    const bw = Math.max(2, w - 2);
    const enBuyukYil = sayilar.reduce((a, b) => (b.n > a.n ? b : a));
    sayilar.forEach((s, k) => {
      const x = sol + k * w + (w - bw) / 2;
      if (s.n) {
        const hh = Math.max(1.5, h(s.n)), r = Math.min(4, bw / 2, hh);
        const y0 = Y - alt, y1 = y0 - hh;
        el("path", {
          d: `M${x} ${y0}V${y1 + r}Q${x} ${y1} ${x + r} ${y1}H${x + bw - r}Q${x + bw} ${y1} ${x + bw} ${y1 + r}V${y0}Z`,
          class: "cubuk" + (s === enBuyukYil ? " vurgu" : ""),
        }, svg);
      }
      if (s.y % 5 === 0) el("text", { x: x + bw / 2, y: Y - 4, "text-anchor": "middle", class: "eksen" }, svg).textContent = s.y;
      const hedef = el("rect", { x: sol + k * w, y: ust - 6, width: w, height: Y - alt - ust + 6, class: "hedef" }, svg);
      hedef.addEventListener("mousemove", (e) => ipucuGoster(`<b>${s.y}</b>: ${s.n} deprem${s.enb ? `<br>en büyüğü M${ondalik(s.enb)}` : ""}`, e));
      hedef.addEventListener("mouseleave", ipucuGizle);
    });
    if (enBuyukYil.n) {
      const k = sayilar.indexOf(enBuyukYil);
      const x = sol + k * w + w / 2;
      el("text", { x: Math.min(G - 30, Math.max(sol + 30, x)), y: Y - alt - h(enBuyukYil.n) - 4, "text-anchor": "middle", class: "deger" }, svg)
        .textContent = `${enBuyukYil.n} (${enBuyukYil.y})`;
    }
  }
  addEventListener("resize", () => sonZaman && zamanCiz(sonZaman));

  // ---------- çevre haritası ----------
  const yakin = $("yakin");
  function yakinCiz(n, uz) {
    const i = ilceler[n];
    yakin.innerHTML = "";
    const hs = halkalar(i.yol).flat();
    const xs = hs.map((p) => xy(...p)[0]), ys = hs.map((p) => xy(...p)[1]);
    const R = (meta.bolge / KY) * P.olcek;
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    const yari = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) / 2 + R;
    yakin.setAttribute("viewBox", `${cx - yari} ${cy - yari} ${2 * yari} ${2 * yari}`);
    const px = (2 * yari) / (yakin.clientWidth || 300);
    const g = el("g", {}, yakin);
    ilceler.forEach((j, m) => {
      if (Math.abs(j.lat - i.lat) > 3 || Math.abs(j.lon - i.lon) > 4) return;
      el("path", { d: j.yol, class: "ilce" + (m === n ? " secili" : ""), "stroke-width": (m === n ? 1.6 : 0.5) * px }, g);
    });
    // seçili ilçeyi üste al
    const s = g.querySelector(".secili"); if (s) g.appendChild(s);
    const fg = el("g", {}, yakin);
    faylar.forEach((f) => {
      if (!f.c.some(([lo, la]) => Math.abs(la - i.lat) < 3 && Math.abs(lo - i.lon) < 4)) return;
      el("polyline", { points: f.c.map((p) => xy(...p).map((v) => v.toFixed(1)).join(",")).join(" "), class: "fay", "stroke-width": 1.4 * px }, fg);
    });
    const og = el("g", {}, yakin);
    const secilen = depremler.map((d, k) => [d, uz[k]]).filter(([d, u]) => u <= meta.bolge).sort((a, b) => a[0][3] - b[0][3]);
    secilen.forEach(([d, u]) => {
      const [x, y] = xy(d[2], d[1]);
      const c = el("circle", { cx: x, cy: y, r: (1.8 + Math.max(0, d[3] - 4) * 2.6) * px, class: "olay" + (d[3] >= 6 ? " b" : ""), "stroke-width": 0.6 * px }, og);
      c.addEventListener("mousemove", (e) => ipucuGoster(`<b>M${ondalik(d[3])}</b> · ${tarih(d[0])}<br>${yerAdi(d)}<br>derinlik ${d[4]} km`, e));
      c.addEventListener("mouseleave", ipucuGizle);
    });
    // 50 km ölçek çubuğu (sol alt)
    const L = (50 / KY) * P.olcek, x0 = cx - yari + 14 * px, y0 = cy + yari - 14 * px;
    el("line", { x1: x0, x2: x0 + L, y1: y0, y2: y0, class: "olcek-cizgi", "stroke-width": 2 * px }, yakin);
    el("text", { x: x0, y: y0 - 6 * px, class: "olcek-yazi", "font-size": 11 * px }, yakin).textContent = "50 km";
  }

  // ---------- karne ----------
  let secili = -1;
  function sec(n, kaydir) {
    if (secili >= 0) yollar[secili].classList.remove("secili");
    secili = n;
    const i = ilceler[n];
    yollar[n].classList.add("secili");
    harita.appendChild(yollar[n]);
    $("k-ad").textContent = tamAd(i);
    $("k-il").textContent = i.il;
    $("k-tarih").textContent = tarih(meta.katalog_son);
    $("k-n4").textContent = i.n4_50;
    $("k-sira").textContent = `Türkiye sıralaması: ${i.sira} / ${meta.ilce_sayisi} (1 = en çok)`;
    $("k-n5").textContent = i.n5_100;

    const uz = uzaklikHesapla(i);
    const bolgede = depremler.map((d, k) => [d, uz[k]]).filter(([, u]) => u <= meta.bolge);
    const enb = bolgede.slice().sort((a, b) => b[0][3] - a[0][3] || a[1] - b[1]);
    if (enb.length) {
      const [d, u] = enb[0];
      $("k-enb").textContent = "M" + ondalik(d[3]);
      $("k-enb-not").textContent = `${tarih(d[0])} · ${u === 0 ? "ilçe sınırları içinde" : `ilçe sınırına ${Math.round(u)} km`} · ${yerAdi(d)}`;
    } else {
      $("k-enb").textContent = "—";
      $("k-enb-not").textContent = "Kayıtlı deprem yok";
    }
    if (i.fay_km === null) {
      $("k-fay").textContent = "—"; $("k-fay-not").textContent = "Veri setinde yakın fay yok";
    } else if (i.fay_km === 0) {
      $("k-fay").textContent = "0 km";
      $("k-fay-not").textContent = `İlçe sınırları içinden geçiyor${i.fay_tur ? ` · ${i.fay_tur}` : ""}`;
    } else {
      $("k-fay").textContent = ondalik(i.fay_km) + " km";
      $("k-fay-not").textContent = i.fay_tur ? `${i.fay_tur} fay` : "";
    }

    const yillar = [];
    for (let y = 1990; y <= +meta.katalog_son.slice(0, 4); y++) yillar.push({ y, n: 0, enb: 0 });
    bolgede.forEach(([d]) => {
      const y = +d[0].slice(0, 4);
      if (y < 1990 || d[3] < 4) return;
      const s = yillar[y - 1990]; s.n++; s.enb = Math.max(s.enb, d[3]);
    });
    zamanCiz(yillar);

    const ol = $("enbuyuk");
    ol.innerHTML = "";
    enb.slice(0, 5).forEach(([d, u]) => {
      const li = document.createElement("li");
      li.innerHTML = `<span class="m">${ondalik(d[3])}</span><span class="t">${tarih(d[0])} · ${u === 0 ? "ilçe içinde" : Math.round(u) + " km"}</span><span class="y">${yerAdi(d)}</span>`;
      ol.appendChild(li);
    });
    if (!enb.length) ol.innerHTML = "<li><span class='t'>100 km içinde kayıtlı deprem yok.</span></li>";

    yakinCiz(n, uz);
    const url = new URL(location.href);
    url.searchParams.set("ilce", `${i.il}/${i.ad}`);
    history.replaceState(null, "", url);
    document.title = `${tamAd(i)}, ${i.il} · İlçe Deprem Karnesi`;
    if (kaydir && innerWidth <= 900) $("karne").scrollIntoView({ behavior: "smooth" });
  }

  $("paylas").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(location.href);
      $("paylas-durum").textContent = "Kopyalandı.";
    } catch {
      $("paylas-durum").textContent = location.href;
    }
    setTimeout(() => ($("paylas-durum").textContent = ""), 3000);
  });

  // ---------- sıralama ----------
  const ilk = ilceler.map((i, n) => n).sort((a, b) => ilceler[b].n4_50 - ilceler[a].n4_50).slice(0, 15);
  const tepeN = ilceler[ilk[0]].n4_50;
  ilk.forEach((n) => {
    const i = ilceler[n];
    const li = document.createElement("li");
    li.innerHTML = `<button type="button"><span class="no">${i.sira}.</span><span class="ad">${tamAd(i)} <small>${i.il}</small></span><span class="n">${i.n4_50}</span><span class="cizgi" style="width:${Math.max(4, (70 * i.n4_50) / tepeN)}px"></span></button>`;
    li.firstChild.addEventListener("click", () => sec(n, true));
    $("siralama").appendChild(li);
  });

  // ---------- başlangıç ----------
  const istek = new URL(location.href).searchParams.get("ilce");
  let bas = -1;
  if (istek) {
    const [il, ad] = istek.split("/");
    bas = ilceler.findIndex((i) => i.il === il && i.ad === ad);
  }
  if (bas < 0) bas = ilceler.findIndex((i) => i.il === "Eskişehir" && i.ad === "Odunpazarı");
  sec(Math.max(0, bas), false);
  window.karne = { sec, ilceler };
})();
