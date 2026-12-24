---
name: dashboard-postgres17-chromium
default: false
provides: [postgres, chromium]
---

Opt-in Debian Bookworm amd64 environment. The builder supplies the approved base
and harness; this recipe does not select an image. Debian/PGDG packages use exact
versions and APT's signed repository metadata and package hashes. Direct downloads
are SHA-256 checked before extraction. Node 24.11.0 satisfies Dashboard's Node 24
requirement; pnpm 10.34.5 and Playwright 1.64.1 match package.json/pnpm-lock.yaml.
Chromium 156.0.8078.4 (revision 1248) and FFmpeg revision 1013 are selected by that
Playwright package's browsers.json, not by a floating browser installer.

## Install

- sh -ec 'umask 022; set -eu; . /etc/os-release; test "$ID:$VERSION_CODENAME" = debian:bookworm; apt-get update; DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends ca-certificates=20250419~deb12u2 curl=7.88.1-10+deb12u15; curl --fail --silent --show-error --location https://www.postgresql.org/media/keys/ACCC4CF8.asc -o /usr/share/keyrings/aq-pgdg.asc; printf "%s  %s\n" 0144068502a1eddd2a0280ede10ef607d1ec592ce819940991203941564e8e76 /usr/share/keyrings/aq-pgdg.asc | sha256sum --check --status; echo "deb [signed-by=/usr/share/keyrings/aq-pgdg.asc] https://apt.postgresql.org/pub/repos/apt bookworm-pgdg main 17" > /etc/apt/sources.list.d/aq-pgdg.list; echo "deb [signed-by=/usr/share/keyrings/debian-archive-keyring.gpg] https://deb.debian.org/debian bookworm-backports main" > /etc/apt/sources.list.d/aq-bookworm-backports.list; apt-get update; DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends systemd-standalone-sysusers=254.26-1~bpo12+1 systemd-standalone-tmpfiles=254.26-1~bpo12+1; DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends postgresql-common=297.pgdg12+1; printf "\ncreate_main_cluster = false\n" >> /etc/postgresql-common/createcluster.conf; DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends postgresql-17=17.12-1.pgdg12+1 postgresql-client-17=17.12-1.pgdg12+1 libpq5=17.12-1.pgdg12+1; ln -sf /usr/lib/postgresql/17/bin/pg_config /usr/local/bin/pg_config; rm -f /etc/ssl/private/ssl-cert-snakeoil.key /etc/ssl/certs/ssl-cert-snakeoil.pem; apt-get clean; rm -rf /var/lib/apt/lists/*'
- sh -ec 'umask 022; for tool in initdb pg_ctl postgres psql createdb; do ln -sf "/usr/lib/postgresql/17/bin/$tool" "/usr/local/bin/$tool"; done'
- sh -ec 'umask 022; test "$(dpkg --print-architecture)" = amd64; apt-get update; DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends python3=3.11.2-1+b1 xz-utils=5.4.1-1+deb12u2 unzip=6.0-28+deb12u1 build-essential=12.9 pkg-config=1.8.1-1 libssl-dev=3.0.22-1~deb12u2; stage=$(mktemp -d); trap "rm -rf \"$stage\"" EXIT; cd "$stage"; curl -4fLsS https://nodejs.org/dist/v24.11.0/node-v24.11.0-linux-x64.tar.xz -o node.tar.xz; curl -4fLsS https://registry.npmjs.org/pnpm/-/pnpm-10.34.5.tgz -o pnpm.tgz; printf "%s  %s\n" 46da9a098973ab7ba4fca76945581ecb2eaf468de347173897044382f10e0a0a node.tar.xz ccb5c479cab1b00621325bfe7d4c9a8a8031e7a525d7249e275ecbec81b08db2 pnpm.tgz | sha256sum -c -; mkdir -p /opt/aq-dashboard-node /opt/aq-dashboard-pnpm; tar -xJf node.tar.xz -C /opt/aq-dashboard-node --strip-components=1; tar -xzf pnpm.tgz -C /opt/aq-dashboard-pnpm --strip-components=1; for tool in node npm npx; do ln -sf "/opt/aq-dashboard-node/bin/$tool" "/usr/local/bin/$tool"; done; ln -sf /opt/aq-dashboard-pnpm/bin/pnpm.cjs /usr/local/bin/pnpm; apt-get clean; rm -rf /var/lib/apt/lists/*'
- sh -ec 'umask 022; apt-get update; DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends libasound2=1.2.8-1+b1 libatk-bridge2.0-0=2.46.0-5 libatk1.0-0=2.46.0-5 libatspi2.0-0=2.46.0-5 libcairo2=1.16.0-7 libcups2=2.4.2-3+deb12u9 libdbus-1-3=1.14.10-1~deb12u1 libdrm2=2.4.114-1+b1 libgbm1=22.3.6-1+deb12u2 libglib2.0-0=2.74.6-2+deb12u9 libnspr4=2:4.35-1 libnss3=2:3.87.1-1+deb12u4 libpango-1.0-0=1.50.12+ds-1 libx11-6=2:1.8.4-2+deb12u2 libxcb1=1.15-1 libxcomposite1=1:0.4.5-1 libxdamage1=1:1.1.6-1 libxext6=2:1.3.4-1+b1 libxfixes3=1:6.0.0-2 libxkbcommon0=1.5.0-1 libxrandr2=2:1.5.2-2+b1 fonts-liberation=1:1.07.4-11 fonts-noto-color-emoji=2.042-0+deb12u1 libfontconfig1=2.14.1-4 libfreetype6=2.12.1+dfsg-5+deb12u4; apt-get clean; rm -rf /var/lib/apt/lists/*'
- sh -ec 'umask 022; stage=$(mktemp -d); trap "rm -rf \"$stage\"" EXIT; cd "$stage"; curl -4fLsS https://registry.npmjs.org/playwright-core/-/playwright-core-1.64.1.tgz -o playwright-core.tgz; curl -4fLsS https://cdn.playwright.dev/builds/cft/156.0.8078.4/linux64/chrome-linux64.zip -o chromium.zip; curl -4fLsS https://cdn.playwright.dev/builds/cft/156.0.8078.4/linux64/chrome-headless-shell-linux64.zip -o headless.zip; curl -4fLsS https://cdn.playwright.dev/dbazure/download/playwright/builds/ffmpeg/1013/ffmpeg-linux.zip -o ffmpeg.zip; printf "%s  %s\n" 3af03703c967c95037454f2283f709d53ce804a4776d4219d319f5bbcc2a0185 playwright-core.tgz 43fd31766c7533a02dda2ded5ad50c2f861cd5400be7509c0abad71129f79d79 chromium.zip c3e50596aef52c58f8fda3c6b3411c33d34c88b177b3ed1c2243359fd3b8ba20 headless.zip ee986434d158f74fb5d9c5ff1092026ceedb63f324fe90b5be89460926b7b679 ffmpeg.zip | sha256sum -c -; mkdir -p /opt/aq-browser/node_modules/playwright-core /opt/aq-browser/node_modules/.bin /opt/aq-browser/browsers/chromium-1248 /opt/aq-browser/browsers/chromium_headless_shell-1248 /opt/aq-browser/browsers/ffmpeg-1013; tar -xzf playwright-core.tgz -C /opt/aq-browser/node_modules/playwright-core --strip-components=1; ln -sf ../playwright-core/cli.js /opt/aq-browser/node_modules/.bin/playwright; unzip -q chromium.zip -d /opt/aq-browser/browsers/chromium-1248; unzip -q headless.zip -d /opt/aq-browser/browsers/chromium_headless_shell-1248; unzip -q ffmpeg.zip -d /opt/aq-browser/browsers/ffmpeg-1013; chmod -R a+rX /opt/aq-browser; agent_home=$(getent passwd agent | cut -d: -f6); install -d -o agent -g agent "$agent_home/.cache"; test ! -e "$agent_home/.cache/ms-playwright"; ln -s /opt/aq-browser/browsers "$agent_home/.cache/ms-playwright"'

