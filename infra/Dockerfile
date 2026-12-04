FROM node:24-bookworm-slim
RUN npm install -g pnpm@11.25.0
WORKDIR /work
COPY . .
RUN pnpm install --frozen-lockfile
