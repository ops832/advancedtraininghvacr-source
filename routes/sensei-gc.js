/**
 * General Contractor Sensei — API routes
 *
 * /api/sensei/gc/estimate  — POST plan upload, returns JSON estimate
 * /api/sensei/gc/costs     — GET cost database (read-only)
 * /api/sensei/gc/info      — GET capability descriptor
 */
const router = require('express').Router();
const multer = require('multer');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const { requireAuth } = require('../middleware/auth');
const { requireActiveSubscription } = require('../middleware/subscription');
const gcEstimator = require('../services/gc-estimator');

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

// =============== Capability descriptor ===============

const GC_INFO = {
  id: 'general-contractor',
  name: 'General Contractor Sensei',
  tagline: 'Master Foreman. Plans + Estimates + Coordinated Trades.',
  tier: 'sensei',
  capabilities: [
    'Blueprint / floor-plan multimodal analysis via Gemini Pro Vision',
    'Quantity takeoff (walls, openings, roof, slab, room schedule)',
    'CSI MasterFormat itemized estimate (11 categories)',
    'LA County 2026 unit cost database (editable per-project)',
    'Sub-trade coordination — HVACR + Welding Senseis supply their CSI categories',
    'Contingency modeling (default 10%, override per-project)',
    'Print-friendly estimate render + JSON export'
  ],
  default_region: 'Los Angeles County, CA',
  pricing_tier: '$499/mo Sensei subscription'
};

router.get('/info', (req, res) => res.json(GC_INFO));

// =============== Cost database (read-only) ===============

router.get('/costs', (req, res) => {
  try {
    res.json(gcEstimator.loadCostDb());
  } catch (err) {
    console.error('GC cost-db load error:', err);
    res.status(500).json({ error: 'cost_db_unavailable' });
  }
});

// =============== Estimate generation (Sensei-gated) ===============

router.post('/estimate', requireAuth, requireActiveSubscription, upload.single('plan'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'plan_file_required', hint: 'POST multipart/form-data with `plan` field' });
    }
    const ok_mime = /^image\/(png|jpe?g|webp|gif)|application\/pdf$/i.test(req.file.mimetype);
    if (!ok_mime) {
      return res.status(400).json({ error: 'unsupported_mime', got: req.file.mimetype });
    }

    const contingencyPct = Number(req.body.contingencyPct) || 10;
    const additionalContext = req.body.context || '';
    const includeCategoryKeys = req.body.categories
      ? String(req.body.categories).split(',').map(s => s.trim()).filter(Boolean)
      : null;

    // Phase 1 — multimodal takeoff
    const takeoff = await gcEstimator.analyzeplan(req.file.buffer, req.file.mimetype, additionalContext);

    // Phase 2 — apply cost db + contingency
    const estimate = gcEstimator.generateEstimate(takeoff, {
      contingencyPct,
      includeCategoryKeys
    });

    res.json({
      ok: true,
      takeoff,
      estimate,
      html: gcEstimator.estimateToHtml(estimate),
      meta: {
        model: 'gemini-2.0-flash',
        sensei: 'general-contractor',
        version: '1.0.0',
        generatedAt: estimate.generatedAt
      }
    });
  } catch (err) {
    console.error('GC estimate error:', err);
    if (err.code === 'NOT_A_PLAN') {
      return res.status(422).json({ error: 'not_a_plan', detail: err.message });
    }
    res.status(500).json({ error: 'estimate_failed', detail: err.message });
  }
});

// =============== Free-tier preview (1500 sq ft cap, public) ===============

router.post('/preview', upload.single('plan'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'plan_file_required' });
    }
    const takeoff = await gcEstimator.analyzeplan(req.file.buffer, req.file.mimetype, req.body.context || '');
    if ((takeoff.areas?.gross_sf || 0) > 1500) {
      return res.status(402).json({
        error: 'preview_limit_exceeded',
        gross_sf: takeoff.areas.gross_sf,
        cap_sf: 1500,
        upgrade: '/billing.html',
        message: 'Free preview is limited to plans under 1,500 sq ft. Upgrade to Sensei to unlock full estimates.'
      });
    }
    const estimate = gcEstimator.generateEstimate(takeoff, { contingencyPct: 10 });
    // Free preview returns SUMMARY ONLY — no per-line-item cost detail
    res.json({
      ok: true,
      preview: true,
      project: estimate.project,
      areas: estimate.areas,
      categorySubtotals: estimate.categories.map(c => ({ label: c.label, subtotal_obscured: '$****' })),
      total_obscured: '$****',
      message: 'Subscribe to Sensei to unlock line items + full estimate.'
    });
  } catch (err) {
    console.error('GC preview error:', err);
    res.status(500).json({ error: 'preview_failed', detail: err.message });
  }
});

module.exports = router;
