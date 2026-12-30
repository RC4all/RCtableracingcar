const { createHandler } = require('../lib/messages.cjs');
module.exports = createHandler(require('@vercel/blob'));
