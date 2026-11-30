"""Ham veriden sitenin okuyacağı JSON dosyalarını üretir.

Girdi (veri/ham):
  tur_adm1.geojson, tur_adm2.geojson   geoBoundaries (OpenStreetMap, ODbL)
  usgs/*.csv                           USGS FDSN olay kataloğu
  gem_active_faults_harmonized.geojson GEM Global Active Faults (CC BY-SA 4.0)

Çıktı (site/veri):
  ilceler.json   il, ilçe, harita yolu, hesaplanmış sayılar
  depremler.json [tarih, enlem, boylam, büyüklük, derinlik, büyüklük türü, ilçe no, ilçeye km]
  faylar.json    Türkiye çevresindeki aktif fay çizgileri

Uzaklıklar ilçe SINIRINA göre ölçülür: ilçenin içindeki deprem 0 km sayılır.
Böylece büyük ilçelerde merkez noktası seçiminin keyfiliği ortadan kalkar.
"""
import csv, glob, json, math, os, re, sys
import numpy as np

sys.stdout.reconfigure(encoding="utf-8")
KOK = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HAM = os.path.join(KOK, "veri", "ham")
CIKTI = os.path.join(KOK, "site", "veri")
os.makedirs(CIKTI, exist_ok=True)

YAKIN = 50     # km: "yakınında" sayısı (M4+, 1990 sonrası)
BOLGE = 100    # km: "bölgesinde" sayısı (M5+) ve en büyük deprem (1900 sonrası)
KY = 110.57    # km / derece enlem


def halkalar(geom):
    if geom["type"] == "Polygon":
        return [geom["coordinates"][0]]
    return [p[0] for p in geom["coordinates"]]


class Alan:
    """Bir ilçe/il çokgeni: kenarlar numpy dizisinde, uzaklık ve içerme testi vektörel."""

    def __init__(self, geom):
        self.hs = [np.asarray(h, dtype=float)[:, :2] for h in halkalar(geom)]
        hepsi = np.vstack(self.hs)
        self.bx0, self.by0 = hepsi.min(axis=0)
        self.bx1, self.by1 = hepsi.max(axis=0)
        a = [h for h in self.hs]
        self.x1 = np.concatenate([h[:-1, 0] for h in a]); self.y1 = np.concatenate([h[:-1, 1] for h in a])
        self.x2 = np.concatenate([h[1:, 0] for h in a]);  self.y2 = np.concatenate([h[1:, 1] for h in a])
        self.lat0 = (self.by0 + self.by1) / 2
        self.kx = 111.32 * math.cos(math.radians(self.lat0))

    def icinde(self, lon, lat):
        lon = np.atleast_1d(lon)[:, None]; lat = np.atleast_1d(lat)[:, None]
        y1, y2, x1, x2 = self.y1[None], self.y2[None], self.x1[None], self.x2[None]
        gec = (y1 > lat) != (y2 > lat)
        with np.errstate(divide="ignore", invalid="ignore"):
            xk = x1 + (lat - y1) * (x2 - x1) / (y2 - y1)
        return (np.sum(gec & (lon < xk), axis=1) % 2) == 1

    def uzaklik(self, lon, lat):
        """Noktaların sınıra en kısa uzaklığı (km); içerideyse 0."""
        lon = np.atleast_1d(np.asarray(lon, dtype=float)); lat = np.atleast_1d(np.asarray(lat, dtype=float))
        if lon.size == 0:
            return np.zeros(0)
        ax = (self.x1[None] - lon[:, None]) * self.kx; ay = (self.y1[None] - lat[:, None]) * KY
        bx = (self.x2[None] - lon[:, None]) * self.kx; by = (self.y2[None] - lat[:, None]) * KY
        dx, dy = bx - ax, by - ay
        L = dx * dx + dy * dy
        with np.errstate(divide="ignore", invalid="ignore"):
            t = np.clip(np.where(L > 0, -(ax * dx + ay * dy) / L, 0), 0, 1)
        d = np.hypot(ax + t * dx, ay + t * dy).min(axis=1)
        d[self.icinde(lon, lat)] = 0.0
        return d

    def kutu_yakin(self, lon, lat, km):
        dlat = km / KY; dlon = km / self.kx
        return (lon >= self.bx0 - dlon) & (lon <= self.bx1 + dlon) & (lat >= self.by0 - dlat) & (lat <= self.by1 + dlat)

    def ic_nokta(self):
        """Etiket için çokgenin içinde kalan bir nokta: en büyük halkanın yatay ortasından."""
        h = max(self.hs, key=lambda h: (np.ptp(h[:, 0]) * np.ptp(h[:, 1])))
        y = (h[:, 1].min() + h[:, 1].max()) / 2
        kes = []
        for (x1, y1), (x2, y2) in zip(h[:-1], h[1:]):
            if (y1 > y) != (y2 > y):
                kes.append(x1 + (y - y1) * (x2 - x1) / (y2 - y1))
        kes.sort()
        a, b = max(zip(kes[::2], kes[1::2]), key=lambda ab: ab[1] - ab[0])
        return float(y), float((a + b) / 2)


