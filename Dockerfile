# Build Stage
FROM node:20-slim AS build

WORKDIR /app

# Copy package files
COPY package*.json ./

# Install all dependencies (including devDependencies for the build)
RUN npm install

# Copy the rest of the application
COPY . .

# Build the frontend
RUN npm run build

# Production Stage
FROM node:20-slim

WORKDIR /app

# 1. Copy the package files to install production dependencies
COPY package*.json ./

# 2. Install only production dependencies (this keeps the image small)
RUN npm install --omit=dev

# 3. COPY THE DIST FOLDER (This contains your bundled server.js and the website)
COPY --from=build /app/dist ./dist

# 4. IMPORTANT: If server.ts needs your config file, copy it here too
# If your build script didn't bundle it, the server will need it at runtime
COPY --from=build /app/firebase-applet-config.json ./dist/ 

# 5. The Start Command
# This will run "npm start" which calls "node dist/server.js"
CMD ["npm", "start"]