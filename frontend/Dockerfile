FROM node:24.19.0-alpine AS build

WORKDIR /app
RUN apk add --no-cache openssl
COPY package*.json ./
# The schema must be present for the postinstall `prisma generate`.
COPY prisma ./prisma
RUN npm ci || npm install
COPY . .
RUN npx prisma generate
RUN npm run build

FROM node:24.19.0-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
COPY --from=build /app ./
COPY entrypoint.sh /entrypoint.sh
RUN apk add --no-cache netcat-openbsd curl postgresql-client || true \
    && chmod +x /entrypoint.sh
EXPOSE 3000
ENTRYPOINT ["sh", "/entrypoint.sh"]