def ad_duzelt(ad, il):
    a = re.sub(r"\s+", " ", ad.strip())
    sade = re.sub(r"[()]", "", a).replace(" İlçe", "").strip()
    alt = sade.lower().replace("i̇", "i").replace("â", "a")
    il_alt = il.lower().replace("i̇", "i").replace("â", "a")
    if alt in ("merkez", f"{il_alt} merkez", f"{il_alt} merkezi", f"{il_alt} merkez ilçe") or sade == il:
        return "Merkez"
    if a.endswith(" District"):
        return "Merkez" if a[:-9].lower().replace("â", "a") == il_alt else a[:-9]
    if a.lower().endswith(" merkez"):
        return a[:-7]
    return a


# --- iller ve ilçeler ---
adm1 = json.load(open(os.path.join(HAM, "tur_adm1.geojson"), encoding="utf-8"))["features"]
adm2 = json.load(open(os.path.join(HAM, "tur_adm2.geojson"), encoding="utf-8"))["features"]
iller = [(f["properties"]["shapeName"], Alan(f["geometry"])) for f in adm1]

ilceler = []
for f in adm2:
    alan = Alan(f["geometry"])
    lat, lon = alan.ic_nokta()
    il = next((ad for ad, a in iller if a.icinde(lon, lat)[0]), None)
    if il is None:
        il = min(iller, key=lambda p: p[1].uzaklik(lon, lat)[0])[0]
    ilceler.append({"il": il, "ad": ad_duzelt(f["properties"]["shapeName"], il),
                    "ham": f["properties"]["shapeName"], "alan": alan, "geom": f["geometry"],
                    "lat": round(lat, 4), "lon": round(lon, 4)})

anahtar = {}
for i in ilceler:
    anahtar.setdefault((i["il"], i["ad"]), []).append(i["ham"])
for k, v in anahtar.items():
    if len(v) > 1:
        print("UYARI aynı ad:", k, v)
degisen = [(i["il"], i["ham"], i["ad"]) for i in ilceler if i["ham"] != i["ad"]]
print(f"{len(ilceler)} ilçe; adı düzeltilen {len(degisen)}:", degisen[:8], "…")

# --- deprem kataloğu ---
olaylar = {}
for yol in sorted(glob.glob(os.path.join(HAM, "usgs", "*.csv"))):
    for s in csv.DictReader(open(yol, encoding="utf-8")):
        if s["type"] == "earthquake" and s["mag"]:
            olaylar[s["id"]] = s
ham = sorted(olaylar.values(), key=lambda s: s["time"])
lon = np.array([float(s["longitude"]) for s in ham]); lat = np.array([float(s["latitude"]) for s in ham])
mag = np.array([float(s["mag"]) for s in ham]); yil = np.array([int(s["time"][:4]) for s in ham])

