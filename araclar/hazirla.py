"""Ham veriden sitenin okuyacağı dosyaları üretir.

Girdi (veri/ham):
  tur_adm1_tam.geojson, tur_adm2_tam.geojson  geoBoundaries tam çözünürlük (OpenStreetMap, ODbL)
  usgs/*.csv                                  USGS FDSN olay kataloğu
  afead/*.kml                                 Active Faults of Eurasia Database (GIN RAS), A-B-C güvenilirlik paftaları

Çıktı (site/veri):
  ilceler.geojson  sadeleştirilmiş ilçe çokgenleri (komşu sınırlar ortak kalır)
  iller.geojson    il sınır çizgileri
  ilceler.json     il, ilçe, hesaplanmış sayılar
  depremler.json   [tarih, enlem, boylam, büyüklük, derinlik, büyüklük türü, ilçe no, ilçeye km]
  faylar.json      aktif fay çizgileri ve öznitelikleri

Uzaklıklar ilçe SINIRINA göre ölçülür: ilçenin içindeki deprem 0 km sayılır.
"""
import csv, glob, html, json, math, os, re, sys
import numpy as np
import shapely
from shapely.geometry import shape, mapping, Point

sys.stdout.reconfigure(encoding="utf-8")
KOK = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HAM = os.path.join(KOK, "veri", "ham")
CIKTI = os.path.join(KOK, "site", "veri")
os.makedirs(CIKTI, exist_ok=True)

YAKIN = 50      # km: "yakınında" sayısı (M4+, 1990 sonrası)
BOLGE = 100     # km: "bölgesinde" sayısı (M5+) ve en büyük deprem (1900 sonrası)
KY = 110.57     # km / derece enlem
TOLERANS = 0.0025  # derece (~250 m): sınır sadeleştirme
HASSAS = 0.0001    # derece: koordinat ızgarası (~10 m)


def halkalar(geom):
    """Dış ve iç (delik) halkaların hepsi: çift-tek kuralı delikleri doğru sayar."""
    polys = [geom] if geom.geom_type == "Polygon" else list(geom.geoms)
    out = []
    for p in polys:
        out.append(np.asarray(p.exterior.coords)[:, :2])
        out.extend(np.asarray(r.coords)[:, :2] for r in p.interiors)
    return out


class Alan:
    """Bir ilçe çokgeni: kenarlar numpy dizisinde, uzaklık ve içerme testi vektörel."""

    def __init__(self, geom):
        hs = halkalar(geom)
        hepsi = np.vstack(hs)
        self.bx0, self.by0 = hepsi.min(axis=0)
        self.bx1, self.by1 = hepsi.max(axis=0)
        self.x1 = np.concatenate([h[:-1, 0] for h in hs]); self.y1 = np.concatenate([h[:-1, 1] for h in hs])
        self.x2 = np.concatenate([h[1:, 0] for h in hs]);  self.y2 = np.concatenate([h[1:, 1] for h in hs])
        self.kx = 111.32 * math.cos(math.radians((self.by0 + self.by1) / 2))

    def icinde(self, lon, lat):
        lon = np.atleast_1d(lon)[:, None]; lat = np.atleast_1d(lat)[:, None]
        y1, y2, x1, x2 = self.y1[None], self.y2[None], self.x1[None], self.x2[None]
        gec = (y1 > lat) != (y2 > lat)
        with np.errstate(divide="ignore", invalid="ignore"):
            xk = x1 + (lat - y1) * (x2 - x1) / (y2 - y1)
        return (np.sum(gec & (lon < xk), axis=1) % 2) == 1

    def uzaklik(self, lon, lat, parca=4000):
        """Noktaların sınıra en kısa uzaklığı (km); içerideyse 0."""
        lon = np.atleast_1d(np.asarray(lon, dtype=float)); lat = np.atleast_1d(np.asarray(lat, dtype=float))
        if lon.size > parca:
            return np.concatenate([self.uzaklik(lon[k:k + parca], lat[k:k + parca]) for k in range(0, lon.size, parca)])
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


