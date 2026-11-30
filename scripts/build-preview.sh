#!/usr/bin/env bash
# Builds a static export whose asset paths are relative, so the home page can be
# served from any sub-path (used for previews). Output: preview/
set -euo pipefail
cd "$(dirname "$0")/.."
STATIC_EXPORT=1 NEXT_PUBLIC_ENGINE_CDN=1 npx next build
rm -rf ./preview && cp -r ./out ./preview
cd ./preview
rm -rf ./projects ./404 ./404.html ./index.txt ./robots.txt ./sitemap.xml
sed -i 's#"/_next/#"./_next/#g; s#(/_next/#(./_next/#g; s#\\"/_next/#\\"./_next/#g' index.html
sed -i 's#r.p="/_next/"#r.p="./_next/"#' _next/static/chunks/webpack-*.js
sed -i 's#url(/_next/static/media/#url(../media/#g' _next/static/css/*.css
# Some hosts reserve names that start with "_": move _next/ to assets/ and rewrite references.
mv _next assets
grep -rl '_next/' . | xargs sed -i 's#\./_next/#./assets/#g; s#"/_next/#"./assets/#g'
# pages-router leftovers and unused routes: not referenced by the app-router home page
find assets -name '_*' -type f -delete
rm -rf './assets/static/chunks/app/projects' ./assets/static/chunks/app/robots.txt ./assets/static/chunks/app/sitemap.xml ./assets/static/chunks/app/_not-found
