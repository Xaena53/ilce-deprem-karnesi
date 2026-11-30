#!/bin/sh
# Ham verileri veri/ham altına indirir. Sonra: python araclar/hazirla.py
set -e
cd "$(dirname "$0")/../veri/ham" 2>/dev/null || { mkdir -p "$(dirname "$0")/../veri/ham"; cd "$(dirname "$0")/../veri/ham"; }
GB=https://www.geoboundaries.org/data/snapshots/1c423398df24ddf6e730b116567d2181c9782778d0459c3f3b76ca2f9f12b6bc/gbOpen/TUR
curl -sL -o tur_adm1.geojson "$GB/ADM1/geoBoundaries-TUR-ADM1_simplified.geojson"
curl -sL -o tur_adm2.geojson "$GB/ADM2/geoBoundaries-TUR-ADM2_simplified.geojson"
curl -sL -o gem_active_faults_harmonized.geojson \
  https://raw.githubusercontent.com/GEMScienceTools/gem-global-active-faults/master/geojson/gem_active_faults_harmonized.geojson
B="minlatitude=35.3&maxlatitude=42.6&minlongitude=25.2&maxlongitude=45.3"
U=https://earthquake.usgs.gov/fdsnws/event/1/query
mkdir -p usgs
BUGUN=$(date -u +%Y-%m-%d)
for y in $(seq 1990 5 2025); do
  e=$((y+5))-01-01; [ $((y+5)) -gt 2026 ] && e=$BUGUN
  curl -s -o usgs/m4_$y.csv "$U?format=csv&starttime=$y-01-01&endtime=$e&$B&minmagnitude=4&orderby=time-asc"
done
curl -s -o usgs/m55_1900.csv "$U?format=csv&starttime=1900-01-01&endtime=1990-01-01&$B&minmagnitude=5.5&orderby=time-asc"
echo "tamam"
