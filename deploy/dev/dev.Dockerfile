# Dev image for the containerized Harnesys dev stand (`bun run dev`).
# The compose file bind-mounts the working tree at /app, so this image only
# provides the runtime toolchain the host expects — mirroring the production
# image (deploy/unified.Dockerfile): Debian/glibc, git, node/npm, curl, the
# login shells, openssh-client for SSH hosts, and the chromium runtime libs the
# browser pack needs. Alpine/musl is not an option here: upstream engine builds
# are linked against glibc and die with ENOENT on musl.
#
# Build context is the repo root:
#   docker build -f deploy/dev/dev.Dockerfile .

FROM oven/bun:1.5.0-slim

WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        ca-certificates git nodejs npm curl zsh bash unzip libatomic1 openssh-client \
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

COPY scripts/ripgrep.ts /tmp/ripgrep.ts
RUN HARNESYS_RIPGREP_CACHE=/tmp/ripgrep-cache bun /tmp/ripgrep.ts --out /usr/local/bin/rg \
    && rm -rf /tmp/ripgrep.ts /tmp/ripgrep-cache

# User-level state (bun and npm global packages, LSP binaries, git identity)
# must land on the /data volume, exactly like the production image.
ENV HOME=/data \
    SHELL=/bin/zsh \
    BUN_INSTALL=/data/.bun \
    NPM_CONFIG_PREFIX=/data/.npm-global \
    PATH=/data/.bun/bin:/data/.npm-global/bin:/data/.local/bin:/data/go/bin:/data/.cargo/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

VOLUME /data
