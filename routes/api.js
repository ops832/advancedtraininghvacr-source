/**
 * Core API Routes — Progress, Diagnoses, Equipment, Jobs, Users
 * All data backed by Firestore
 */
const router = require('express').Router();
const { requireAuth, requireJourneyman, requireAdmin } = require('../middleware/auth');
const store = require('../services/firestore');
const { VENDOR_CATEGORIES } = require('../config/vendors');
const { PRICING_TEMPLATE_JOB_TYPES } = require('../config/pricing');

// ==================== Progress ====================

router.get('/progress', requireAuth, async (req, res) => {
  try {
    const progress = await store.getProgress(req.user.id);
    res.json(progress);
  } catch (err) {
    res.status(500).json({ error: 'Failed to load progress' });
  }
});

router.patch('/progress', requireAuth, async (req, res) => {
  try {
    const updated = await store.updateProgress(req.user.id, req.body);
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: 'Failed to update progress' });
  }
});

// ==================== Diagnoses ====================

router.get('/diagnoses', requireAuth, async (req, res) => {
  try {
    const userId = req.query.userId || req.user.id;
    // Apprentices can only see their own; journeymen can see their apprentices'
    if (userId !== req.user.id && req.user.role === 'apprentice') {
      return res.status(403).json({ error: 'Access denied' });
    }
    const diagnoses = await store.getDiagnoses(userId, parseInt(req.query.limit) || 20);
    res.json({ diagnoses });
  } catch (err) {
    res.status(500).json({ error: 'Failed to load diagnoses' });
  }
});

router.post('/diagnoses', requireAuth, async (req, res) => {
  try {
    const diagnosis = await store.saveDiagnosis(req.user.id, req.body);
    res.json(diagnosis);
  } catch (err) {
    res.status(500).json({ error: 'Failed to save diagnosis' });
  }
});

// Mentor review
router.get('/diagnoses/pending', requireJourneyman, async (req, res) => {
  try {
    const pending = await store.getPendingReviews(req.user.id);
    res.json({ pending, count: pending.length });
  } catch (err) {
    res.status(500).json({ error: 'Failed to load pending reviews' });
  }
});

router.post('/diagnoses/:id/review', requireJourneyman, async (req, res) => {
  try {
    await store.submitReview(req.params.id, {
      reviewerId: req.user.id,
      approved: req.body.approved,
      feedback: req.body.feedback
    });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Failed to submit review' });
  }
});

// ==================== Equipment ====================

router.get('/equipment', requireAuth, async (req, res) => {
  try {
    const companyId = req.user.companyId || req.user.mentorId || req.user.id;
    const equipment = await store.getEquipment(companyId);
    res.json({ equipment });
  } catch (err) {
    res.status(500).json({ error: 'Failed to load equipment' });
  }
});

router.post('/equipment', requireJourneyman, async (req, res) => {
  try {
    const item = await store.addEquipment({
      ...req.body,
      companyId: req.user.companyId || req.user.id
    });
    res.json(item);
  } catch (err) {
    res.status(500).json({ error: 'Failed to add equipment' });
  }
});

router.patch('/equipment/:id/condition', requireAuth, async (req, res) => {
  try {
    await store.updateEquipmentCondition(req.params.id, req.body.condition, req.user.id);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Failed to update condition' });
  }
});

// ==================== Jobs ====================

router.get('/jobs', requireAuth, async (req, res) => {
  try {
    const jobs = await store.getJobs(req.user.id, req.user.role);
    res.json({ jobs });
  } catch (err) {
    res.status(500).json({ error: 'Failed to load jobs' });
  }
});

router.post('/jobs', requireJourneyman, async (req, res) => {
  try {
    const job = await store.createJob({ ...req.body, journeymanId: req.user.id });
    res.json(job);
  } catch (err) {
    res.status(500).json({ error: 'Failed to create job' });
  }
});

// ==================== Users (Admin) ====================

router.get('/users', requireAdmin, async (req, res) => {
  try {
    const users = await store.listUsers(req.query);
    res.json({ users, count: users.length });
  } catch (err) {
    res.status(500).json({ error: 'Failed to load users' });
  }
});

// Apprentice list for a journeyman
router.get('/apprentices', requireJourneyman, async (req, res) => {
  try {
    const apprentices = await store.listUsers({ mentorId: req.user.id, role: 'apprentice' });
    // Enrich with progress data
    const enriched = await Promise.all(apprentices.map(async (a) => {
      const progress = await store.getProgress(a.id);
      return { ...a, progress };
    }));
    res.json({ apprentices: enriched });
  } catch (err) {
    res.status(500).json({ error: 'Failed to load apprentices' });
  }
});

// ==================== Profile ====================

router.patch('/profile', requireAuth, async (req, res) => {
  try {
    const updated = await store.updateUserProfile(req.user.id, req.body);
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: 'Failed to update profile' });
  }
});

// ==================== Mentorship ====================

