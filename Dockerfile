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

# Copy the built files from the build stage
COPY --from=build /app/dist ./dist

# Copy the server file and package.json
COPY --from=build /app/server.cjs ./
COPY --from=build /app/package*.json ./

# Install only production dependencies
RUN npm install --omit=dev

# Cloud Run defaults to port 8080
EXPOSE 8080

# Start the application
CMD ["npm", "start"]
