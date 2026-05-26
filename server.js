/**
 * Advanced Training HVACR — Main Server
 * Torus LLC · Cloud Run deployment
 */
require('dotenv').config();
const express = require('express');
const session = require('express-session');
const passport = require('passport');
const helmet = require('helmet');
const cors = require('cors');
const path = require('path');
const { Firestore } = require('@google-cloud/firestore');

// Route imports
const authRoutes = require('./routes/auth');
const apiRoutes = require('./routes/api');
const geminiRoutes = require('./routes/gemini');
const qboRoutes = require('./routes/qbo');
const crmRoutes = require('./routes/crm');
const billingRoutes = require('./routes/billing');
const inviteRoutes = require('./routes/invites');
const eventsRoutes = require('./routes/events');
const senseiGcRoutes = require('./routes/sensei-gc');
const rateLimits = require('./middleware/rate-limit');
const { errorBoundary, notFound, log } = require('./middleware/errors');

// Passport config
require('./config/passport');

const app = express();
const PORT = process.env.PORT || 8080;

// --------------- Middleware ---------------

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'", "https://accounts.google.com", "https://apis.google.com", "https://www.googletagmanager.com", "https://www.google-analytics.com"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      fontSrc: ["'self'", "https://fonts.gstatic.com"],
      imgSrc: ["'self'", "data:", "https:", "blob:"],
      connectSrc: ["'self'", "https://generativelanguage.googleapis.com", "https://accounts.google.com", "https://www.google-analytics.com", "https://analytics.google.com", "https://www.googletagmanager.com"],
      frameSrc: ["https://accounts.google.com", "https://www.google-analytics.com", "https://analytics.google.com", "https://www.googletagmanager.com"],
        scriptSrcAttr: ["'unsafe-inline'"]
    }
  }
}));

app.use(cors({
  origin: process.env.NODE_ENV === 'production'
    ? ['https://advancedtraininghvacr.com']
    : ['http://localhost:8080'],
  credentials: true
}));

app.post('/api/billing/webhook', express.raw({ type: 'application/json' }), billingRoutes.webhookHandler);

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Session config (memory store for now; upgrade to Firestore store later)
app.use(session({
  secret: process.env.SESSION_SECRET || 'dev-secret-change-me',
  resave: false,
  saveUninitialized: false,
  cookie: {
    secure: process.env.NODE_ENV === 'production',
    httpOnly: true,
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
    sameSite: 'lax'
  }
}));

app.use(passport.initialize());
app.use(passport.session());

// Make user available to all templates / API responses
app.use((req, res, next) => {
  res.locals.user = req.user || null;
  next();
});

// --------------- Static files ---------------

app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

// --------------- Routes ---------------

app.use('/auth', rateLimits.auth, authRoutes);
app.use('/api', (req, res, next) => (req.method === 'GET' ? rateLimits.apiRead : rateLimits.apiWrite)(req, res, next), apiRoutes);
app.use('/api/billing', rateLimits.billing, billingRoutes);
app.use('/api/invites', rateLimits.invites, inviteRoutes);

app.get('/invite/:token', (req, res) => {
  res.redirect('/auth/google?invite=' + encodeURIComponent(req.params.token));
});
app.use('/api/gemini', geminiRoutes);
app.use('/api/qbo', qboRoutes);
app.use('/api/crm', crmRoutes);
app.use('/api/events', eventsRoutes);
app.use('/api/sensei/gc', senseiGcRoutes);

// Health check for Cloud Run
app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'advanced-training-hvacr', timestamp: new Date().toISOString() });
});

// Current user endpoint (used by frontend on page load)
app.get('/api/me', (req, res) => {
  if (!req.user) return res.json({ authenticated: false });
  res.json({
    authenticated: true,
    user: {
      id: req.user.id,
      email: req.user.email,
      name: req.user.displayName,
      firstName: req.user.firstName,
      lastName: req.user.lastName,
      photo: req.user.photo,
      role: req.user.role,        // 'apprentice' | 'journeyman' | 'admin'
      trade: req.user.trade,
      year: req.user.year,
      mentorId: req.user.mentorId,
      companyId: req.user.companyId,
      onboardingComplete: req.user.onboardingComplete !== false
    }
  });
});

// Any unmatched /api/* must return a JSON 404 (not the SPA HTML).
// Without this, missing routes get swallowed by the SPA wildcard and the
// frontend tries to JSON.parse "<!DOCTYPE html>" → "Unexpected token '<'".
app.all('/api/*', notFound);

// Serve the main app for all non-API routes (SPA-style)
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// --------------- Error handling ---------------

app.use(errorBoundary);

// --------------- Start ---------------

app.listen(PORT, () => {
  console.log(`\n🔧 Advanced Training HVACR`);
  console.log(`   Torus LLC · ${process.env.NODE_ENV || 'development'}`);
  console.log(`   Running on http://localhost:${PORT}\n`);
});
