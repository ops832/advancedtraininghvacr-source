const rateLimit = require('express-rate-limit');
function make({ windowMs, max, name }) {
  return rateLimit({
    windowMs, max,
    standardHeaders: true, legacyHeaders: false,
    keyGenerator: (req) => (req.user && req.user.id) || req.ip,
    message: { error: `Rate limit exceeded (${name})`, retryAfterMs: windowMs }
  });
}
module.exports = {
  auth: make({ windowMs: 15 * 60 * 1000, max: 30, name: 'auth' }),
  billing: make({ windowMs: 10 * 60 * 1000, max: 20, name: 'billing' }),
  apiRead: make({ windowMs: 60 * 1000, max: 120, name: 'api-read' }),
  apiWrite: make({ windowMs: 60 * 1000, max: 40, name: 'api-write' }),
  invites: make({ windowMs: 60 * 60 * 1000, max: 30, name: 'invites' })
};
