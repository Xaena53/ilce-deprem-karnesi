#!/bin/sh
# Ham verileri veri/ham altına indirir. Sonra: python araclar/hazirla.py
set -e
HAM="$(cd "$(dirname "$0")/.." && pwd)/veri/ham"
mkdir -p "$HAM/usgs" "$HAM/afead"
cd "$HAM"

# İlçe ve il sınırları: geoBoundaries tam çözünürlük (OpenStreetMap, ODbL)
GB=https://www.geoboundaries.org/data/snapshots/1c423398df24ddf6e730b116567d2181c9782778d0459c3f3b76ca2f9f12b6bc/gbOpen/TUR
curl -sSL -o tur_adm1_tam.geojson "$GB/ADM1/geoBoundaries-TUR-ADM1.geojson"
curl -sSL -o tur_adm2_tam.geojson "$GB/ADM2/geoBoundaries-TUR-ADM2.geojson"

# Aktif faylar: AFEAD (GIN RAS), A-B-C güvenilirlik paftaları; Türkiye 9-12 numaralı paftalarda
for n in 9 10 11 12; do
  curl -sSL -m 600 -o "afead/AFEAD-38_ABC-$n.kml" "http://neotec.ginras.ru/database/data_2023/AFEAD-38_ABC-$n.kml"
done

# Depremler: USGS FDSN, 5 yıllık parçalar (servis büyük yanıtları kesebiliyor)
B="minlatitude=35.3&maxlatitude=42.6&minlongitude=25.2&maxlongitude=45.3"
U=https://earthquake.usgs.gov/fdsnws/event/1/query
BUGUN=$(date -u +%Y-%m-%d)
for y in $(seq 1990 5 2025); do
  e=$((y+5))-01-01; [ "$((y+5))" -gt "${BUGUN%%-*}" ] && e="${BUGUN}T23:59:59"
  curl -sS -o "usgs/m4_$y.csv" "$U?format=csv&starttime=$y-01-01&endtime=$e&$B&minmagnitude=4&orderby=time-asc"
done
curl -sS -o usgs/m55_1900.csv "$U?format=csv&starttime=1900-01-01&endtime=1990-01-01&$B&minmagnitude=5.5&orderby=time-asc"
echo "tamam"
