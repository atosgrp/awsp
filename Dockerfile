# --- Stage 1: The Build Room ---
FROM node:20-slim AS build

# Set the working directory
WORKDIR /app

# Copy package files first to leverage Docker's cache
COPY package*.json ./

# Install all dependencies (including devDependencies like vite and esbuild)
RUN npm install

# Copy the rest of your source code
COPY . .

# Build the frontend (Vite) and the backend (esbuild)
# This creates the /dist folder containing server.js and the website files
RUN npm run build

# --- Stage 2: The Production Runner ---
FROM node:20-slim

WORKDIR /app

# 1. Force the app into production mode
# This tells Vite to stay quiet and Express to be fast
ENV NODE_ENV=production

# 2. Copy only the package files for the final install
COPY package*.json ./

# 3. Install ONLY production dependencies
# This keeps the image small by ignoring dev tools
RUN npm install --omit=dev

# 4. Copy the entire compiled /dist folder from the build stage
COPY --from=build /app/dist ./dist

# 5. Move the config file into the /dist folder
# Since server.js lives in /dist, it will look for its neighbor here
COPY --from=build /app/firebase-applet-config.json ./dist/

# 6. Expose the port Cloud Run expects
EXPOSE 8080

# 7. Start the engine
# This triggers: node dist/server.js
CMD ["npm", "start"]
