let reporter = null;
try {
  const { ErrorReporting } = require('@google-cloud/error-reporting');
  reporter = new ErrorReporting({
    reportMode: process.env.NODE_ENV === 'production' ? 'production' : 'always',
    serviceContext: { service: 'advanced-training-hvacr', version: process.env.K_REVISION || 'local' }
  });
  console.log('GCP Error Reporting enabled');
} catch (e) { console.warn('GCP Error Reporting not installed:', e.message); }
function log(level, msg, meta = {}) {
  console.log(JSON.stringify({ severity: level, message: msg, ...meta, timestamp: new Date().toISOString() }));
}
function report(err, req) {
  try { if (reporter && req) reporter.report(err, req); else if (reporter) reporter.report(err); } catch (e) {}
  log('ERROR', err.message || 'unknown error', {
    stack: err.stack, statusCode: err.status || 500,
    path: req && req.path, method: req && req.method,
    userId: req && req.user && req.user.id
  });
}
function errorBoundary(err, req, res, next) {
  report(err, req);
  if (res.headersSent) return next(err);
  res.status(err.status || 500).json({
    error: process.env.NODE_ENV === 'production' ? 'Something went wrong' : (err.message || 'error')
  });
}
function notFound(req, res) { res.status(404).json({ error: 'Not found', path: req.path }); }
module.exports = { log, report, errorBoundary, notFound };
