# ADM Lexos: imagem para Google Cloud Run (ou qualquer host de containers).
FROM node:22-bookworm-slim AS build
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.4.1 --activate
COPY package.json pnpm-lock.yaml ./
COPY patches ./patches
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build

FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
# O Cloud Run injeta PORT (8080); este valor só vale fora dele.
ENV PORT=8080
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
# Arquivos que antes ficavam no storage do Manus (extensão Chrome e logo).
COPY --from=build /app/storage-objects ./storage-objects
USER node
EXPOSE 8080
CMD ["node", "dist/index.js"]
