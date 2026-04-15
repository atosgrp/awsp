const express = require('express');
const path = require('path');
const app = express();

// Cloud Run provides the PORT variable; we must use it
const port = process.env.PORT || 8080;

// Tell the server where your built website files live
app.use(express.static(path.join(__dirname, 'dist')));

// Ensure that refreshes on sub-pages don't 404
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'dist', 'index.html'));
});

// CRITICAL: You must listen on 0.0.0.0
app.listen(port, '0.0.0.0', () => {
  console.log(`Server is live on port ${port}`);
});