AD_ESLE = {"Prince Islands": "Adalar"}


def ad_duzelt(ad, il):
    a = re.sub(r"\s+", " ", AD_ESLE.get(ad.strip(), ad.strip()))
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


def yuvarla(g):
    """GeoJSON koordinatlarını 4 ondalığa indirir."""
    def r(c):
        return [r(x) for x in c] if isinstance(c[0], (list, tuple)) else [round(c[0], 4), round(c[1], 4)]
    m = mapping(g)
    return {"type": m["type"], "coordinates": r(m["coordinates"])}


# --- ilçeler: tam çözünürlük, ortak sınırları koruyarak sadeleştir ---
adm1 = json.load(open(os.path.join(HAM, "tur_adm1_tam.geojson"), encoding="utf-8"))["features"]
adm2 = json.load(open(os.path.join(HAM, "tur_adm2_tam.geojson"), encoding="utf-8"))["features"]
iller = [(f["properties"]["shapeName"], shape(f["geometry"])) for f in adm1]
for _, g in iller:
    shapely.prepare(g)

ham_geom = [shape(f["geometry"]) for f in adm2]
sade_geom = shapely.set_precision(shapely.coverage_simplify(ham_geom, TOLERANS), HASSAS)
gecersiz = [k for k, g in enumerate(sade_geom) if not g.is_valid or g.is_empty]
if gecersiz or any(g.geom_type not in ("Polygon", "MultiPolygon") for g in sade_geom):
    sys.exit(f"HATA: sadeleştirme geçersiz geometri üretti {gecersiz}; TOLERANS değerini düşürüp yeniden deneyin")
print(f"sınır noktası: {sum(shapely.get_num_coordinates(g) for g in ham_geom)} → "
      f"{sum(shapely.get_num_coordinates(g) for g in sade_geom)}")

ilceler = []
for f, ham_g, g in zip(adm2, ham_geom, sade_geom):
    p = ham_g.representative_point()
    il = next((ad for ad, a in iller if a.contains(p)), None)
    if il is None:
        il = min(iller, key=lambda q: q[1].distance(p))[0]
    ilceler.append({"il": il, "ad": ad_duzelt(f["properties"]["shapeName"], il), "ham": f["properties"]["shapeName"],
                    "alan": Alan(g), "geom": g, "lat": round(p.y, 4), "lon": round(p.x, 4),
                    "kutu": [round(v, 3) for v in g.bounds]})

anahtar = {}
for i in ilceler:
    anahtar.setdefault((i["il"], i["ad"]), []).append(i["ham"])
for k, v in anahtar.items():
    if len(v) > 1:
        print("UYARI aynı ad:", k, v)
print(f"{len(ilceler)} ilçe, {len({i['il'] for i in ilceler})} il")

# --- deprem kataloğu ---
olaylar = {}
for yol in sorted(glob.glob(os.path.join(HAM, "usgs", "*.csv"))):
    for s in csv.DictReader(open(yol, encoding="utf-8")):
        if s["type"] == "earthquake" and s["mag"]:
            olaylar[s["id"]] = s
ham = sorted(olaylar.values(), key=lambda s: s["time"])
# sitedeki dosyaya 3 ondalıkla yazılan koordinatlar hesapta da kullanılır: tarayıcı ve Python aynı sonucu verir
lon = np.round([float(s["longitude"]) for s in ham], 3); lat = np.round([float(s["latitude"]) for s in ham], 3)
mag = np.array([float(s["mag"]) for s in ham]); yil = np.array([int(s["time"][:4]) for s in ham])

en_km = np.full(len(ham), 1e9); en_i = np.full(len(ham), -1)
uzak = []
for n, i in enumerate(ilceler):
    m = i["alan"].kutu_yakin(lon, lat, 150)
    d = np.full(len(ham), np.inf)
    d[m] = i["alan"].uzaklik(lon[m], lat[m])
    daha = d < en_km
    en_km[daha] = d[daha]; en_i[daha] = n
    uzak.append(d)
