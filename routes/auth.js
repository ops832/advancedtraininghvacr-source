/**
 * Auth Routes — Google OAuth 2.0 login/logout
 */
const router = require('express').Router();
const passport = require('passport');

// Initiate Google sign-in
// Frontend redirects here: <a href="/auth/google">Sign in with Google</a>
router.get('/google', (req, res, next) => {
  if (req.query && req.query.invite) { req.session.inviteToken = String(req.query.invite); }
  next();
}, (req, res, next) => {
  // Store the intended role from query param (e.g., /auth/google?role=apprentice)
  const role = req.query.role || 'apprentice';
  passport.authenticate('google', {
    scope: [
      'openid',
      'profile',
      'email',
      'https://www.googleapis.com/auth/contacts.readonly',
      'https://www.googleapis.com/auth/calendar.readonly'
    ],
    state: JSON.stringify({ role }),
    accessType: 'offline',       // get refresh token
    prompt: 'consent'            // force consent screen to get refresh token
  })(req, res, next);
});

// Google callback — after user approves
router.get('/google/callback',
  passport.authenticate('google', { failureRedirect: '/?error=auth_failed' }),
  async (req, res) => {
    try {
      // Parse the role from OAuth state
      const state = JSON.parse(req.query.state || '{}');
      const role = state.role || 'apprentice';

      // Admin role is locked to a server-side whitelist.
      // Even if someone picks the Admin tab, we silently downgrade unless their email matches.
      // Existing users whose DB record says 'admin' but aren't whitelisted get demoted on login.
      const ADMIN_EMAILS = new Set(['johnakent@gmail.com', 'ops@torusllc.org']);
      const emailLower = (req.user.email || '').toLowerCase();
      let finalRole = role;
      if (finalRole === 'admin' && !ADMIN_EMAILS.has(emailLower)) finalRole = 'apprentice';
      const needsDemote = req.user.role === 'admin' && !ADMIN_EMAILS.has(emailLower);
      if (needsDemote && finalRole === 'admin') finalRole = 'apprentice';
      if (!req.user.role || needsDemote || req.user.role !== finalRole) {
        const { updateUserRole } = require('../services/firestore');
        await updateUserRole(req.user.id, finalRole);
        req.user.role = finalRole;
      }

      // Redirect to the appropriate portal
      const portalMap = {
        admin: '/#admin',
        journeyman: '/#journeyman',
        apprentice: '/#student'
      };
      res.redirect(portalMap[req.user.role] || '/#student');
    } catch (err) {
      console.error('Auth callback error:', err);
      res.redirect('/?error=callback_failed');
    }
  }
);

// Logout
router.get('/logout', (req, res, next) => {
  req.logout((err) => {
    if (err) return next(err);
    req.session.destroy(() => {
      res.redirect('/');
    });
  });
});

// Check auth status (API endpoint)
router.get('/status', (req, res) => {
  res.json({
    authenticated: req.isAuthenticated(),
    user: req.user ? {
      id: req.user.id,
      name: req.user.displayName,
      email: req.user.email,
      photo: req.user.photo,
      role: req.user.role
    } : null
  });
});

module.exports = router;