## Check

- test "$(id -u agent)" = 10002
- test ! -d /var/lib/postgresql/17/main
- test ! -e /etc/ssl/private/ssl-cert-snakeoil.key
- test ! -e /usr/lib/systemd/systemd
- test "$(pg_config --bindir)" = /usr/lib/postgresql/17/bin
- postgres --version | grep -F " 17.12"
- /usr/sbin/runuser -u agent -- env -i PATH=/usr/local/bin:/usr/bin:/bin sh -ec 'test "$(id -u)" = 10002; stage=$(mktemp -d); trap "rm -rf \"$stage\"" EXIT; initdb --auth=trust --no-sync --locale=C -D "$stage/db" >/dev/null; test "$(cat "$stage/db/PG_VERSION")" = 17'
- /usr/sbin/runuser -u agent -- env -i PATH=/usr/local/bin:/usr/bin:/bin sh -ec 'test "$(command -v node)" = /usr/local/bin/node; test "$(node --version)" = v24.11.0; test "$(pnpm --version)" = 10.34.5; test "$(rustc --version | cut -d " " -f2)" = 1.96.1; test "$(cargo --version | cut -d " " -f2)" = 1.96.1; cc --version; pkg-config --modversion openssl'
- /usr/sbin/runuser -u agent -- env -i PATH=/usr/local/bin:/usr/bin:/bin PLAYWRIGHT_BROWSERS_PATH=/opt/aq-browser/browsers sh -ec 'test "$(/opt/aq-browser/node_modules/.bin/playwright --version)" = "Version 1.64.1"; stage=$(mktemp -d); trap "rm -rf \"$stage\"" EXIT; /opt/aq-browser/node_modules/.bin/playwright screenshot --browser chromium --viewport-size=800,600 "data:text/html,<title>Dashboard environment smoke</title><h1>Chromium ready</h1>" "$stage/smoke.png"; test -s "$stage/smoke.png"'
- /usr/sbin/runuser -u agent -- env -i PATH=/usr/local/bin:/usr/bin:/bin sh -ec 'agent_home=$(getent passwd agent | cut -d: -f6); test "$(readlink "$agent_home/.cache/ms-playwright")" = /opt/aq-browser/browsers; HOME="$agent_home" node -e "const {chromium} = require(\"/opt/aq-browser/node_modules/playwright-core\"); (async () => { const browser = await chromium.launch({headless: true}); try { const page = await browser.newPage(); await page.setContent(\"<title>Dashboard environment smoke</title>\"); if (await page.title() !== \"Dashboard environment smoke\") throw new Error(\"unexpected title\"); } finally { await browser.close(); } })().catch(error => { console.error(error); process.exitCode = 1; });"'

The AQ base already supplies rustc/cargo 1.96.1, matching aq-server's
rust-toolchain.toml at 92694834c23f290577aed3ceccf358797144c8ae. No rustup is
installed. The check fails if a future base drops or changes that toolchain.

Runtime: PostgreSQL commands resolve on the worker's fixed PATH. Create each
disposable database as the agent under a fresh temporary directory; no cluster or
service starts during image installation. Chromium resolves automatically from
the agent's cache symlink with repository Playwright. For the standalone CLI set
`PLAYWRIGHT_BROWSERS_PATH=/opt/aq-browser/browsers` when invoking
`/opt/aq-browser/node_modules/.bin/playwright screenshot ...`.