tut = en_km <= 150
print(f"{tut.sum()} deprem ilçelere 150 km içinde ({ham[0]['time'][:10]} – {ham[-1]['time'][:10]})")

# --- aktif faylar: AFEAD (yalnız A, B, C güvenilirlik; D "var olmayabilir" sınıfı alınmaz) ---
YON = {"N": "normal", "R": "ters", "T": "bindirme", "D": "sağ yanal doğrultu atımlı",
       "S": "sol yanal doğrultu atımlı", "E": "açılma çatlağı", "V": "düşey atımlı", "U": ""}
YON_EK = {"N": "normal", "R": "ters", "T": "bindirme", "D": "sağ yanal", "S": "sol yanal", "E": "açılma", "V": "düşey"}
ZON_TR = {
    "North Anatolian": "Kuzey Anadolu", "East Anatolian": "Doğu Anadolu", "Bitlis Thrust": "Bitlis Bindirme",
    "Buyuk Menderes Graben": "Büyük Menderes Grabeni", "Zheltorechen-Sarikamysh": "Zheltoreçen-Sarıkamış",
    "Gediz Graben": "Gediz Grabeni", "Balik Golu": "Balık Gölü", "Ovacik": "Ovacık", "Van Lake North": "Van Gölü Kuzey",
    "Chalderan": "Çaldıran", "Karayazi": "Karayazı", "East Hatay": "Doğu Hatay", "Semdinli-Yuksekova": "Şemdinli-Yüksekova",
    "Bingol": "Bingöl", "North Marmara": "Kuzey Marmara", "Kagizman": "Kağızman", "Dead Sea Transform": "Ölü Deniz Transform",
    "Gailatu-Siahcheshmeh-Khoy": "Gailatu-Siahçeşme-Hoy", "Deliler Tecer": "Deliler-Tecer", "Gokova Oren": "Gökova-Ören",
    "Bursa Inonu": "Bursa-İnönü", "Geyve Gemlik": "Geyve-Gemlik", "Black Sea Margin Southeast": "Karadeniz Kenarı Güneydoğu",
    "Acigol Graben": "Acıgöl Grabeni", "Sultandagi": "Sultandağı", "South Marmora": "Güney Marmara", "Mush Thrust": "Muş Bindirme",
    "Yenic-Gonen": "Yenice-Gönen", "North Aegean": "Kuzey Ege", "Burdur Graben": "Burdur Grabeni", "Tuz Golu": "Tuz Gölü",
    "Merzifon-Esenchay": "Merzifon-Esençay", "Kizilirmak": "Kızılırmak", "Apolyent Golu": "Apolyont Gölü",
    "Kavakbasi": "Kavakbaşı", "Cameli": "Çameli", "Muratdagi": "Muratdağı", "Beydaglari Horst": "Beydağları Horstu",
    "Bulankin": "Bulanık", "Golgelidag Horst": "Gölgelidağ Horstu", "Ecemis": "Ecemiş", "Tercan Askale": "Tercan-Aşkale",
    "Suphan": "Süphan", "Black Sea Margin Thrust Southwest": "Karadeniz Kenarı Güneybatı Bindirme",
    "Seydisehir": "Seydişehir", "Kutahya": "Kütahya", "Aksu Thrust": "Aksu Bindirme", "Southeast Hellenic Trench": "Güneydoğu Helen Hendeği",
    "Cyprus Trench": "Kıbrıs Hendeği", "Sariz": "Sarız", "Goksun": "Göksun", "Surgu": "Sürgü", "Akdag Cayirli": "Akdağ-Çayırlı",
    "Ispir-Kelkit": "İspir-Kelkit", "Beysehir Graben East": "Beyşehir Grabeni Doğu", "Yildizeli": "Yıldızeli",
    "Doganhisar": "Doğanhisar", "Pazarcik Sarikaya": "Pazarcık-Sarıkaya", "Yarimcadag Horst": "Yarımcadağ Horstu",
    "Bozova Fay": "Bozova", "Mut Bozanti": "Mut-Pozantı", "Celtikci": "Çeltikçi", "Baskale": "Başkale",
    "Balikesir": "Balıkesir", "Ezine": "Ezine", "Varto": "Varto", "Simav": "Simav", "Antakya": "Antakya",
    "Kayseri": "Kayseri", "Edremit": "Edremit", "Narman": "Narman", "Misis": "Misis", "Dumlu": "Dumlu",
    "Erzurum": "Erzurum", "Manyas": "Manyas", "Seyfe": "Seyfe", "Kulu": "Kulu", "Sivrihisar": "Sivrihisar",
    "Cihanbeyli": "Cihanbeyli", "Salanda": "Salanda", "Kozan": "Kozan", "Kalecik": "Kalecik", "Gemerek": "Gemerek",
    "Konya": "Konya", "Elbistan": "Elbistan", "Saray": "Saray", "Almus": "Almus", "Namrun": "Namrun", "Akhisar": "Akhisar",
    "Malatya": "Malatya", "Latakia": "Lazkiye",
}


