# Etapa de build: instala dependências, gera o Prisma Client e compila.
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# O generate não acessa o banco; a URL fictícia só satisfaz o prisma.config.ts.
RUN DATABASE_URL=postgresql://build@localhost:5432/build npx prisma generate && npm run build

# Imagem final: apenas dependências de produção (o CLI do Prisma é usado no migrate deploy).
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY prisma ./prisma
COPY prisma.config.ts ./
USER node
EXPOSE 3000
# Aplica as migrações versionadas (sem reset) e inicia a API.
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/main.js"]
