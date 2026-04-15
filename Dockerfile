# --- Stage 1: Build ---
FROM node:20-slim AS build
WORKDIR /app
COPY package*.json ./
# We use 'install' to ensure dev dependencies (vite/esbuild) are present
RUN npm install
COPY . .

# CRITICAL: Verify the build actually creates the files
RUN npm run build && ls -R dist

# --- Stage 2: Production ---
FROM node:20-slim
WORKDIR /app
ENV NODE_ENV=production

# Only install production dependencies
COPY package*.json ./
RUN npm install --omit=dev

# Copy the dist folder
COPY --from=build /app/dist ./dist

# Use a wildcard (*) so the build doesn't crash if the config is missing
COPY --from=build /app/firebase-applet-config.json* ./dist/

EXPOSE 8080
CMD ["npm", "start"]