KELIME = {
    "North": "Kuzey", "South": "Güney", "East": "Doğu", "West": "Batı", "Southeast": "Güneydoğu", "Southwest": "Güneybatı",
    "South-West": "Güneybatı", "Northeast": "Kuzeydoğu", "Northwest": "Kuzeybatı", "Central": "Orta", "Main": "Ana",
    "Graben": "Grabeni", "Horst": "Horstu", "Thrust": "Bindirmesi", "Basin": "Havzası", "Bay": "Körfezi", "Gulf": "Körfezi",
    "Trench": "Hendeği", "Trough": "Çukuru", "Offshore": "Açıkları", "Outer": "Dış", "Lake": "Gölü", "Sea": "Denizi",
    "bound.": "sınırı", "cont.": "devamı", "Golu": "Gölü", "Fay": "", "Kusagi": "Kuşağı",
    "Eskisehir": "Eskişehir", "Ercis": "Erciş", "Genc": "Genç", "Uzunpinar": "Uzunpınar", "Sarikoy": "Sarıköy",
    "Aslantas": "Aslantaş", "Maras": "Maraş", "Ahirdag": "Ahırdağ", "Cokelezdag": "Çökelezdağ", "Sivasli": "Sivaslı",
    "Cobanlar": "Çobanlar", "Karagoztepe": "Karagöztepe", "Kumdanli": "Kumdanlı", "Karacadag": "Karacadağ", "Igdir": "Iğdır",
    "Bozdag": "Bozdağ", "Cukurcak": "Çukurcak", "Sogut": "Söğüt", "Katrandag": "Katrandağ", "Ilica": "Ilıca",
    "Aydogmus": "Aydoğmuş", "Akdag": "Akdağ", "Senkaya": "Şenkaya", "Kucuk": "Küçük", "Buyuk": "Büyük", "Pazarkoy": "Pazarköy",
    "Mugla": "Muğla", "Yatagan": "Yatağan", "Izmir": "İzmir", "Gulbahce": "Gülbahçe", "Suhut": "Şuhut", "Aladag": "Aladağ",
    "Izmit": "İzmit", "Esencay": "Esençay", "Golhisar": "Gölhisar", "Cameli": "Çameli", "Karabag": "Karabağ",
    "Golbasi": "Gölbaşı", "Yorganchayir": "Yorgançayır", "Karacoban": "Karaçoban", "Kartaldagi": "Kartaldağı",
    "Karacavus": "Karaçavuş", "Reyhanli": "Reyhanlı", "Dodubayazit": "Doğubayazıt", "Dogubayazit": "Doğubayazıt",
    "Zeytindag": "Zeytindağ", "Ortakoy": "Ortaköy", "Ulusdagi": "Ulusdağı", "Biga-Can": "Biga-Çan", "Datca": "Datça",
    "Dagkizilca": "Dağkızılca", "Bayramic": "Bayramiç", "Imrali": "İmralı", "Sinekci": "Sinekçi", "Sinekchi": "Sinekçi",
    "Sinekci-Edincik": "Sinekçi-Edincik", "Karadag": "Karadağ", "Tatarli": "Tatarlı", "Kocbeyli": "Koçbeyli",
    "Karamik": "Karamık", "Barladagi": "Barladağı", "Beysehir": "Beyşehir", "Gazligol": "Gazlıgöl", "Ilgin": "Ilgın",
    "Kizilozu": "Kızılözü", "Avlangolu": "Avlangölü", "Golova": "Gölova", "Oymapinar": "Oymapınar", "Geyikdagi": "Geyikdağı",
    "Yarikkaya": "Yarıkkaya", "Isiklar": "Işıklar", "Aksehir": "Akşehir", "Inonu": "İnönü", "Turankoy": "Turanköy",
    "Yenisehir": "Yenişehir", "Zirbogazi": "Zirboğazı", "Cubuk": "Çubuk", "Baglica": "Bağlıca", "Kizilirmak": "Kızılırmak",
    "Andirin": "Andırın", "Gokceoren": "Gökçeören", "Ortacanak": "Ortaçanak", "Boyali": "Boyalı", "Altas": "Altaş",
    "Pulumur": "Pülümür", "Kirkpinar": "Kırkpınar", "Agri": "Ağrı", "Aralik": "Aralık", "Cepkenli-Isik": "Çepkenli-Işık",
    "Milas-Gulluk": "Milas-Güllük", "Sigacik": "Sığacık", "Ucadalar": "Üçadalar", "Murted": "Mürted", "Ivrindi": "İvrindi",
    "Arindi": "Arındı", "Arpali": "Arpalı", "Karsant": "Karsantı", "Gokova": "Gökova", "Malazgirt": "Malazgirt",
    "Iskenderun": "İskenderun", "Golhisar-Cameli": "Gölhisar-Çameli", "Siftesesmeler": "Şifteşeşmeler",
    "Edincik-Siftesesmeler": "Edincik", "Tosya": "Tosya", "Ladik": "Ladik", "Orta": "Orta",
    # kaynaktaki yazım hatası: "Degiz North" kaydı 28.03.1970 Gediz depremini anıyor
    "Degiz": "Gediz",
}
ZON_TR["Van Lake North"] = "Van Gölü Kuzey"


