# Minimal Dockerfile for running render spike with Playwright
# Pin to exact version matching pnpm-lock.yaml
FROM mcr.microsoft.com/playwright:v1.65.2-noble

WORKDIR /app

# Install pnpm via npm (corepack has signature issues in some environments)
RUN npm install -g pnpm@10.33.4

# Copy package files
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/render/package.json ./packages/render/
COPY packages/schema/package.json ./packages/schema/
COPY packages/kernel/package.json ./packages/kernel/
COPY packages/core/package.json ./packages/core/
COPY packages/verify/package.json ./packages/verify/
COPY packages/export/package.json ./packages/export/
COPY packages/mcp/package.json ./packages/mcp/
COPY apps/cli/package.json ./apps/cli/

# Install dependencies
RUN pnpm install --frozen-lockfile

# Copy source files
COPY . .

# Run the render spike
CMD ["pnpm", "spike:render"]
