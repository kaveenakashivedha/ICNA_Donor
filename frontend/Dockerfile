FROM node:24.19.0-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

# Only the built server and what it needs, not the source or the build tools
FROM node:24.19.0-alpine
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0
RUN apk add --no-cache netcat-openbsd curl
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY entrypoint.sh /entrypoint.sh
USER node
EXPOSE 3000
ENTRYPOINT ["sh", "/entrypoint.sh"]