def tr_ad(z):
    """AFEAD adını Türkçeye yaklaştırır: yer adlarına Türkçe harfler, yön ve yapı sözcüklerine karşılık."""
    z = html.unescape(z).strip()
    if z in ZON_TR:
        return ZON_TR[z]
    z = z.split(",")[0].strip() if not re.search(r"\d{4} Eq", z.split(",")[0]) else z.split(",")[0].strip()
    return " ".join(w for w in (KELIME.get(w, w) for w in z.split()) if w)


def zon_adi(z):
    z = html.unescape(z).strip()
    if not z or z == "fault zone":
        return ""
    z = re.sub(r"\s*fault zone$", "", z)
    return f"{tr_ad(z)} Fay Zonu"


def fay_adi_tr(f):
    if not f:
        return ""
    ilk = f.split(",")[-1].strip() if re.search(r"\d{4} Eq", f) else f.split(",")[0].strip()
    m = re.match(r"(.+?) (\d{4}) Eq$", ilk)
    if m:
        return f"{m.group(2)} {tr_ad(m.group(1))} depremi kırığı"
    devam = " cont." in ilk
    ad = tr_ad(ilk.replace(" cont.", ""))
    if ad.split()[-1] in ("Bindirmesi", "Hendeği", "Çukuru"):
        return ad + (" devamı" if devam else "")
    return f"{ad} Fayı" + (" devamı" if devam else "")


def yon_adi(s1, s2):
    ana = YON.get(s1, "")
    if not ana:
        return ""
    if s2 and s2 != s1 and s2 in YON_EK:
        return f"{ana}, {YON_EK[s2]} bileşenli"
    return ana


