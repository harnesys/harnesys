# ghcr.io/harnesys/host — host API on Bun.
# Build context is the repo root: `docker build -f deploy/host.Dockerfile .`
FROM oven/bun:1.5.0-slim
WORKDIR /app

ENV NODE_ENV=production

# Debian (glibc), not Alpine: the browser pack installs upstream engine builds
# (obscura, chrome-for-testing) linked against glibc, and a musl host cannot
# exec them — the process dies with ENOENT because ld-linux is missing.
# git + node/npm + curl are required at runtime: plugin/skill install clones
# repos (git), curated LSP installs run `npm i -g` (see
# infra/lsp/install-lsp-binary.ts), and the git credential helper fetches tokens
# with `curl` (infra/source/drivers/git/git-credential-helper.ts).
# zsh/bash: interactive terminals run the login shell reported by SHELL. unzip
# extracts zip engine archives (chromium, brave); the libnss/libatk/libgbm/…
# set is chromium's headless runtime dependency list.
# openssh-client: SSH hosts drive ssh, ssh-keyscan, ssh-keygen, and sftp.
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        ca-certificates git nodejs npm curl zsh bash unzip openssh-client \
        libnss3 libatk1.0-0t64 libatk-bridge2.0-0t64 libcups2t64 libdrm2 \
        libgbm1 libasound2t64 libpango-1.0-0 libpangocairo-1.0-0 \
        libxkbcommon0 libxcomposite1 libxdamage1 libxfixes3 libxrandr2 \
        libxshmfence1 libxcursor1 libxi6 libxtst6 libx11-xcb1 \
        libdbus-1-3 fonts-liberation \
    && apt-get clean \
    && rm -rf /var/lib/apt/lists/*

# uv installs and manages Python runtimes for the toolchain page
# (`uv python install`). Copy the pinned binary from the official image; this
# stage is Debian/glibc, matching the image uv ships.
COPY --from=ghcr.io/astral-sh/uv:0.13.13 /uv /uvx /bin/

# rustup without a default toolchain: the toolchain page installs Rust
# toolchains on demand into /data/.rustup. Proxies land in /usr/local/bin so
# they survive the /data volume mount; the build-time RUSTUP_HOME is throwaway.
RUN curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | \
    CARGO_HOME=/usr/local RUSTUP_HOME=/tmp/rustup sh -s -- \
      -y --no-modify-path --default-toolchain none --profile minimal \
    && rm -rf /tmp/rustup

# Workspace layout must be complete BEFORE bun install: bun snapshots each
# workspace into node_modules/.bun at install time, so sources copied after
# install are invisible to resolution (add-ons fail with "Could not resolve
# @harnesys/sdk").
COPY package.json bun.lock tsconfig.json ./
COPY packages/brix/package.json packages/brix/
COPY packages/contracts/package.json packages/contracts/
COPY packages/sdk/package.json packages/sdk/
COPY packages/studio-shared/package.json packages/studio-shared/
COPY packages/harnesys/package.json packages/harnesys/
COPY packages/os-sandbox/package.json packages/os-sandbox/
COPY packages/create-addon/package.json packages/create-addon/
COPY apps/server/package.json apps/server/
COPY apps/webui/package.json apps/webui/
COPY apps/cli/package.json apps/cli/
COPY apps/desktop/package.json apps/desktop/
COPY add-ons add-ons
COPY packages/brix packages/brix
COPY packages/contracts packages/contracts
COPY packages/sdk packages/sdk
COPY packages/studio-shared packages/studio-shared
COPY packages/harnesys packages/harnesys
COPY packages/os-sandbox packages/os-sandbox
COPY apps/server/tsconfig.json apps/server/
COPY apps/server/assets apps/server/assets
COPY apps/server/src apps/server/src
COPY scripts scripts

RUN bun install --frozen-lockfile

# Build the built-in add-ons and stage their runtime payload beside the host's
# assets; the host resolves it through HARNESYS_ADDONS_DIR (see
# docs/add-ons/packaging-lifecycle.md). Ship the pinned ripgrep binary so file
# search does not fall back to the JS scanner inside the image.
RUN bun run addon:build && bun run addon:payload build/assets/add-ons \
    && bun scripts/ripgrep.ts --out /usr/local/bin/rg \
    && rm -rf .cache/ripgrep

# Create dedicated non-root runtime user (UID/GID 1000) and own /data before
# declaring the volume so fresh named volumes inherit 1000:1000 ownership.
RUN existing_user="$(getent passwd 1000 | cut -d: -f1 || true)" \
    && if [ -n "$existing_user" ] && [ "$existing_user" != "harnesys" ]; then userdel "$existing_user"; fi \
    && existing_group="$(getent group 1000 | cut -d: -f1 || true)" \
    && if [ -n "$existing_group" ] && [ "$existing_group" != "harnesys" ]; then groupdel "$existing_group"; fi \
    && groupadd -g 1000 harnesys \
    && useradd -u 1000 -g 1000 -d /data -s /bin/zsh -M harnesys \
    && mkdir -p /data \
    && chown -R harnesys:harnesys /data

ENV HARNESYS_HOME=/data
ENV HARNESYS_ADDONS_DIR=/app/build/assets/add-ons
# User-level state (git identity, bun/npm global packages, LSP binaries, node
# manager roots) must land on the /data volume to survive container replacement.
ENV HOME=/data
ENV SHELL=/bin/zsh
ENV BUN_INSTALL=/data/.bun
ENV NPM_CONFIG_PREFIX=/data/.npm-global
ENV PATH=/data/.bun/bin:/data/.npm-global/bin:/data/.local/bin:/data/go/bin:/data/.cargo/bin:$PATH
VOLUME /data

USER harnesys

EXPOSE 47474
CMD ["bun", "apps/server/src/main.ts"]
