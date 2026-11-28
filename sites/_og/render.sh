#!/bin/sh
# Renders a demo site's OpenGraph image (1200x630) with headless Chromium or Chrome.
#   sites/_og/render.sh                   → sites/thesportshubutah/og-image.png
#   sites/_og/render.sh letsplaysoccer    → sites/letsplaysoccer/og-image.png
set -e
cd "$(dirname "$0")"
NAME="${1:-thesportshubutah}"
CHROME="${CHROME:-/Applications/Chromium.app/Contents/MacOS/Chromium}"
[ -x "$CHROME" ] || CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
OUT="$PWD/../$NAME/og-image.png"
RAW="$(mktemp -t og).png"
# Headless Chrome's viewport is 121px shorter than its window, so a 751px window gives a
# 630px page; the screenshot is the whole window, so keep its top 630px.
"$CHROME" --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=1 \
	--allow-file-access-from-files --window-size=1200,751 --virtual-time-budget=8000 \
	--screenshot="$RAW" "file://$PWD/$NAME.html" 2>/dev/null
swift croptop.swift "$RAW" "$OUT" 1200 630
rm -f "$RAW"
echo "wrote $OUT"