faylar, gorulen = [], set()
for yol in sorted(glob.glob(os.path.join(HAM, "afead", "*.kml"))):
    t = open(yol, encoding="utf-8").read()
    for m in re.finditer(r"<Placemark>(.*?)</Placemark>", t, re.S):
        blok = m.group(1)
        c = [(float(a), float(b)) for a, b in re.findall(r"(-?\d+\.\d+),(-?\d+\.\d+)", blok.split("<coordinates>")[1])]
        if len(c) < 2 or not any(33.5 < y < 44.5 and 24.0 < x < 47.0 for x, y in c):
            continue
        anah = tuple((round(x, 4), round(y, 4)) for x, y in c)
        if anah in gorulen:
            continue
        gorulen.add(anah)
        d = re.search(r"CDATA\[(.*?)\]\]", blok, re.S).group(1)
        b = re.findall(r"<b>(.*?)</b>", d)
        alan = lambda k: (re.search(rf"{k}= <b>(.*?)</b>", d) or [None, ""])[1]
        satirlar = [re.sub(r"<[^>]+>|&nbsp;", " ", s).strip() for s in d.split("<br>")]
        satirlar = [re.sub(r"\s+", " ", s) for s in satirlar]
        # kaynak satırı: "Yazar, yıl; Yazar, yıl" biçiminde, öznitelik satırlarından sonra gelir
        kaynak = next((s for s in satirlar[5:] if re.search(r"(et al\.|, \d{4}|data \d{4})", s)
                       and not re.match(r"(Signs|Sense|Seism|Offset|Age)=", s)), "")
        if kaynak.startswith(("Sense=", "Signs=")):
            kaynak = ""
        guv = alan("CONF")
        if guv not in ("A", "B", "C"):
            continue
        fay_adi = re.sub(r"\s*fault in$", "", html.unescape(b[0]).strip()) if b else ""
        zon = zon_adi(b[1] if len(b) > 1 else "")
        if not zon and fay_adi:
            zon = fay_adi_tr(fay_adi)
        faylar.append({"z": zon, "g": guv,
                       "y": yon_adi(alan("SNS1"), alan("SNS2")), "k": kaynak,
                       "c": [[round(x, 4), round(y, 4)] for x, y in c]})
print(f"{len(faylar)} fay (AFEAD A/B/C)")

fnokta, fno = [], []
for k, f in enumerate(faylar):
    c = f["c"]
    for (x1, y1), (x2, y2) in zip(c[:-1], c[1:]):
        u = math.hypot((x2 - x1) * 85, (y2 - y1) * KY)
        for t in np.linspace(0, 1, max(2, int(u * 2) + 1)):  # ~0,5 km aralık
            fnokta.append((x1 + t * (x2 - x1), y1 + t * (y2 - y1))); fno.append(k)
fnokta = np.array(fnokta); fno = np.array(fno)
ab_mi = np.array([f["g"] in ("A", "B") for f in faylar])

for n, i in enumerate(ilceler):
    d = uzak[n]
    i["n4_50"] = int(np.sum((yil >= 1990) & (mag >= 4.0) & (d <= YAKIN)))
    i["n5_100"] = int(np.sum((yil >= 1990) & (mag >= 5.0) & (d <= BOLGE)))
    m = i["alan"].kutu_yakin(fnokta[:, 0], fnokta[:, 1], 300)
    i["fay"] = i["fay_ab"] = None
    i["zonlar"] = []
    if m.any():
        fd = i["alan"].uzaklik(fnokta[m, 0], fnokta[m, 1])
        no = fno[m]
        j = int(np.argmin(fd))
        i["fay"] = {"i": int(no[j]), "km": round(float(fd[j]), 1)}
        enk = np.full(len(faylar), np.inf)
        np.minimum.at(enk, no, fd)
        adlar = {}
        for k in np.argsort(enk):
            if enk[k] > 30:
                break
            ad = faylar[k]["z"]
            if ad and ad not in adlar:
                adlar[ad] = [int(k), round(float(enk[k]), 1)]
            if len(adlar) == 3:
                break
        i["zonlar"] = list(adlar.values())
        ab = ab_mi[no]
        if ab.any():
            fab = np.where(ab, fd, np.inf)
            en = float(fab.min())
            # aynı uzaklıktaki adaylardan (örneğin ikisi de ilçeden geçiyorsa) adı olan ve güvenilirliği yüksek olanı seç
            aday = sorted({int(k) for k in no[fab <= en + 0.05]},
                          key=lambda k: (faylar[k]["z"] == "", faylar[k]["g"], enk[k]))
            k = aday[0]
            i["fay_ab"] = {"i": k, "km": round(float(enk[k]), 1)}
