# İlçe Deprem Karnesi

Türkiye'deki 973 ilçenin her biri için şu soruları yanıtlayan tek sayfalık bir site:

- 1990'dan beri ilçenin 50 km yakınında kaç M4+ deprem oldu, Türkiye sıralamasında kaçıncı?
- 1900'den beri 100 km içindeki en büyük deprem hangisi?
- En yakın aktif fay ne kadar uzakta, türü ne?
- Yıllara göre deprem sayısı ve çevre haritası.

Uzaklıklar ilçe **sınırına** göre ölçülür; ilçenin içinde kalan deprem 0 km sayılır.

## Çalıştırma

```sh
sh araclar/indir.sh          # ham verileri veri/ham altına indirir
python araclar/hazirla.py    # site/veri/*.json üretir (numpy gerekir, ~2 dk)
cd site && python -m http.server 8000
```

## Veri

| Veri | Kaynak | Lisans |
|---|---|---|
| Depremler | [USGS FDSN olay kataloğu](https://earthquake.usgs.gov/fdsnws/event/1/): 1990 sonrası M4+, 1900–1989 M5,5+ | Kamu malı |
| İlçe ve il sınırları | [geoBoundaries](https://www.geoboundaries.org/) TUR ADM1/ADM2, © OpenStreetMap katkıcıları | ODbL |
| Aktif faylar | [GEM Global Active Faults](https://github.com/GEMScienceTools/gem-global-active-faults) (EMME, SHARE) | CC BY-SA 4.0 |

Sınırlar:
- USGS kataloğu 1990 öncesinde ve M4 altında Türkiye için eksiksiz değildir; bu yüzden eşikler yukarıdaki gibi seçildi.
- Büyüklük türleri karışıktır (Mw, mb, ML).
- Fay verisi bölgesel ölçekli bir derlemedir. Türkiye'nin resmî diri fay haritası MTA tarafından yayımlanır.
- Site geçmiş kayıtları özetler. Bina ve zemin riski için AFAD Türkiye Deprem Tehlike Haritası'na ve yetkili mühendislik değerlendirmesine başvurun.

## Lisans

Kod MIT. `site/veri/` altındaki türetilmiş veri, kaynaklarının lisanslarını taşır (yukarıdaki tablo).
