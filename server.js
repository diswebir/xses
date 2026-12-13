/**
 * XSES - Professional Psychological Testing Platform
 * Entry point for cPanel Node.js hosting (Application Manager / Setup Node.js App)
 *
 * cPanel deployment (no SSH required):
 *   1. Upload all files via cPanel File Manager / FTP
 *   2. In cPanel: Setup Node.js App -> select this folder -> Startup file: server.js
 *   3. Open https://your-domain.com/install  -> run the installation wizard
 *   4. Done. Log in as super admin and add centers, packages and tests.
 */

require('dotenv').config();

const createApp = require('./src/app');

const port = parseInt(process.env.PORT || '3000', 10);
const host = '0.0.0.0'; // cPanel requires binding to all interfaces

const app = createApp();

const server = app.listen(port, host, () => {
  console.log(`[xses] Platform running on http://${host}:${port}`);
  console.log(`[xses] Environment: ${process.env.NODE_ENV || 'development'}`);
  console.log(`[xses] Installation wizard: http://${host}:${port}/install`);
});

process.on('unhandledRejection', (err) => {
  console.error('[xses] Unhandled promise rejection:', err);
});

process.on('uncaughtException', (err) => {
  console.error('[xses] Uncaught exception:', err);
});

module.exports = server;
