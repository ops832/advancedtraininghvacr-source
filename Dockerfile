# Advanced Training HVACR — Cloud Run Container
FROM node:20-slim

WORKDIR /app

# Install deps first (cache layer)
COPY package*.json ./
RUN npm install --only=production

# Copy app
COPY . .

# Cloud Run uses PORT env var
ENV PORT=8080
ENV NODE_ENV=production

EXPOSE 8080

CMD ["node", "server.js"]
