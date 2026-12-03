#!/bin/bash
ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT"
unset ELECTRON_RUN_AS_NODE ELECTRON_NO_ASAR
export PATH="${HOME}/.bun/bin:/usr/local/bin:/opt/homebrew/bin:$PATH"

echo "Starting MotionPlay server on :4000 ..."
(
  cd apps/server
  bun dist/index.js
) &
SERVER_PID=$!

echo "Starting MotionPlay web on :3000 ..."
(
  cd apps/web
  bunx next dev -H 0.0.0.0 -p 3000 --experimental-https --experimental-https-key ../../certs/key.pem --experimental-https-cert ../../certs/cert.pem
) &
WEB_PID=$!

echo "server pid=$SERVER_PID  web pid=$WEB_PID"
echo "Web: https://localhost:3000"
echo "Server: https://localhost:4000/health"
echo "Leaving port 3001 alone."
wait
