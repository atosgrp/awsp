# --- Stage 1: The Build Room ---
FROM node:20-slim AS build

WORKDIR /app

# 1. Install dependencies with the mandatory legacy flag
COPY package*.json ./
RUN npm install --legacy-peer-deps

# 2. Copy the rest of the source (respects .dockerignore)
COPY . .

# 3. Compile everything
RUN npm run build

# --- Stage 2: The Production Runner ---
FROM node:20-slim

WORKDIR /app

# 4. Set production mode early
ENV NODE_ENV=production

# 5. Install only production dependencies (with legacy flag)
COPY package*.json ./
RUN npm install --omit=dev --legacy-peer-deps

# 6. Copy the compiled 'dist' folder
COPY --from=build /app/dist ./dist

# 7. Expose the Cloud Run port
EXPOSE 8080

# 8. Launch the engine
# Triggers: node dist/server.js
CMD ["npm", "start"]
