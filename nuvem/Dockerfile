# O Menoli em um servidor. Um só pacote para os dois contêineres: o dele, e o da porta com senha.
FROM node:24-trixie-slim AS montar
WORKDIR /app
COPY package.json package-lock.json ./
# Sem os scripts de instalação: o Electron não roda aqui, e baixaria 100 MB à toa.
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY . .
RUN npm run build && npm prune --omit=dev --ignore-scripts --no-audit --no-fund

FROM node:24-trixie-slim
# O que ele usa no terminal: projetos, vídeos, documentos e busca em arquivos. libgomp1 é do programa que cria imagens.
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl ffmpeg git gh libgomp1 openssh-client procps python3 python3-venv ripgrep unzip zip \
  && rm -rf /var/lib/apt/lists/* \
  && install -d -o node -g node -m 700 /dados /porta /ponte && install -d -o node -g node /trabalho
WORKDIR /app
COPY --from=montar /app/package.json /app/LICENSE /app/THIRD_PARTY.md ./
COPY --from=montar /app/node_modules node_modules
COPY --from=montar /app/dist dist
COPY --from=montar /app/dist-servidor dist-servidor
COPY --from=montar /app/dist-app/cli.cjs dist-app/cli.cjs
COPY --from=montar /app/plugins plugins
ENV NODE_ENV=production MENOLI_DADOS=/dados MENOLI_PONTE=/ponte HOME=/trabalho
USER node
CMD ["node", "dist-servidor/index.js"]
