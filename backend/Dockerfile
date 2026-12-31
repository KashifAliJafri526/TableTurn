FROM node:22-alpine AS builder

WORKDIR /app

COPY package*.json ./
RUN npm ci

# Copy Prisma schema and configuration before generating the client
COPY prisma ./prisma
COPY prisma.config.ts ./
COPY tsconfig.json ./
COPY src ./src

# Generate Prisma Client and compile TypeScript
ENV DATABASE_URL="postgresql://postgres:postgres@localhost:5432/tableturn?schema=public"
ENV SHADOW_DATABASE_URL="postgresql://postgres:postgres@localhost:5432/tableturn_shadow?schema=public"

RUN npm run build

FROM node:22-alpine

WORKDIR /app

ENV NODE_ENV=production

COPY package*.json ./
RUN npm ci --omit=dev

# Preserve the generated Prisma Client in production
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/node_modules/@prisma/client ./node_modules/@prisma/client
COPY --from=builder /app/dist ./dist

EXPOSE 3000

CMD ["npm", "start"]