for i in ilceler:
    i["sira"] = 1 + sum(1 for j in ilceler if j["n4_50"] > i["n4_50"])

# --- çıktı ---
sira = sorted(range(len(ilceler)), key=lambda n: (ilceler[n]["il"], ilceler[n]["ad"]))
yeni_no = {eski: yeni for yeni, eski in enumerate(sira)}
cikti_ilce, ozellik = [], []
for yeni, n in enumerate(sira):
    i = ilceler[n]
    cikti_ilce.append({k: i[k] for k in ("il", "ad", "lat", "lon", "kutu", "n4_50", "n5_100", "fay", "fay_ab", "zonlar", "sira")})
    ozellik.append({"type": "Feature", "id": yeni, "properties": {"n": yeni, "d": i["n4_50"]}, "geometry": yuvarla(i["geom"])})

# il sınırları: aynı sadeleştirilmiş kaplamadan birleştirilir, böylece ilçe sınırlarıyla tam çakışır
il_ozellik = []
for il in sorted({i["il"] for i in ilceler}):
    g = shapely.coverage_union_all([i["geom"] for i in ilceler if i["il"] == il])
    il_ozellik.append({"type": "Feature", "properties": {"il": il}, "geometry": yuvarla(g.boundary)})

depremler = []
for k in np.where(tut)[0]:
    s = ham[k]
    depremler.append([s["time"][:16], round(float(lat[k]), 3), round(float(lon[k]), 3), round(float(mag[k]), 1),
                      round(float(s["depth"] or 0)), s["magType"], yeni_no[int(en_i[k])], round(float(en_km[k]), 1)])
dagilim = sorted(i["n4_50"] for i in ilceler)
meta = {"yakin": YAKIN, "bolge": BOLGE, "katalog_son": depremler[-1][0][:10], "ilce_sayisi": len(ilceler),
        "n4_ortanca": dagilim[len(dagilim) // 2], "sinirlar": [0, 1, 5, 15, 40, 100]}


def yaz(ad, veri):
    p = os.path.join(CIKTI, ad)
    json.dump(veri, open(p, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print(f"{ad}: {os.path.getsize(p) / 1024:.0f} KB")


yaz("ilceler.json", {"meta": meta, "ilceler": cikti_ilce})
yaz("ilceler.geojson", {"type": "FeatureCollection", "features": ozellik})
yaz("iller.geojson", {"type": "FeatureCollection", "features": il_ozellik})
yaz("depremler.json", depremler)
yaz("faylar.json", faylar)
for il, ad in [("Eskişehir", "Odunpazarı"), ("Eskişehir", "Tepebaşı"), ("İstanbul", "Avcılar"),
               ("Kahramanmaraş", "Pazarcık"), ("Kütahya", "Gediz"), ("Düzce", "Merkez"), ("Bingöl", "Merkez")]:
    i = next((x for x in cikti_ilce if (x["il"], x["ad"]) == (il, ad)), None)
    if i is None:
        print(il, ad, "YOK"); continue
    f = faylar[i["fay_ab"]["i"]] if i["fay_ab"] else None
    print(il, ad, {k: i[k] for k in ("n4_50", "n5_100", "sira")}, i["fay"] and i["fay"]["km"],
          i["fay_ab"] and i["fay_ab"]["km"], f and (f["z"], f["g"], f["y"], f["k"]))
print("Pazarcık zonları:", [(faylar[k]["z"], km) for k, km in next(x for x in cikti_ilce if x["ad"] == "Pazarcık")["zonlar"]])
print("adsız fay oranı:", round(sum(1 for f in faylar if not f["z"]) / len(faylar), 2))
print("ortanca n4_50:", meta["n4_ortanca"])
