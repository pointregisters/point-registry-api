# Production Dockerfile matching Node.js 16.15.1 + Yarn
FROM node:16.15.1-bullseye AS builder

WORKDIR /app

COPY package.json package-lock.json* yarn.lock* ./
RUN yarn install --frozen-lockfile || yarn install

COPY . .
RUN yarn build

# Production runtime stage
FROM node:16.15.1-bullseye-slim AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV TZ=America/Sao_Paulo

RUN npm install -g pm2@5.3.0

COPY --from=builder /app/package.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist

RUN mkdir -p /app/assets/photos_taken /app/logs

EXPOSE 3000

CMD ["pm2-runtime", "start", "yarn", "--name", "app.pointregisters.com.br", "--", "run", "start:prod"]
