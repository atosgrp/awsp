import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();

// Use the port Google Cloud provides, or default to 8080
const port = process.env.PORT || 8080;

// Serve the static files from the Vite build
app.use(express.static(path.join(__dirname, 'dist')));

// IMPORTANT: This handles React/Vite routing (404s go back to index.html)
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'dist', 'index.html'));
});

// Listen on 0.0.0.0 so Cloud Run can find the app
app.listen(port, '0.0.0.0', () => {
  console.log(`Atos Go Next engine running on port ${port}`);
});
