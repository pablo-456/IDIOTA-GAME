FROM node:20-alpine

WORKDIR /app

# Instalar primero dependencias para aprovechar el layer cache de Docker
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# Copiar únicamente el código fuente de producción
COPY src ./src

# Ejecutar como usuario no-root incluido en la imagen oficial de Node
USER node

EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "src/server.js"]
