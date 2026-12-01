FROM node:20-alpine AS base
WORKDIR /app
# Prisma's query/schema engine binaries are dynamically linked against
# OpenSSL; node:20-alpine has none installed by default, which makes every
# `prisma` command fail with an opaque "Could not parse schema engine
# response" error (it can't even start). Needed in every stage that runs a
# prisma command (build-time `generate`, runtime `migrate deploy`).
RUN apk add --no-cache openssl

FROM base AS deps
COPY package.json package-lock.json* ./
RUN npm install

FROM deps AS build
COPY . .
RUN npx prisma generate
RUN npm run build

FROM base AS runtime
ENV NODE_ENV=production
COPY package.json package-lock.json* ./
RUN npm install --omit=dev
COPY --from=build /app/dist ./dist
COPY --from=build /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=build /app/prisma ./prisma
RUN mkdir -p /data/uploads
EXPOSE 4000
CMD ["node", "dist/index.js"]
