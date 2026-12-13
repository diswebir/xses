'use strict';
// Entry point for cPanel "Setup Node.js App" (Passenger) and for `node app.js`.
const { loadEnv } = require('./src/config');
loadEnv();
const { app } = require('./src/server');
const port = Number(process.env.PORT) || 3000;

app.listen(port, '0.0.0.0', () => {
  console.log(`[xses] listening on ${port}`);
});
