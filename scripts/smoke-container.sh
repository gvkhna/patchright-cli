#!/usr/bin/env bash
set -euo pipefail

image="${PATCHRIGHT_CLI_IMAGE:-localhost/patchright-cli:dev}"

podman run --rm "${image}" bash -lc '
set -euo pipefail

expected_node="v24.16.0"
expected_playwright="Version 1.59.1"
expected_patchright="Version v1.59.4"
expected_chrome="149.0.7827.155"

test "$(node --version)" = "${expected_node}"
test "$(playwright --version)" = "${expected_playwright}"
test "$(patchright --version)" = "${expected_patchright}"

chrome_version="$(/opt/google/chrome/chrome --version | sed -E "s/.* ([0-9.]+).*/\1/")"
test "${chrome_version}" = "${expected_chrome}"

test "${PLAYWRIGHT_BROWSERS_PATH}" = "/opt/patchright-cli/.playwright"
test "${PLAYWRIGHT_MCP_BROWSER}" = "chrome"
test "${PLAYWRIGHT_MCP_EXECUTABLE_PATH}" = "/opt/google/chrome/chrome"
test -x "${PLAYWRIGHT_MCP_EXECUTABLE_PATH}"
test -d "${PLAYWRIGHT_DAEMON_SESSION_DIR}"
xvfb-runner status

patchright-cli --help | grep -q "open \\[url\\]"
playwright-cli --help | grep -q "Runtime note: playwright-cli"

set +e
install_output="$(patchright-cli install --json 2>&1)"
install_status=$?
set -e
test "${install_status}" -ne 0
grep -q "browser installation commands are disabled" <<<"${install_output}"

patchright-cli -s=smoke open about:blank

session_file=""
for _ in $(seq 1 40); do
  session_file="$(find "${PLAYWRIGHT_DAEMON_SESSION_DIR}" -name smoke.session -print -quit)"
  if [[ -n "${session_file}" && -s "${session_file}" ]]; then
    break
  fi
  sleep 0.25
done
test -n "${session_file}"

cdp_port="$(jq -r ".browser.launchOptions.cdpPort" "${session_file}")"
test "${cdp_port}" != "null"
test "${cdp_port}" -gt 0

curl -fsS "http://127.0.0.1:${cdp_port}/json/version" \
  | jq -e ".Browser | startswith(\"Chrome/\")" >/dev/null

patchright-cli -s=smoke close
'
