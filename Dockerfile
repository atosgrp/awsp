# --- Stage 1: The Build Room ---
FROM node:20-slim AS build

WORKDIR /app

# 1. Install dependencies first (better for caching)
COPY package*.json ./
RUN npm install

# 2. Copy the rest of the source
COPY . .

# 3. Compile everything
# This creates the /dist folder with server.js and the frontend files
RUN npm run build

# --- Stage 2: The Production Runner ---
FROM node:20-slim

WORKDIR /app

# 4. Set production mode early
ENV NODE_ENV=production

# 5. Install only what we need to run the app
COPY package*.json ./
RUN npm install --omit=dev

# 6. Copy the entire 'dist' folder from the builder
COPY --from=build /app/dist ./dist

# 7. THE CRITICAL FIX: Copy the config into the /dist folder
# Because server.js lives in /dist, it looks for this file in its own folder.
# This prevents the 'File not found' crash that stops the port from opening.
COPY --from=build /app/firebase-applet-config.json ./dist/

# 8. Expose the standard Cloud Run port
EXPOSE 8080

# 9. Launch the engine
# This triggers: node dist/server.js
CMD ["npm", "start"]