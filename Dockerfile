# --- Stage 1: Build Stage ---
# We use a full node image to install dev dependencies and compile the code
FROM node:20-slim AS build

WORKDIR /app

# Copy dependency manifests
COPY package*.json ./

# Install ALL dependencies (including esbuild and vite)
RUN npm install

# Copy the rest of the source code
COPY . .

# Run your build script: "vite build && esbuild server.ts ..."
# This creates the /dist folder containing both the frontend and server.js
RUN npm run build

# --- Stage 2: Production Stage ---
# We use a fresh, tiny image for the final deployment
FROM node:20-slim

WORKDIR /app

# 1. Set environment to production
ENV NODE_ENV=production

# 2. Copy only the production package files
COPY package*.json ./

# 3. Install ONLY production dependencies 
# This skips devTools and keeps the image lightweight
RUN npm install --omit=dev

# 4. Copy the compiled /dist folder from the build stage
# This includes your bundled server.js and the frontend assets
COPY --from=build /app/dist ./dist

# 5. Copy the config file specifically (required by your server.ts)
# Ensure this filename matches exactly what is in your folder
COPY --from=build /app/firebase-applet-config.json ./

# 6. Cloud Run listens on port 8080 by default
EXPOSE 8080

# 7. Start the server using the script defined in package.json
# Which should be "node dist/server.js"
CMD ["npm", "start"]