# her deprem için: içinde olduğu ya da en yakın ilçe ve uzaklık
en_km = np.full(len(ham), 1e9); en_i = np.full(len(ham), -1)
uzak = []  # ilçe başına tüm depremlere uzaklık (BOLGE içi olanlar için)
for n, i in enumerate(ilceler):
    m = i["alan"].kutu_yakin(lon, lat, 150)
    d = np.full(len(ham), np.inf)
    d[m] = i["alan"].uzaklik(lon[m], lat[m])
    daha = d < en_km
    en_km[daha] = d[daha]; en_i[daha] = n
    uzak.append(d)
tut = en_km <= 150
print(f"{tut.sum()} deprem Türkiye ilçelerine 150 km içinde ({ham[0]['time'][:10]} – {ham[-1]['time'][:10]})")

# --- faylar (1 km aralıkla sıklaştırılmış noktalar, ilçeye uzaklık için) ---
gem = json.load(open(os.path.join(HAM, "gem_active_faults_harmonized.geojson"), encoding="utf-8"))["features"]
faylar, fnokta, ftur = [], [], []
for f in gem:
    g = f["geometry"]
    if not g:
        continue
    for c in ([g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]):
        if not any(35.0 < p[1] < 43.0 and 25.0 < p[0] < 45.5 for p in c):
            continue
        tur = f["properties"].get("slip_type") or ""
        faylar.append({"t": tur, "c": [[round(p[0], 3), round(p[1], 3)] for p in c]})
        for (x1, y1), (x2, y2) in zip([p[:2] for p in c], [p[:2] for p in c[1:]]):
            u = math.hypot((x2 - x1) * 85, (y2 - y1) * KY)
            for t in np.linspace(0, 1, max(2, int(u) + 1)):
                fnokta.append((x1 + t * (x2 - x1), y1 + t * (y2 - y1))); ftur.append(tur)
fnokta = np.array(fnokta)
print(f"{len(faylar)} fay çizgisi, {len(fnokta)} örnek nokta")

TUR_ADI = {"Dextral": "sağ yanal doğrultu atımlı", "Sinistral": "sol yanal doğrultu atımlı",
           "Normal": "normal", "Reverse": "ters", "Strike-Slip": "doğrultu atımlı",
           "Dextral-Normal": "sağ yanal, normal bileşenli", "Sinistral-Normal": "sol yanal, normal bileşenli",
           "Dextral-Reverse": "sağ yanal, ters bileşenli", "Sinistral-Reverse": "sol yanal, ters bileşenli",
           "Normal-Dextral": "normal, sağ yanal bileşenli", "Normal-Sinistral": "normal, sol yanal bileşenli",
           "Reverse-Dextral": "ters, sağ yanal bileşenli", "Reverse-Sinistral": "ters, sol yanal bileşenli",
           "Normal-Strike-Slip": "normal, doğrultu atımlı bileşenli", "Reverse-Strike-Slip": "ters, doğrultu atımlı bileşenli",
           "Dextral-Oblique": "sağ yanal, verev", "Sinistral-Oblique": "sol yanal, verev", "Blind-Thrust": "kör bindirme",
           "Thrust": "bindirme", "Normal-Oblique": "normal, verev", "Reverse-Oblique": "ters, verev"}
bilinmeyen = set()

for n, i in enumerate(ilceler):
    d = uzak[n]
    i["n4_50"] = int(np.sum((yil >= 1990) & (mag >= 4.0) & (d <= YAKIN)))
    i["n5_100"] = int(np.sum((yil >= 1990) & (mag >= 5.0) & (d <= BOLGE)))
    bolge = np.where(d <= BOLGE)[0]
    if len(bolge):
        k = bolge[np.lexsort((-d[bolge], mag[bolge]))[-1]]  # en büyük; eşitse en yakın
        i["enb"] = {"t": ham[k]["time"][:10], "m": round(float(mag[k]), 1), "km": round(float(d[k]))}
    else:
        i["enb"] = None
    m = i["alan"].kutu_yakin(fnokta[:, 0], fnokta[:, 1], 400)
    if m.any():
        fd = i["alan"].uzaklik(fnokta[m, 0], fnokta[m, 1])
        j = int(np.argmin(fd)); tur = np.array(ftur)[m][j]
        i["fay_km"] = round(float(fd[j]), 1)
        if tur and tur not in TUR_ADI:
            bilinmeyen.add(tur)
        i["fay_tur"] = TUR_ADI.get(tur, tur)
    else:
        i["fay_km"], i["fay_tur"] = None, ""
