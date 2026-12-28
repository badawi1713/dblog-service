FROM node:24.24-alpine AS build
WORKDIR /app
RUN npm install --global pnpm@12.18.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build && pnpm prune --prod
# Izin berkas ikut terbawa dari komputer yang membangun. Tanpa ini, berkas 600 tidak terbaca oleh pengguna node.
RUN chmod -R a+rX package.json drizzle dist assets

FROM node:24.24-alpine
ENV NODE_ENV=production MEDIA_DIR=/data/media
WORKDIR /app
RUN mkdir -p /data/media && chown -R node:node /data
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/drizzle ./drizzle
COPY --from=build /app/dist ./dist
COPY --from=build /app/assets ./assets
USER node
EXPOSE 4000
CMD ["node", "dist/main.js"]
