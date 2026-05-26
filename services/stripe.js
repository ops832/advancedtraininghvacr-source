/**
 * Stripe wrapper: checkout sessions, portal sessions, webhook event handling.
 * Env: STRIPE_SECRET_KEY, STRIPE_JOURNEYMAN_PRICE_MONTHLY, STRIPE_JOURNEYMAN_PRICE_YEARLY, STRIPE_WEBHOOK_SECRET
 */
const Stripe = require('stripe');
const store = require('./firestore');
const email = require('./email');

const secretKey = process.env.STRIPE_SECRET_KEY;
const stripe = secretKey ? new Stripe(secretKey, { apiVersion: '2024-06-20' }) : null;

function assertConfigured() {
  if (!stripe) {
    const err = new Error('Stripe not configured: STRIPE_SECRET_KEY missing');
    err.status = 503;
    throw err;
  }
}

async function ensureCustomer(user) {
  assertConfigured();
  if (user.stripeCustomerId) {
    try { return await stripe.customers.retrieve(user.stripeCustomerId); }
    catch (e) { /* fall through to create */ }
  }
  const customer = await stripe.customers.create({
    email: user.email,
    name: user.displayName || user.email,
    metadata: { userId: user.id }
  });
  await store.db.collection('users').doc(user.id).update({ stripeCustomerId: customer.id });
  return customer;
}

async function createCheckoutSession({ user, interval, successUrl, cancelUrl }) {
  assertConfigured();
  const priceId = interval === 'year'
    ? process.env.STRIPE_JOURNEYMAN_PRICE_YEARLY
    : process.env.STRIPE_JOURNEYMAN_PRICE_MONTHLY;
  if (!priceId) {
    const err = new Error('Price ID not configured for interval=' + interval);
    err.status = 503;
    throw err;
  }
  const customer = await ensureCustomer(user);
  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    customer: customer.id,
    line_items: [{ price: priceId, quantity: 1 }],
    success_url: successUrl,
    cancel_url: cancelUrl,
    subscription_data: { trial_period_days: 14, metadata: { userId: user.id } },
    allow_promotion_codes: true,
    client_reference_id: user.id
  });
  return session;
}

async function createPortalSession({ user, returnUrl }) {
  assertConfigured();
  if (!user.stripeCustomerId) throw Object.assign(new Error('No Stripe customer yet'), { status: 400 });
  const session = await stripe.billingPortal.sessions.create({
    customer: user.stripeCustomerId,
    return_url: returnUrl
  });
  return session;
}

function verifyWebhook(rawBody, signature) {
  assertConfigured();
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) throw new Error('STRIPE_WEBHOOK_SECRET missing');
  return stripe.webhooks.constructEvent(rawBody, signature, secret);
}

async function syncSubscriptionFromEvent(event) {
  const obj = event.data.object;
  const customerId = obj.customer;
  if (!customerId) return;

  const userSnap = await store.db.collection('users').where('stripeCustomerId', '==', customerId).limit(1).get();
  if (userSnap.empty) { console.warn('No user for stripe customer', customerId); return; }
  const userDoc = userSnap.docs[0];
  const userId = userDoc.id;

  let sub = obj;
  if (event.type.startsWith('invoice.')) {
    if (obj.subscription) {
      sub = await stripe.subscriptions.retrieve(obj.subscription);
    }
  }

  const status = sub.status || null;
  const priceId = sub.items && sub.items.data && sub.items.data[0] && sub.items.data[0].price
    ? sub.items.data[0].price.id : null;
  const interval = sub.items && sub.items.data && sub.items.data[0] && sub.items.data[0].price
    ? sub.items.data[0].price.recurring && sub.items.data[0].price.recurring.interval : null;
  const currentPeriodEnd = sub.current_period_end ? new Date(sub.current_period_end * 1000).toISOString() : null;
  const trialEnd = sub.trial_end ? new Date(sub.trial_end * 1000).toISOString() : null;
  const cancelAtPeriodEnd = !!sub.cancel_at_period_end;

  await store.db.collection('users').doc(userId).update({
    subscriptionId: sub.id || null,
    subscriptionStatus: status,
    subscriptionPriceId: priceId,
    subscriptionInterval: interval,
    subscriptionTier: status && status !== 'canceled' ? 'journeyman' : 'free',
    subscriptionCurrentPeriodEnd: currentPeriodEnd,
    subscriptionTrialEnd: trialEnd,
    subscriptionCancelAtPeriodEnd: cancelAtPeriodEnd,
    subscriptionUpdatedAt: new Date().toISOString()
  });

  if (event.type === 'customer.subscription.trial_will_end') {
    try {
      const userEmail = userDoc.data().email;
      if (userEmail) { await email.notifyTrialEnding({ to: userEmail, trialEnd, billingUrl: (process.env.PUBLIC_BASE_URL || 'https://advancedtraininghvacr.com') + '/billing.html' }); }
    } catch (e) { console.error('trial email failed', e.message); }
  }
}

module.exports = {
  stripe,
  assertConfigured,
  ensureCustomer,
  createCheckoutSession,
  createPortalSession,
  verifyWebhook,
  syncSubscriptionFromEvent
};
