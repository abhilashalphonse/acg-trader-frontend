#!/usr/bin/env bash
# Execute ONLY on a disposable dedicated MT5 acceptance runner. Never on a production host.
set -euo pipefail
umask 077
: "${RUNNER_TEMP:?}" "${GITHUB_WORKSPACE:?}" "${PR72_BACKEND_SHA:?}" "${PR72_FRONTEND_SHA:?}" "${RECOVERY_SHA:?}"
[[ "${PR72_BACKEND_SHA}" =~ ^[0-9a-f]{40}$ && "${PR72_FRONTEND_SHA}" =~ ^[0-9a-f]{40}$ ]]
[[ "$RECOVERY_SHA" == 30254b958b26dccbf0ce8efb0838869b21fcb3ca ]]
cd "$GITHUB_WORKSPACE"
test "$(git -C backend rev-parse HEAD)" = "$PR72_BACKEND_SHA"
test "$(git -C frontend rev-parse HEAD)" = "$PR72_FRONTEND_SHA"
test "$(git -C recovery rev-parse HEAD)" = "$RECOVERY_SHA"
git -C backend cat-file -e HEAD:src/modules/market-data/adapters/mt5.adapter.js
git -C recovery cat-file -e HEAD:src/modules/market-data/adapters/mt5.adapter.js
CONFIG=/etc/acg-acceptance/mt5-readonly.env
# Allowlist only the four dedicated market-data settings. No DB, trading or production credentials.
python3 - "$CONFIG" <<'PY'
import os, re, sys, stat
p=sys.argv[1]
s=os.stat(p)
assert stat.S_ISREG(s.st_mode) and not os.path.islink(p) and s.st_uid == os.getuid() and stat.S_IMODE(s.st_mode)==0o600
required={'MARKET_MT5_BRIDGE_URL','MARKET_MT5_HISTORY_URL','MARKET_MT5_BRIDGE_TOKEN','MARKET_MT5_SYMBOL_MAP'}
keys=set()
for line in open(p):
    line=line.rstrip('\n')
    k,sep,v=line.partition('=')
    assert sep and k in required and k not in keys and v and '\r' not in v
    keys.add(k)
