/**
 * Passport.js — Google OAuth 2.0 Strategy
 * Handles sign-in and auto-creates user profiles in Firestore
 */
const passport = require('passport');
const GoogleStrategy = require('passport-google-oauth20').Strategy;
const store = require('../services/firestore');
const { getUser, createOrUpdateUser } = store;
const email = require('../services/email');

passport.use(new GoogleStrategy({
    clientID: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    callbackURL: process.env.GOOGLE_CALLBACK_URL,
    passReqToCallback: true,
    scope: [
      'openid',
      'profile',
      'email',
      'https://www.googleapis.com/auth/contacts.readonly',
      'https://www.googleapis.com/auth/calendar.readonly'
    ]
  },
  async (req, accessToken, refreshToken, profile, done) => {
    try {
      // Build user object from Google profile
      const userData = {
        googleId: profile.id,
        email: profile.emails?.[0]?.value || '',
        displayName: profile.displayName || '',
        firstName: profile.name?.givenName || '',
        lastName: profile.name?.familyName || '',
        photo: profile.photos?.[0]?.value || '',
        googleAccessToken: accessToken,
        googleRefreshToken: refreshToken || null,
        lastLogin: new Date().toISOString()
      };

      // Create or update user in Firestore
      const user = await createOrUpdateUser(userData);
      const isNew = user && !user.role;
      if (isNew && user.email) { email.welcomeEmail({ to: user.email, name: user.firstName || user.displayName, dashboardUrl: (process.env.PUBLIC_BASE_URL || 'https://advancedtraininghvacr.com') + '/dashboard.html' }).catch(function(e){console.error('welcome email', e);}); }
      try {
        const token = req && req.session && req.session.inviteToken;
        if (token) {
          const invite = await store.getInvite(token);
          if (invite && !invite.used && (!invite.expiresAt || new Date(invite.expiresAt) > new Date())) {
            await store.db.collection('users').doc(user.id).update({ mentorId: invite.mentorId, role: user.role || 'apprentice' });
            await store.consumeInvite(token, user.id);
            user.mentorId = invite.mentorId;
            if (!user.role) user.role = 'apprentice';
            delete req.session.inviteToken;
          }
        }
      } catch (inviteErr) { console.error('Invite consume failed:', inviteErr.message); }
      return done(null, user);
    } catch (err) {
      return done(err, null);
    }
  }
));

// Serialize: store user ID in session
passport.serializeUser((user, done) => {
  done(null, user.id);
});

// Deserialize: fetch full user from Firestore on each request
passport.deserializeUser(async (id, done) => {
  try {
    const user = await getUser(id);
    done(null, user);
  } catch (err) {
    done(err, null);
  }
});
