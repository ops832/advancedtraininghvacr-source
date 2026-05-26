/**
 * Events Router — stub
 *
 * Placeholder while the events surface is finalized. Returns 503 on any
 * call so the SPA's noisy 404 swallow doesn't fire JSON.parse errors.
 *
 * If a previously-deployed version of this file existed with logic,
 * restore from gs://run-sources-advanced-training-hvacr-us-central1/.
 */
const router = require('express').Router();

router.all('*', (req, res) => {
  res.status(503).json({
    error: 'events_route_pending',
    message: 'Events router is not implemented in this build.'
  });
});

module.exports = router;
