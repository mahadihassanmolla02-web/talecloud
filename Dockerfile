# TDLib is NOT compiled here. The pinned prebuilt binary comes from npm
# (prebuilt-tdlib), and server/telegram/tdlib-runtime.js loads it by default.
# Debian/glibc is intentional: it matches @prebuilt-tdlib/linux-x64-glibc.
FROM node:22-bookworm-slim
ENV NODE_ENV=production \
    TALECLOUD_DATA_DIR=/data
RUN apt-get update && apt-get install -y --no-install-recommends libssl3 zlib1g ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --include=dev
COPY . .
RUN npm run build
RUN mkdir -p /data && chown -R node:node /data /app
USER node
EXPOSE 3001
CMD ["node", "server/index.js"]