if bilinmeyen:
    print("Çevrilmemiş fay türleri:", bilinmeyen)
for i in ilceler:
    i["sira"] = 1 + sum(1 for j in ilceler if j["n4_50"] > i["n4_50"])

# --- harita yolları (39°K'de ölçekli silindirik izdüşüm) ---
KX = math.cos(math.radians(39.0))
BX0, BX1, BY0, BY1 = 25.6, 44.9, 35.75, 42.15
GEN = 1000
OLC = GEN / ((BX1 - BX0) * KX)


def xy(lon, lat):
    return (lon - BX0) * KX * OLC, (BY1 - lat) * OLC


def yol(geom, esik=1.0):
    parcalar = []
    for h in halkalar(geom):
        nok, son = [], None
        for lo, la in h:
            x, y = xy(lo, la)
            if son is None or abs(x - son[0]) + abs(y - son[1]) >= esik:
                nok.append((x, y)); son = (x, y)
        if len(nok) >= 3:
            parcalar.append("M" + "L".join(f"{x:.1f} {y:.1f}" for x, y in nok) + "Z")
    return "".join(parcalar)


# ilçeler il/ad sırasına konur; depremler ilçe sıra numarasını taşır
sira = sorted(range(len(ilceler)), key=lambda n: (ilceler[n]["il"], ilceler[n]["ad"]))
yeni_no = {eski: yeni for yeni, eski in enumerate(sira)}
cikti_ilce = []
for n in sira:
    i = ilceler[n]
    cikti_ilce.append({k: i[k] for k in ("il", "ad", "lat", "lon", "n4_50", "n5_100", "fay_km", "fay_tur", "enb", "sira")}
                      | {"yol": yol(i["geom"])})
depremler = []
for k in np.where(tut)[0]:
    s = ham[k]
    depremler.append([s["time"][:16], round(float(lat[k]), 3), round(float(lon[k]), 3), round(float(mag[k]), 1),
                      round(float(s["depth"] or 0)), s["magType"], yeni_no[int(en_i[k])], round(float(en_km[k]))])
meta = {"genislik": GEN, "yukseklik": round((BY1 - BY0) * OLC, 1),
        "izdusum": {"bx0": BX0, "by1": BY1, "kx": KX, "olcek": OLC},
        "yakin": YAKIN, "bolge": BOLGE, "katalog_son": depremler[-1][0][:10], "ilce_sayisi": len(ilceler)}


def yaz(ad, veri):
    p = os.path.join(CIKTI, ad)
    json.dump(veri, open(p, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print(f"{ad}: {os.path.getsize(p) / 1024:.0f} KB")


yaz("ilceler.json", {"meta": meta, "ilceler": cikti_ilce})
yaz("depremler.json", depremler)
yaz("faylar.json", faylar)

for il, ad in [("Eskişehir", "Odunpazarı"), ("Eskişehir", "Tepebaşı"), ("İstanbul", "Avcılar"),
               ("Kahramanmaraş", "Pazarcık"), ("Kütahya", "Gediz"), ("Denizli", "Merkezefendi")]:
    i = next((x for x in cikti_ilce if (x["il"], x["ad"]) == (il, ad)), None)
    print(il, ad, None if i is None else {k: i[k] for k in ("n4_50", "n5_100", "fay_km", "fay_tur", "enb", "sira")})
