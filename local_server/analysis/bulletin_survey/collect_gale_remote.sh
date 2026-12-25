#!/usr/bin/env bash
# collect_gale_remote.sh — 운영 서버(Fly) 안에서 collect.js 를 한 달씩 돌려 강풍 통보문을 raw_gale/ 로 가져온다.
# 까닭: 방재기상플랫폼 계정이 Fly.io 비밀 값에만 있다. 서버에는 /tmp 에만 쓰고, 한 달이 끝날 때마다 지운다.
# [연계] ← .github/workflows/gale-bulletin-once.yml / → collect.js · raw_gale/<YYYY-MM>/<관서>.json
set -uo pipefail
cd "$(dirname "$0")"
mkdir -p raw_gale
SRC=$(gzip -9c collect.js | base64 -w0)
S=/app/local_server/analysis/bulletin_survey
fail=0
for ym in $(for i in $(seq 0 24); do date -d "2024-12-01 +$i month" +%Y-%m; done); do
  [ -d "raw_gale/$ym" ] && continue
  q='6:강풍'; [ "$ym" = 2026-12 ] && q='6:강풍,6:풍랑,6:태풍,7:'
  ok=0
  for try in 1 2 3; do
    timeout 3000 flyctl ssh console -a seagnal-server -C "sh -c 'D=/tmp/gale_$ym; rm -rf \$D; mkdir -p \$D/out; echo $SRC | base64 -d | gunzip > \$D/collect.js; nice -n 19 node --max-old-space-size=160 \$D/collect.js --month=$ym --queries=$q --out=\$D/out --known=$S/raw,$S/raw_2024; R=\$?; [ \$R = 0 ] && echo ==TAR== && tar -C \$D/out -cz . | base64 -w0 && echo && echo ==END==; rm -rf \$D; exit \$R'" < /dev/null > /tmp/o.txt 2>/tmp/e.txt
    tr -d '\r' < /tmp/o.txt | sed '/==TAR==/,$d'; tail -3 /tmp/e.txt
    if grep -q '==END==' /tmp/o.txt; then
      tr -d '\r' < /tmp/o.txt | sed -n '/==TAR==/{n;p}' | base64 -d | tar -xz -C raw_gale && ok=1 && break
    fi
    echo "[$ym] $try 번째 실패"; sleep 60
  done
  # 첫 달부터 안 되면(접속·로그인 문제) 더 두드리지 않는다 — 계정이 잠기지 않게
  [ $ok = 0 ] && { fail=1; echo "::error::$ym 수집 실패 — 멈춤"; break; }
done
exit $fail
