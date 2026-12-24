#!/usr/bin/env bash
# Codespace가 켜질 때마다 Outliner를 켜요. 안 뜨면 손으로: bash .devcontainer/start.sh
cd "$(dirname "$0")/.." || exit 1
ping() { curl -fs --noproxy '*' -o /dev/null http://127.0.0.1:4300/api/ping; }
show() {
  [ -n "${CODESPACE_NAME:-}" ] && echo "▶ 여기를 여세요: https://$CODESPACE_NAME-4300.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-app.github.dev}"
  echo "  (기록: /tmp/outliner.log)"
}
if ping; then echo "이미 켜져 있어요"; show; exit 0; fi
# setsid: 이 스크립트가 끝나도 서버는 계속 켜져 있게
setsid nohup python3 -m outliner > /tmp/outliner.log 2>&1 < /dev/null &
for _ in $(seq 60); do
  if ping; then echo "Outliner를 켰어요"; show; exit 0; fi
  sleep 0.5
done
echo "못 켰어요:" >&2
tail -20 /tmp/outliner.log >&2
exit 1
