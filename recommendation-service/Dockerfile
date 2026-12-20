# slim (glibc), not alpine: onnxruntime-node ships glibc binaries
FROM node:22-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY scripts ./scripts
ENV NODE_ENV=production
# MiniLM downloads on first use; mount a volume here to keep it across restarts
VOLUME /app/node_modules/@xenova/transformers/.cache
EXPOSE 5002
HEALTHCHECK --interval=15s --timeout=3s CMD node -e "fetch('http://localhost:'+(process.env.PORT||5002)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "src/server.js"]
