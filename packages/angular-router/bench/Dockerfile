# The setup the router and remembered workloads' timing budgets are recorded in (bench/README.md
# "Budgets"): Playwright's image for the version the package pins, which carries its Chromium and
# the system libraries it needs, with the repository's Node and pnpm. Build it from the repo root:
#   docker build -t loozo-router-bench -f packages/angular-router/bench/Dockerfile packages/angular-router/bench
FROM mcr.microsoft.com/playwright:v1.63.0-noble

# The root package.json's engines and devEngines; the image's own Node is older.
ARG NODE_VERSION=24.21.0
ARG PNPM_VERSION=12.9.1

RUN curl -fsSL "https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-linux-x64.tar.gz" \
    | tar -xz -C /usr/local --strip-components=1 \
  && npm install -g "pnpm@${PNPM_VERSION}" \
  && node --version && pnpm --version

WORKDIR /repo
