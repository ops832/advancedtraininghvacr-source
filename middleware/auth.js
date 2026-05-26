/**
 * Auth Middleware — protect routes by login status and role
 */

// Require any authenticated user
function requireAuth(req, res, next) {
  if (req.isAuthenticated()) return next();
  res.status(401).json({ error: 'Authentication required', redirect: '/auth/google' });
}

// Require a specific role (or array of roles)
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.isAuthenticated()) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: `Access denied. Required role: ${roles.join(' or ')}` });
    }
    next();
  };
}

// Admin — whitelisted emails only (defense-in-depth even if a user record has role:'admin' in DB)
const ADMIN_EMAILS = new Set(['johnakent@gmail.com', 'ops@torusllc.org']);
function requireAdmin(req, res, next) {
  if (!req.isAuthenticated()) return res.status(401).json({ error: 'Authentication required' });
  const email = (req.user.email || '').toLowerCase();
  if (req.user.role !== 'admin' || !ADMIN_EMAILS.has(email)) {
    return res.status(403).json({ error: 'Admin access is restricted to authorized accounts' });
  }
  next();
}

// Journeyman or admin
const requireJourneyman = requireRole('journeyman', 'admin');

// Any role (apprentice, journeyman, admin)
const requireStudent = requireRole('apprentice', 'journeyman', 'admin');

module.exports = {
  requireAuth,
  requireRole,
  requireAdmin,
  requireJourneyman,
  requireStudent
};
