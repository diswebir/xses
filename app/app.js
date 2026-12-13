'use strict';
/**
 * Application startup file.
 *
 * On cPanel (LiteSpeed Passenger) set "Application startup file" to app.js.
 * Passenger sets process.env.PORT; we listen on it and never exit.
 */

const server = require('./src/http/server');
const logger = require('./src/core/logger');

server
  .start()
  .then(() => {
    const graceful = (signal) => {
      logger.info('shutting down', { signal });
      server
        .stop()
        .then(() => process.exit(0))
        .catch(() => process.exit(0));
    };
    process.on('SIGTERM', () => graceful('SIGTERM'));
    process.on('SIGINT', () => graceful('SIGINT'));
  })
  .catch((err) => {
    logger.error('boot failed', { err: String((err && err.stack) || err).slice(0, 500) });
    // keep the process alive long enough for Passenger to log the reason
    setTimeout(() => process.exit(1), 120);
  });