assert keys==required
PY
tag="acg-mt5-ci-${GITHUB_RUN_ID:?}-${GITHUB_RUN_ATTEMPT:?}"
network="$tag"
mongo="$tag-mongo"
job="$tag-job"
db="acg_mt5_acceptance_$(date +%s%N)"
image="mcr.microsoft.com/playwright:v1.56.1-noble"
report="$RUNNER_TEMP/pr72-e2e-result.json"
work=$(mktemp -d "$RUNNER_TEMP/acg-mt5-pair.XXXXXX")
rm -f "$report"
cleanup(){
  docker rm -f -v "$job" "$mongo" >/dev/null 2>&1 || true
  docker network rm "$network" >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT
# Install locked dependencies before supplying any private feed credential.
docker run --rm -v "$GITHUB_WORKSPACE:/work" -w /work "$image" bash -ec '
  test "$(node -p "process.versions.node.split(\".\")[0]")" = 22
  (cd backend && npm ci --no-audit)
  (cd recovery && npm ci --no-audit)
  (cd frontend && npm ci --no-audit && npm install --no-save --no-audit --no-fund playwright@1.56.1)
'
docker network create "$network" >/dev/null
docker run -d --name "$mongo" --network "$network" --network-alias acg-mt5-pilot-mongo mongo:7 mongod --replSet acg-mt5 --bind_ip_all >/dev/null
for i in $(seq 1 50); do
  if docker exec "$mongo" mongosh --quiet --eval 'db.adminCommand({ping:1}).ok' 2>/dev/null | grep -qx 1; then break; fi
  sleep 1
done
docker exec "$mongo" mongosh --quiet --eval 'rs.initiate({_id:"acg-mt5",members:[{_id:0,host:"acg-mt5-pilot-mongo:27017"}]})' >/dev/null
for i in $(seq 1 50); do
  if docker exec "$mongo" mongosh --quiet --eval 'db.hello().isWritablePrimary' 2>/dev/null | grep -qx true; then break; fi
  sleep 1
done
docker exec "$mongo" mongosh --quiet --eval 'db.hello().isWritablePrimary' | grep -qx true
# Browser and backend share one isolated container; CI control endpoint remains localhost-only.
# Only aggregate evidence leaves it. No Docker socket, host networking, or production DB mounts.
set +e
docker run --name "$job" --network "$network" --shm-size=1g \
  --env-file "$CONFIG" \
  -e CI=true -e NODE_ENV=test -e LOG_LEVEL=warn -e PORT=4000 \
  -e PR72_E2E_DISPOSABLE=1 -e PR72_MT5_PRIVATE_ACCEPTANCE=1 -e PR72_MARKET_PROVIDER=mt5 \
  -e MARKET_GATEWAY_ENABLED=true -e MARKET_PROVIDER=mt5 -e MARKET_UNIVERSE_MODE=explicit -e MARKET_SYMBOLS=BTCUSD,EURUSD \
  -e MARKET_MT5_CURSOR_FILE=/tmp/mt5-cursor.json -e MARKET_CLOSED_CANDLE_RECONCILIATION_ENABLED=false \
  -e MONGODB_URI="mongodb://acg-mt5-pilot-mongo:27017/$db?replicaSet=acg-mt5" \
  -e ACG_MONGO_RAILWAY_CUTOVER=false -e PLATFORM_EVENTS_ENABLED=false -e TRADING_API_ENABLED=true \
  -e NEWS_TRADING_ENFORCEMENT=false -e WEEKEND_HOLDING_ENFORCEMENT=false -e WEEKEND_WORKER_ENABLED=false \
  -e TRADING_PERMISSION_SHADOW_ENABLED=false -e ACG_ALERTS_ENABLED=false -e ACG_ALERTS_STAGE2_CAPTURE=false \
  -e ACG_AI_FUNDED_LIVE_ENABLED=false -e CORS_ORIGINS=http://127.0.0.1:5174 \
  -e PR72_E2E_PRIVATE_DATA=/tmp/acg-private/fixtures.json -e PR72_E2E_REPORT=/tmp/acg-private/report.json \
  -e PR72_BACKEND_SHA -e PR72_FRONTEND_SHA -e RECOVERY_SHA -e RECOVERY_CHECKOUT=/work/recovery \
  -e RUNNER_TEMP=/tmp/acg-private -e PR72_READONLY_RELEASE_AUDIT=1 -e PR72_AUDIT_DATABASE="$db" \
  -e VITE_ACG_TRADER_API_BASE=http://127.0.0.1:4000 -e VITE_ACG_TRADER_WS_URL=ws://127.0.0.1:4000/v1/ws \
  -e VITE_ACG_TRADER_TENANT=acg-pr72-ci -e VITE_ACG_EXECUTION_V4_ENABLED=true \
  -v "$GITHUB_WORKSPACE:/work" -w /work "$image" bash -ec '
    umask 077
    mkdir -p "$RUNNER_TEMP"
    stage(){ printf "%s\n" "$1" > "$RUNNER_TEMP/stage"; }
    stage startup
    # Use the pinned Playwright image Chromium, not an external browser install.
    export PR72_USE_BUNDLED_CHROMIUM=1
    (cd backend && exec node scripts/pr72-ci-e2e-harness.js) >"$RUNNER_TEMP/backend.log" 2>&1 &
    backend=$!
    (cd frontend && exec npm run dev -- --host 127.0.0.1 --port 5174) >"$RUNNER_TEMP/frontend.log" 2>&1 &
    frontend=$!
    trap "kill $backend $frontend 2>/dev/null || true" EXIT
    for i in $(seq 1 90); do
      if test -s "$PR72_E2E_PRIVATE_DATA" && curl -fsS http://127.0.0.1:4000/health/live >/dev/null 2>&1 && curl -fsS http://127.0.0.1:5174/ >/dev/null 2>&1; then break; fi
      kill -0 "$backend" "$frontend" 2>/dev/null || exit 1
      sleep 2
    done
    test -s "$PR72_E2E_PRIVATE_DATA"
    curl -fsS http://127.0.0.1:4000/health/live >/dev/null
    curl -fsS http://127.0.0.1:5174/ >/dev/null
    stage browser
    node frontend/tests/ui/pr72-release-browser.mjs >"$RUNNER_TEMP/browser.log" 2>&1
    stage financial-inventory
    node backend/scripts/pr72-release-readonly-inventory.js --expect-approved >"$RUNNER_TEMP/inventory.log" 2>&1
    stage shutdown
    kill -TERM "$backend" "$frontend"
    wait "$backend"
    stage recovery
    node backend/scripts/policy-recovery-rehearsal.js >"$RUNNER_TEMP/rehearsal.log" 2>&1
  ' >"$work/container.log" 2>&1
status=$?
set -e
# Copy only the report, never session state, logs or credentials. Verify exact pair.
if docker cp "$job:/tmp/acg-private/report.json" "$work/raw.json" >/dev/null 2>&1; then
  python3 - "$work/raw.json" "$report" "$PR72_BACKEND_SHA" "$PR72_FRONTEND_SHA" <<'PY'
import json,sys
d=json.load(open(sys.argv[1]))
assert d.get('backendSha')==sys.argv[3] and d.get('frontendSha')==sys.argv[4]
safe={k:d.get(k) for k in ('outcome','provider','providerLive','backendSha','frontendSha')}
safe['checksPassed']=len(d.get('checks',[]))
json.dump(safe,open(sys.argv[2],'w'))
PY
fi
if [ "$status" -ne 0 ]; then
  stage=unknown
  if docker cp "$job:/tmp/acg-private/stage" "$work/stage" >/dev/null 2>&1; then
    case "$(cat "$work/stage")" in startup|browser|financial-inventory|shutdown|recovery) stage="$(cat "$work/stage")";; esac
  fi
  echo "::error::Private MT5 paired acceptance failed at $stage; raw private logs are not published."
  exit "$status"
fi
test -s "$report"
python3 - "$report" <<'PY'
import json,sys
d=json.load(open(sys.argv[1]))
assert d['outcome']=='PASS' and d['provider']=='mt5' and d['providerLive'] is True
PY
echo 'NATIVE_MT5_PAIRED_ACCEPTANCE_PASS'
