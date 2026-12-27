FROM node:22-alpine AS base
WORKDIR /app
ENV ELECTRON_SKIP_BINARY_DOWNLOAD=1 NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
COPY backend/package.json backend/
COPY apps/web/package.json apps/web/
COPY apps/desktop/package.json apps/desktop/
COPY packages/types/package.json packages/types/
COPY packages/api-client/package.json packages/api-client/
COPY packages/ui-tokens/package.json packages/ui-tokens/

FROM base AS api
RUN npm ci -w backend -w packages/types
COPY packages packages
COPY backend backend
RUN npm run build -w backend
WORKDIR /app/backend
RUN mkdir -p /data/uploads && chown node /data/uploads
USER node
CMD ["node", "dist/server.js"]

FROM base AS webbuild
ARG NEXT_PUBLIC_API_URL
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
RUN npm ci -w apps/web -w packages/api-client -w packages/types -w packages/ui-tokens --include-workspace-root
COPY packages packages
COPY apps/web apps/web
RUN npm run build -w apps/web

FROM nginx:alpine AS web
COPY --from=webbuild /app/apps/web/out /usr/share/nginx/html
