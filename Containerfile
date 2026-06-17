FROM docker.io/library/debian:trixie-slim

ARG AGENT_UID=1000
ARG AGENT_GID=1000
# renovate: datasource=node-version depName=node versioning=node
ARG NODE_LTS_VERSION=24.16.0
ARG NODE_LTS_LINUX_X64_SHA256=d804845d34eddc21dc1092b519d643ef40b1f58ec5dec5c22b1f4bd8fabde6c9
# Patchright and Playwright are treated as a coupled pin. Do not update one
# independently unless the browser smoke contract passes with the proposed pair.
# renovate: datasource=npm depName=patchright versioning=npm
ARG PATCHRIGHT_NODE_VERSION=1.59.4
# renovate: datasource=npm depName=playwright versioning=npm
ARG PLAYWRIGHT_NODE_VERSION=1.59.1
# Chrome comes from Google's stable .deb and is asserted during build so rebuilds
# fail loudly when Google stable advances.
ARG GOOGLE_CHROME_VERSION=149.0.7827.155

RUN apt-get update && apt-get install -y --no-install-recommends \
    bash \
    ca-certificates \
    curl \
    ffmpeg \
    jq \
    procps \
    x11-utils \
    xz-utils \
    xvfb \
    && rm -rf /var/lib/apt/lists/*

RUN curl -fsSL "https://nodejs.org/dist/v${NODE_LTS_VERSION}/node-v${NODE_LTS_VERSION}-linux-x64.tar.xz" \
      -o /tmp/node-lts.tar.xz \
    && printf '%s  /tmp/node-lts.tar.xz\n' "${NODE_LTS_LINUX_X64_SHA256}" | sha256sum -c - \
    && tar xJf /tmp/node-lts.tar.xz -C /usr/local --strip-components=1 --no-same-owner \
    && rm -f /tmp/node-lts.tar.xz \
    && test "$(command -v node)" = "/usr/local/bin/node" \
    && test "$(command -v npm)" = "/usr/local/bin/npm" \
    && node --version \
    && npm --version

RUN PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm install -g --omit=dev --no-audit --no-fund --no-progress \
      "playwright@${PLAYWRIGHT_NODE_VERSION}" \
      "playwright-core@${PLAYWRIGHT_NODE_VERSION}" \
      "patchright@${PATCHRIGHT_NODE_VERSION}" \
    && playwright --version \
    && patchright --version \
    && test -d /usr/local/lib/node_modules/playwright \
    && test -d /usr/local/lib/node_modules/playwright-core \
    && test -d /usr/local/lib/node_modules/patchright

RUN mkdir -p /opt/patchright-cli/.playwright \
    && curl -fsSL "https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb" \
      -o /tmp/google-chrome-stable_current_amd64.deb \
    && apt-get update \
    && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
      /tmp/google-chrome-stable_current_amd64.deb \
    && rm -f /tmp/google-chrome-stable_current_amd64.deb \
    && chrome_version="$(/opt/google/chrome/chrome --version | sed -E 's/.* ([0-9.]+).*/\1/')" \
    && test "${chrome_version}" = "${GOOGLE_CHROME_VERSION}" \
    && chmod -R a+rX /opt/patchright-cli/.playwright \
    && rm -rf /var/lib/apt/lists/*

COPY runtime/bin/entrypoint /usr/local/bin/entrypoint
COPY runtime/bin/patchright-cli /usr/local/bin/patchright-cli
COPY runtime/bin/playwright-cli /usr/local/bin/playwright-cli
COPY runtime/bin/xvfb-runner /usr/local/bin/xvfb-runner
COPY runtime/lib/patchright-cli /usr/local/lib/patchright-cli
COPY skills /opt/patchright-cli/skills

RUN chmod 0755 \
      /usr/local/bin/entrypoint \
      /usr/local/bin/patchright-cli \
      /usr/local/bin/playwright-cli \
      /usr/local/bin/xvfb-runner \
    && chmod -R a+rX /usr/local/lib/patchright-cli /opt/patchright-cli/skills \
    && groupadd -g "${AGENT_GID}" agent \
    && useradd -m -s /bin/bash -u "${AGENT_UID}" -g "${AGENT_GID}" agent \
    && install -d -o agent -g agent \
      /home/agent \
      /run/patchright-cli \
      /var/tmp/patchright-cli-cache \
      /var/tmp/patchright-cli-cache/ms-playwright/daemon \
      /var/tmp/patchright-cli-cache/npm \
      /var/tmp/patchright-cli-cache/xdg/cache \
      /var/tmp/patchright-cli-cache/xdg/config \
      /var/tmp/patchright-cli-cache/xdg/data \
      /var/tmp/patchright-cli-cache/xdg/state \
    && install -d -m 1777 /tmp/.X11-unix

ENV HOME=/home/agent
ENV PATCHRIGHT_CLI_CACHE_DIR=/var/tmp/patchright-cli-cache
ENV XDG_CACHE_HOME=/var/tmp/patchright-cli-cache/xdg/cache
ENV XDG_CONFIG_HOME=/var/tmp/patchright-cli-cache/xdg/config
ENV XDG_DATA_HOME=/var/tmp/patchright-cli-cache/xdg/data
ENV XDG_STATE_HOME=/var/tmp/patchright-cli-cache/xdg/state
ENV XDG_RUNTIME_DIR=/run/patchright-cli/xdg-runtime
ENV CHROME_CONFIG_HOME=/var/tmp/patchright-cli-cache/xdg/config
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/patchright-cli/.playwright
ENV PLAYWRIGHT_DAEMON_SESSION_DIR=/var/tmp/patchright-cli-cache/ms-playwright/daemon
ENV PLAYWRIGHT_MCP_BROWSER=chrome
ENV PLAYWRIGHT_MCP_EXECUTABLE_PATH=/opt/google/chrome/chrome
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
ENV PATCHRIGHT_CLI_CPU_LIMIT=4
ENV DO_NOT_TRACK=1
ENV NO_UPDATE_NOTIFIER=1
ENV DISABLE_TELEMETRY=1
ENV NPM_CONFIG_CACHE=/var/tmp/patchright-cli-cache/npm
ENV NPM_CONFIG_AUDIT=false
ENV NPM_CONFIG_FUND=false
ENV NPM_CONFIG_UPDATE_NOTIFIER=false
ENV NPM_CONFIG_PROGRESS=false
ENV NODE_PATH=/usr/local/lib/node_modules:/usr/local/lib/node_modules/patchright/node_modules

USER agent
WORKDIR /home/agent

ENTRYPOINT ["/usr/local/bin/entrypoint"]
CMD ["patchright-cli", "--help"]
