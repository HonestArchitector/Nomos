# Platform-independent Nomos SDK CLI container for CI/CD pipelines.
FROM node:22-alpine AS builder
WORKDIR /build
COPY package.json package-lock.json* ./
RUN npm ci
COPY tsconfig.json tsconfig.build.json packs.json ./
COPY contracts ./contracts
COPY src ./src
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev
COPY --from=builder /build/dist ./dist
COPY --from=builder /build/contracts ./contracts
COPY --from=builder /build/packs.json ./packs.json

ENTRYPOINT ["node", "/app/dist/cli/index.js"]
CMD ["--help"]
