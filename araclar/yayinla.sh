#!/bin/sh
# site/ klasörünü gh-pages dalına yayınlar (GitHub Pages bu daldan sunar).
set -e
cd "$(dirname "$0")/.."
git subtree split --prefix site -b gh-pages-yeni
git push -f origin gh-pages-yeni:gh-pages
git branch -D gh-pages-yeni
echo "yayında: https://xaena53.github.io/ilce-deprem-karnesi/"
