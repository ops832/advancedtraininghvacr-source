const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const { resolveEntitlement } = require('../middleware/subscription');
const stripeSvc = require('../services/stripe');

router.get('/status', requireAuth, async (req, res) => {
  try {
    const ent = await resolveEntitlement(req.user);
    res.json({
      userId: req.user.id,
      role: req.user.role,
      entitled: ent.ok,
      tier: ent.tier,
      status: ent.status || null,
      via: ent.via,
      sponsorId: ent.sponsorId || null,
      currentPeriodEnd: ent.currentPeriodEnd,
      trialEnd: ent.trialEnd,
      stripeConfigured: !!process.env.STRIPE_SECRET_KEY
    });
  } catch (e) {
    console.error('billing/status', e);
    res.status(500).json({ error: 'Failed to load billing status' });
  }
});

router.post('/checkout', requireAuth, async (req, res) => {
  try {
    if (req.user.role === 'apprentice') {
      return res.status(400).json({ error: 'Apprentices inherit their mentor plan. Ask your journeyman to subscribe.' });
    }
    const interval = req.body && req.body.interval === 'year' ? 'year' : 'month';
    const origin = `${req.protocol}://${req.get('host')}`;
    const session = await stripeSvc.createCheckoutSession({
      user: req.user,
      interval,
      successUrl: `${origin}/billing.html?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
      cancelUrl: `${origin}/billing.html?checkout=cancelled`
    });
    res.json({ id: session.id, url: session.url });
  } catch (e) {
    console.error('billing/checkout', e);
    res.status(e.status || 500).json({ error: e.message || 'Failed to create checkout' });
  }
});

router.post('/portal', requireAuth, async (req, res) => {
  try {
    const origin = `${req.protocol}://${req.get('host')}`;
    const session = await stripeSvc.createPortalSession({
      user: req.user,
      returnUrl: `${origin}/billing.html`
    });
    res.json({ url: session.url });
  } catch (e) {
    console.error('billing/portal', e);
    res.status(e.status || 500).json({ error: e.message || 'Failed to open portal' });
  }
});

module.exports = router;

module.exports.webhookHandler = async (req, res) => {
  try {
    const sig = req.headers['stripe-signature'];
    const event = stripeSvc.verifyWebhook(req.body, sig);
    const handled = new Set([
      'customer.subscription.created',
      'customer.subscription.updated',
      'customer.subscription.deleted',
      'customer.subscription.trial_will_end',
      'invoice.payment_succeeded',
      'invoice.payment_failed'
    ]);
    if (handled.has(event.type)) {
      await stripeSvc.syncSubscriptionFromEvent(event);
    }
    res.json({ received: true, type: event.type });
  } catch (err) {
    console.error('Stripe webhook error:', err.message);
    res.status(400).send(`Webhook Error: ${err.message}`);
  }
};
