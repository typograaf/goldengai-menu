#!/bin/sh
# Push the site to the gh-pages branch (GitHub Pages serves it).
# The fonts are not in the source repo but are part of the published site.
set -e
cd "$(dirname "$0")"
node test/fuzz.mjs 1500
OUT="$(mktemp -d)"
cp index.html style.css "$OUT"/
cp -R js assets fonts vendor "$OUT"/
touch "$OUT"/.nojekyll
cd "$OUT"
git init -q
git checkout -q -b gh-pages
git add -A
git -c user.name=typograaf -c user.email=hello@typografie.be commit -q -m "Deploy"
git push -f https://github.com/typograaf/goldengai-menu.git gh-pages:gh-pages
cd /
rm -rf "$OUT"
echo "deployed: https://typograaf.github.io/goldengai-menu/"
