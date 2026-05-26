const store = require('../services/firestore');

const ACTIVE = new Set(['active', 'trialing', 'past_due']);

async function resolveEntitlement(user) {
  if (!user) return { ok: false, reason: 'unauthenticated' };
  if (user.role === 'admin') return { ok: true, via: 'admin', tier: 'admin' };

  let sponsor = user;
  if (user.role === 'apprentice') {
    if (!user.mentorId) return { ok: false, reason: 'no_mentor', tier: 'free' };
    try {
      sponsor = await store.getUser(user.mentorId);
      if (!sponsor) return { ok: false, reason: 'mentor_missing', tier: 'free' };
    } catch (e) { return { ok: false, reason: 'mentor_lookup_failed', tier: 'free' }; }
  }

  const status = sponsor.subscriptionStatus;
  const ok = status && ACTIVE.has(status);
  return {
    ok: !!ok,
    tier: ok ? 'journeyman' : 'free',
    status,
    via: user.role === 'apprentice' ? 'sponsor' : 'self',
    sponsorId: user.role === 'apprentice' ? sponsor.id : user.id,
    currentPeriodEnd: sponsor.subscriptionCurrentPeriodEnd || null,
    trialEnd: sponsor.subscriptionTrialEnd || null
  };
}

function requireActiveSubscription(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Authentication required', redirect: '/auth/google' });
  resolveEntitlement(req.user).then(ent => {
    req.entitlement = ent;
    if (ent.ok) return next();
    return res.status(402).json({
      error: 'Subscription required',
      tier: ent.tier,
      reason: ent.reason,
      redirect: '/billing.html'
    });
  }).catch(next);
}

module.exports = { resolveEntitlement, requireActiveSubscription };
