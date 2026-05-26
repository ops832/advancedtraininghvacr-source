const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const store = require('../services/firestore');
const email = require('../services/email');
function isJMA(user) { return user && (user.role === 'journeyman' || user.role === 'admin'); }

router.post('/', requireAuth, async (req, res) => {
  try {
    if (!isJMA(req.user)) return res.status(403).json({ error: 'Only journeymen can invite apprentices' });
    const invite = await store.createInvite(req.user.id, { note: (req.body && req.body.note) || '' });
    const origin = `${req.protocol}://${req.get('host')}`;
    res.json({ token: invite.token, url: `${origin}/invite/${invite.token}`, expiresAt: invite.expiresAt });
  } catch (e) { console.error('invites/create', e); res.status(500).json({ error: 'Failed to create invite' }); }
});
router.get('/mine', requireAuth, async (req, res) => {
  try {
    if (!isJMA(req.user)) return res.status(403).json({ error: 'Journeyman only' });
    const list = await store.listMyInvites(req.user.id);
    const origin = `${req.protocol}://${req.get('host')}`;
    res.json(list.map(i => ({ ...i, url: `${origin}/invite/${i.token}` })));
  } catch (e) { console.error('invites/mine', e); res.status(500).json({ error: 'Failed to list invites' }); }
});
router.post('/request-mentor', requireAuth, async (req, res) => {
  try {
    if (req.user.role !== 'apprentice') return res.status(400).json({ error: 'Only apprentices can request a mentor' });
    const mentorEmail = req.body && req.body.mentorEmail && String(req.body.mentorEmail).trim().toLowerCase();
    if (!mentorEmail) return res.status(400).json({ error: 'mentorEmail required' });
    const r = await store.createMentorRequest(req.user.id, req.user.email, mentorEmail);
    const origin = `${req.protocol}://${req.get('host')}`;
    email.notifyMentorRequest({ mentorEmail: r.mentorEmail, apprenticeEmail: r.apprenticeEmail, dashboardUrl: `${origin}/mentor.html` }).catch(function(e){console.error('email err', e);});
    res.json(r);
  } catch (e) { console.error('invites/req-mentor', e); res.status(e.status || 500).json({ error: e.message || 'Failed to send request' }); }
});
router.get('/mentor-requests/inbox', requireAuth, async (req, res) => {
  try {
    if (!isJMA(req.user)) return res.status(403).json({ error: 'Journeyman only' });
    res.json(await store.listMentorRequestsInbox(req.user.id));
  } catch (e) { console.error('invites/inbox', e); res.status(500).json({ error: 'Failed to load inbox' }); }
});
router.get('/mentor-requests/outbox', requireAuth, async (req, res) => {
  try { res.json(await store.listMentorRequestsOutbox(req.user.id)); }
  catch (e) { console.error('invites/outbox', e); res.status(500).json({ error: 'Failed to load outbox' }); }
});
router.post('/mentor-requests/:id/accept', requireAuth, async (req, res) => {
  try {
    if (!isJMA(req.user)) return res.status(403).json({ error: 'Journeyman only' });
    res.json(await store.respondToMentorRequest(req.params.id, req.user.id, true));
  } catch (e) { console.error('invites/accept', e); res.status(e.status || 500).json({ error: e.message || 'Failed to accept' }); }
});
router.post('/mentor-requests/:id/decline', requireAuth, async (req, res) => {
  try {
    if (!isJMA(req.user)) return res.status(403).json({ error: 'Journeyman only' });
    res.json(await store.respondToMentorRequest(req.params.id, req.user.id, false));
  } catch (e) { console.error('invites/decline', e); res.status(e.status || 500).json({ error: e.message || 'Failed to decline' }); }
});
module.exports = router;
