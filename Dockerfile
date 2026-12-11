# ArchLab — 系统架构设计师备考工作台
# Copyright (c) 2026 lutao. All rights reserved.
# 多阶段构建：构建阶段装全部依赖并编译，运行阶段只带生产依赖与产物。

FROM node:24-bookworm-slim AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY tsconfig.json tsconfig.server.json tsconfig.web.json vite.config.ts ./
COPY src ./src
COPY web ./web
COPY content ./content
RUN pnpm build && pnpm prune --prod

FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production \
    ARCHLAB_MODE=public \
    ARCHLAB_HOST=0.0.0.0 \
    ARCHLAB_PORT=8080 \
    ARCHLAB_DB_PATH=/data/archlab.db
WORKDIR /app
# better-sqlite3 是原生模块，运行阶段沿用构建阶段已编译的 node_modules。
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/dist-web ./dist-web
COPY --from=build /app/content ./content
COPY package.json ./
RUN mkdir -p /data && chown -R node:node /data /app
USER node
VOLUME ["/data"]
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD node -e "fetch('http://127.0.0.1:8080/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/server/index.js"]
