# İlçe Deprem Karnesi

Türkiye'deki 973 ilçenin her biri için şu soruları yanıtlayan tek sayfalık bir site:

- 1990'dan beri ilçenin 50 km yakınında kaç M4+ deprem oldu, Türkiye sıralamasında kaçıncı?
- 1900'den beri 100 km içindeki en büyük deprem hangisi?
- En yakın aktif fay ne kadar uzakta, adı ve türü ne, hangi kaynağa dayanıyor?
- Depremlerin büyüklük–zaman dağılımı ve çevre haritası.

Uzaklıklar ilçe **sınırına** göre ölçülür; ilçenin içinde kalan deprem 0 km sayılır.

## Çalıştırma

```sh
sh araclar/indir.sh            # ham verileri veri/ham altına indirir
pip install numpy "shapely>=2.1"
python araclar/hazirla.py      # site/veri/ altındaki dosyaları üretir (~5 dk)
cd site && python -m http.server 8000
```

Canlı: https://xaena53.github.io/ilce-deprem-karnesi/ (`sh araclar/yayinla.sh` ile `site/` klasörü `gh-pages` dalına yayınlanır).

Site durağan dosyalardan oluşur; GitHub Pages gibi herhangi bir durağan barındırmada çalışır. Harita için [MapLibre GL JS](https://maplibre.org/) (BSD-3) `site/lib/` altında, yazı tipleri (Outfit, JetBrains Mono; SIL OFL) `site/yazi/` altında siteyle birlikte gelir.

## Veri

| Veri | Kaynak | Lisans |
|---|---|---|
| Depremler | [USGS FDSN olay kataloğu](https://earthquake.usgs.gov/fdsnws/event/1/): 1990 sonrası M4+, 1900–1989 M5,5+ | Kamu malı |
| İlçe ve il sınırları | [geoBoundaries](https://www.geoboundaries.org/) TUR ADM1/ADM2 tam çözünürlük, © OpenStreetMap katkıcıları | ODbL |
| Aktif faylar | [AFEAD, Active Faults of Eurasia Database](http://neotec.ginras.ru/index/english/database_eng.html), Rusya Bilimler Akademisi Jeoloji Enstitüsü ([Zelenin vd., 2022](https://doi.org/10.5194/essd-14-4489-2022)) | Aşağıdaki nota bakın |
| Altlık harita | [OpenFreeMap](https://openfreemap.org/), © OpenMapTiles, © OpenStreetMap katkıcıları | ODbL |
| Kabartma | [AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) (SRTM, GMTED, ETOPO1 ve diğerleri) | Kaynaklarına göre |

İlçe sınırları tam çözünürlükten, komşu ilçelerin ortak sınırları korunarak (~250 m tolerans, `shapely.coverage_simplify`) sadeleştirilir. İl sınırları aynı sadeleştirilmiş ilçelerden birleştirildiği için ilçe sınırlarıyla tam çakışır.

### Faylar hakkında

- AFEAD, yayımlanmış çalışmaların derlemesidir. Türkiye'deki fayların büyük kısmının birincil kaynağı MTA'nın Türkiye Diri Fay Haritası'dır (Emre vd., 2013). Veritabanının kullanım kuralı gereği her fay için birincil kaynak gösterilir (haritada fayın üzerine gelince).
- Yalnız A (kanıtlanmış), B (belirgin yüzey izi) ve C (az kanıtlı) güvenilirlik sınıfları alınır. D sınıfı ("aktif olduğu ileri sürülmüş, kanıtı yetersiz") alınmaz.
- Veritabanı 1:1.000.000 ölçeğindedir; bölgesel bakış içindir, parsel ölçeğinde kullanılamaz.
- Fay adları kaynakta Türkçe harfler olmadan ve İngilizce eklerle yazılmıştır ("Eskisehir South"). `hazirla.py` bunları sözcük düzeyinde Türkçeleştirir ("Eskişehir Güney Fayı"). Hareket türleri makalenin Tablo 1'ine göre çevrilir.
- AFEAD için açık bir lisans metni yayımlanmamıştır; veritabanı serbestçe indirilebilir ve kullanım kuralları atıf ile sınırlıdır.

### Sınırlar

- USGS kataloğu 1990 öncesinde ve M4 altında Türkiye için eksiksiz değildir; eşikler bu yüzden seçildi. Grafikte 1990 öncesi M5,5 altı bölge taranmış olarak gösterilir.
- Büyüklük türleri karışıktır (Mw, mb, ML).
- USGS kataloğunda birkaç saniye arayla kaydedilmiş çok yakın olay çiftleri var (yaklaşık 15 çift). Bir kısmı aynı depremin ayrı çözümleri olabilir, bir kısmı gerçek deprem fırtınası. Ayrım veriden yapılamadığı için katalog olduğu gibi kullanıldı.
- Site geçmiş kayıtları özetler. Bina ve zemin riski için AFAD Türkiye Deprem Tehlike Haritası'na ve yetkili mühendislik değerlendirmesine başvurun.

## Lisans

Kod MIT. `site/veri/` altındaki türetilmiş veri, kaynaklarının lisanslarını ve kullanım koşullarını taşır (yukarıdaki tablo).