router.get('/mentorship', requireAuth, async (req, res) => {
  try {
    const mentorship = await store.getMentorship(req.user.id);
    if (!mentorship) return res.json({ mentorship: null });

    const mentor = await store.getUser(mentorship.mentorId);
    const meetings = await store.getMeetingHistory(mentorship.id);

    res.json({
      mentorship,
      mentor: mentor ? {
        id: mentor.id,
        name: mentor.displayName,
        email: mentor.email,
        photo: mentor.photo,
        trade: mentor.trade
      } : null,
      meetings
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to load mentorship data' });
  }
});

// =================== Onboarding ===================

router.post('/onboarding', requireAuth, async (req, res) => {
  try {
    const { role, year, trade, employer } = req.body || {};
    if (!role || !trade) {
      return res.status(400).json({ error: 'role and trade are required' });
    }
    const updates = { role, trade, onboardingComplete: true };
    if (year !== undefined && year !== null && year !== '') {
      updates.year = Number(year);
    }
    if (employer !== undefined) updates.employer = employer;
    const updated = await store.updateUserProfile(req.user.id, updates);
    res.json({ success: true, user: updated });
  } catch (err) {
    console.error('Onboarding save failed:', err);
    res.status(500).json({ error: 'Failed to save onboarding' });
  }
});


// =================== PHASE2: Per-user subcollection routes ===================

// Notes
router.get('/notes', requireAuth, async (req, res) => {
  try { res.json(await store.listNotes(req.user.id)); }
  catch (e) { console.error('notes get', e); res.status(500).json({ error: 'Failed to load notes' }); }
});
router.post('/notes', requireAuth, async (req, res) => {
  try { res.json(await store.addNote(req.user.id, req.body || {})); }
  catch (e) { console.error('notes post', e); res.status(500).json({ error: 'Failed to save note' }); }
});
router.delete('/notes/:id', requireAuth, async (req, res) => {
  try { res.json(await store.deleteNote(req.user.id, req.params.id)); }
  catch (e) { console.error('notes delete', e); res.status(500).json({ error: 'Failed to delete note' }); }
});

// Study Plans
router.get('/study-plans', requireAuth, async (req, res) => {
  try { res.json(await store.listStudyPlans(req.user.id)); }
  catch (e) { console.error('study_plans get', e); res.status(500).json({ error: 'Failed to load study plans' }); }
});
router.post('/study-plans', requireAuth, async (req, res) => {
  try { res.json(await store.saveStudyPlan(req.user.id, req.body || {})); }
  catch (e) { console.error('study_plans post', e); res.status(500).json({ error: 'Failed to save study plan' }); }
});

// Certificates
router.get('/certificates', requireAuth, async (req, res) => {
  try { res.json(await store.listCertificates(req.user.id)); }
  catch (e) { console.error('certs get', e); res.status(500).json({ error: 'Failed to load certificates' }); }
});
router.post('/certificates', requireAuth, async (req, res) => {
  try { res.json(await store.saveCertificate(req.user.id, req.body || {})); }
  catch (e) { console.error('certs post', e); res.status(500).json({ error: 'Failed to save certificate' }); }
});

// Time Logs
router.get('/time-logs', requireAuth, async (req, res) => {
  try {
    const limit = parseInt(req.query.limit, 10) || 100;
    res.json(await store.listTimeLogs(req.user.id, limit));
  } catch (e) { console.error('time_logs get', e); res.status(500).json({ error: 'Failed to load time logs' }); }
});
router.post('/time-logs', requireAuth, async (req, res) => {
  try { res.json(await store.logTime(req.user.id, req.body || {})); }
  catch (e) { console.error('time_logs post', e); res.status(500).json({ error: 'Failed to save time log' }); }
});

// Visual Diagnoses
router.get('/visual-diagnoses', requireAuth, async (req, res) => {
  try {
    const limit = parseInt(req.query.limit, 10) || 20;
    res.json(await store.listVisualDiagnoses(req.user.id, limit));
  } catch (e) { console.error('visual_diag get', e); res.status(500).json({ error: 'Failed to load visual diagnoses' }); }
});
router.post('/visual-diagnoses', requireAuth, async (req, res) => {
  try { res.json(await store.saveVisualDiagnosis(req.user.id, req.body || {})); }
  catch (e) { console.error('visual_diag post', e); res.status(500).json({ error: 'Failed to save visual diagnosis' }); }
});

// PHASE2_ROUTES_APPLIED


// =================== Analytics config ===================
router.get('/analytics/config', (req, res) => { res.json({ gaId: process.env.GA_MEASUREMENT_ID || '' }); });


// =================== Lessons (ESCO-aligned curriculum) ===================

router.get('/lessons', async (req, res) => {
  try {
    const filters = {};
    if (req.query.cert) filters.cert = String(req.query.cert);
    if (req.query.level) filters.level = String(req.query.level);
    const list = await store.listLessons(filters);
    res.json(list);
  } catch (e) { console.error('lessons list', e); res.status(500).json({ error: 'Failed to load lessons' }); }
});

router.get('/lessons/:id', async (req, res) => {
  try {
    const lesson = await store.getLesson(req.params.id);
    if (!lesson) return res.status(404).json({ error: 'Lesson not found' });
    res.json(lesson);
  } catch (e) { console.error('lessons get', e); res.status(500).json({ error: 'Failed to load lesson' }); }
});

router.post('/lessons/:id/progress', requireAuth, async (req, res) => {
  try {
    const entry = await store.saveLessonProgress(req.user.id, req.params.id, req.body || {});
    res.json(entry);
  } catch (e) { console.error('lessons progress', e); res.status(500).json({ error: 'Failed to save progress' }); }
});

router.get('/lessons-progress/mine', requireAuth, async (req, res) => {
  try { res.json(await store.listLessonProgress(req.user.id)); }
  catch (e) { console.error('lessons progress list', e); res.status(500).json({ error: 'Failed to load progress' }); }
});

// ==================== Vendors (rev 101) ====================

router.get('/vendors', requireAuth, async (req, res) => {
  try {
    const { category } = req.query;
    if (category && !VENDOR_CATEGORIES.includes(category)) {
      return res.status(400).json({ error: 'Invalid category' });
    }
    res.json({ vendors: await store.listVendors(category) });
  } catch (e) { console.error('vendors list', e); res.status(500).json({ error: 'Failed to load vendors' }); }
});

router.post('/vendors', requireAdmin, async (req, res) => {
  try {
    const { name, category } = req.body || {};
    if (!name || !VENDOR_CATEGORIES.includes(category)) {
      return res.status(400).json({ error: 'Invalid vendor payload' });
    }
    res.json(await store.createVendor(req.body));
  } catch (e) { console.error('vendors create', e); res.status(500).json({ error: 'Failed to create vendor' }); }
});

router.put('/vendors/:id', requireAdmin, async (req, res) => {
  try { res.json(await store.updateVendor(req.params.id, req.body || {})); }
  catch (e) { console.error('vendors update', e); res.status(500).json({ error: 'Failed to update vendor' }); }
});

router.delete('/vendors/:id', requireAdmin, async (req, res) => {
  try { await store.deleteVendor(req.params.id); res.json({ ok: true }); }
  catch (e) { console.error('vendors delete', e); res.status(500).json({ error: 'Failed to delete vendor' }); }
});

router.post('/vendors/seed', requireAdmin, async (req, res) => {
  try {
    const { SEED_VENDORS } = require('../config/vendors');
    const count = await store.seedVendorsIfEmpty(SEED_VENDORS);
    res.json({ seeded: count, alreadyPopulated: count === 0 });
  } catch (e) { console.error('vendors seed', e); res.status(500).json({ error: 'Failed to seed vendors' }); }
});

// ==================== Pricing Templates (rev 101) ====================

router.get('/pricing-templates', requireAuth, async (req, res) => {
  try {
    const { jobType } = req.query;
    if (jobType && !PRICING_TEMPLATE_JOB_TYPES.includes(jobType)) {
      return res.status(400).json({ error: 'Invalid jobType' });
    }
    res.json({ templates: await store.listPricingTemplates(jobType) });
  } catch (e) { console.error('pt list', e); res.status(500).json({ error: 'Failed to load templates' }); }
});

router.post('/pricing-templates', requireJourneyman, async (req, res) => {
  try {
    const { name, jobType } = req.body || {};
    if (!name || !PRICING_TEMPLATE_JOB_TYPES.includes(jobType)) {
      return res.status(400).json({ error: 'Invalid template payload' });
    }
    res.json(await store.createPricingTemplate(req.body, req.user.id));
  } catch (e) { console.error('pt create', e); res.status(500).json({ error: 'Failed to create template' }); }
});

router.put('/pricing-templates/:id', requireJourneyman, async (req, res) => {
  try { res.json(await store.updatePricingTemplate(req.params.id, req.body || {})); }
  catch (e) { console.error('pt update', e); res.status(500).json({ error: 'Failed to update template' }); }
});

router.delete('/pricing-templates/:id', requireAdmin, async (req, res) => {
  try { await store.deletePricingTemplate(req.params.id); res.json({ ok: true }); }
  catch (e) { console.error('pt delete', e); res.status(500).json({ error: 'Failed to delete template' }); }
});

router.post('/pricing-templates/seed', requireAdmin, async (req, res) => {
  try {
    const { SEED_PRICING_TEMPLATES } = require('../config/pricing');
    const count = await store.seedPricingTemplatesIfEmpty(SEED_PRICING_TEMPLATES, req.user.id);
    res.json({ seeded: count, alreadyPopulated: count === 0 });
  } catch (e) { console.error('pt seed', e); res.status(500).json({ error: 'Failed to seed templates' }); }
});

module.exports = router;
