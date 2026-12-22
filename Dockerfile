# Imagem da API do Oficina Japan. A mesma imagem roda a API (node dist/main.js) e o migrador
# (node dist/banco/migrar.js). Alvo: backend. Imagem base e pnpm iguais aos do chassi.

FROM node:22.23.4-bookworm-slim@sha256:5ec23b7c622b00547753bc6ffd78085dd868a68aeb41c8e0a1418f033e13d96d AS servidor-construcao
RUN npm install -g pnpm@9.0.0
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/backend/package.json apps/backend/
RUN pnpm install --frozen-lockfile --filter @oficina/backend...
COPY apps/backend ./apps/backend
RUN pnpm --filter @oficina/backend build \
 && pnpm --filter @oficina/backend deploy --prod /saida/backend

FROM node:22.23.4-bookworm-slim@sha256:5ec23b7c622b00547753bc6ffd78085dd868a68aeb41c8e0a1418f033e13d96d AS backend
ENV NODE_ENV=production
WORKDIR /app
COPY --from=servidor-construcao --chown=node:node /saida/backend/node_modules ./node_modules
COPY --from=servidor-construcao --chown=node:node /saida/backend/package.json ./package.json
COPY --from=servidor-construcao --chown=node:node /repo/apps/backend/dist ./dist
# O migrador procura as migrações em ../../migracoes a partir de dist/banco.
COPY --from=servidor-construcao --chown=node:node /repo/apps/backend/migracoes ./migracoes
# O runtime não usa npm/npx; removidos (CVE do tar empacotado no npm).
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
USER node
EXPOSE 3100
HEALTHCHECK --interval=10s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "require('http').get('http://127.0.0.1:' + process.env.OFICINA_PORTA + '/health/live', (r) => { r.resume(); r.on('end', () => process.exit(r.statusCode === 200 ? 0 : 1)); }).on('error', () => process.exit(1));"
CMD ["node", "dist/main.js"]
