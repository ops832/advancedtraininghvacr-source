/**
 * General Contractor Sensei — Plan Analyzer + Estimate Engine
 *
 * Master-foreman iAgent for ATH. Takes blueprint / floor-plan upload,
 * performs multimodal takeoff via Gemini Pro Vision, applies a CSI
 * MasterFormat cost database (LA County 2026 rates), produces an
 * itemized estimate with subtotal + contingency + total.
 *
 * Coordinates HVACR Sensei + Welding Sensei as sub-trades — they
 * supply the line items for their respective CSI categories.
 */
const { GoogleGenerativeAI } = require('@google/generative-ai');
const path = require('path');
const fs = require('fs');

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

// ============== Cost database ==============

let _costDb = null;
function loadCostDb() {
  if (_costDb) return _costDb;
  const file = path.join(__dirname, '..', 'data', 'csi-unit-costs.json');
  _costDb = JSON.parse(fs.readFileSync(file, 'utf8'));
  return _costDb;
}

// ============== Multimodal plan analysis ==============

const TAKEOFF_PROMPT = `You are the GENERAL CONTRACTOR SENSEI — a master foreman iAgent on the Advanced Training HVACR platform by Torus LLC. You're analyzing a construction blueprint, floor plan, or site drawing to produce a structured quantity takeoff.

Inspect the uploaded plan and return ONLY a JSON object with this exact schema (no preamble, no markdown fences — pure JSON):

{
  "project": {
    "type": "<single-family residence | multi-family | commercial | tenant-improvement | addition | renovation | other>",
    "stories": <integer>,
    "bedrooms": <integer or null>,
    "bathrooms": <number or null>,
    "garage_bays": <integer or null>,
    "summary": "<one-sentence description>"
  },
  "areas": {
    "gross_sf": <number>,
    "conditioned_sf": <number>,
    "garage_sf": <number or 0>,
    "porch_deck_sf": <number or 0>,
    "roof_sf": <number>,
    "slab_sf": <number>
  },
  "walls": {
    "exterior_lf": <number>,
    "interior_lf": <number>,
    "wall_height_ft": <number, default 9>
  },
  "openings": {
    "windows_count": <integer>,
    "exterior_doors": <integer>,
    "interior_doors": <integer>,
    "sliding_glass": <integer>,
    "garage_doors": <integer>
  },
  "site": {
    "lot_clearing_sf": <number>,
    "excavation_cy": <number>,
    "utility_trench_lf": <number>
  },
  "rooms": [
    { "name": "<room>", "sf": <number> }
  ],
  "notes": "<dimensions assumed, scale used, anything inferred>",
  "confidence": <0.0 to 1.0>
}

Rules:
- If a dimension is not visible, estimate based on industry typical and note the assumption in "notes"
- "gross_sf" = total footprint × stories
- "conditioned_sf" = gross_sf minus garage and unconditioned porches
- "roof_sf" = footprint × pitch multiplier (use 1.15 for 4:12, 1.20 for 5:12, 1.30 for 8:12, default 1.20)
- "slab_sf" = footprint of first story only
- If the image is not a construction plan, return {"error": "not_a_plan", "reason": "<what you see instead>"}
- Output MUST be valid JSON parseable by JSON.parse() — no trailing commas, no comments`;

async function analyzeplan(imageBuffer, mimeType, additionalContext = '') {
  const model = genAI.getGenerativeModel({ model: 'gemini-2.0-flash' });
  const prompt = TAKEOFF_PROMPT + (additionalContext
    ? `\n\nAdditional context from contractor: "${additionalContext}"`
    : '');
  const imagePart = {
    inlineData: {
      data: imageBuffer.toString('base64'),
      mimeType: mimeType
    }
  };
  const result = await model.generateContent([prompt, imagePart]);
  let text = result.response.text().trim();
  // Strip markdown fences if Gemini wrapped the JSON
  text = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/i, '');
  let takeoff;
  try {
    takeoff = JSON.parse(text);
  } catch (e) {
    throw new Error(`Gemini returned non-JSON takeoff: ${text.slice(0, 200)}...`);
  }
  if (takeoff.error) {
    const err = new Error(`Plan analysis rejected: ${takeoff.reason || takeoff.error}`);
    err.code = 'NOT_A_PLAN';
    throw err;
  }
  return takeoff;
}

// ============== Estimate generation ==============

function generateEstimate(takeoff, opts = {}) {
  const {
    contingencyPct = 10,
    region = 'Los Angeles County, CA',
    includeCategoryKeys = null,   // null = all
    overrides = {}                // { categoryKey: { itemKey: { unitCost?, qty? } } }
  } = opts;

  const db = loadCostDb();
  const gross_sf = takeoff.areas.gross_sf || 0;
  const conditioned_sf = takeoff.areas.conditioned_sf || gross_sf;
  const roof_sf = takeoff.areas.roof_sf || gross_sf * 1.20;
  const slab_sf = takeoff.areas.slab_sf || gross_sf / (takeoff.project.stories || 1);
  const wall_lf = (takeoff.walls.exterior_lf || 0) + (takeoff.walls.interior_lf || 0);
  const ext_lf = takeoff.walls.exterior_lf || 0;
  const wall_height = takeoff.walls.wall_height_ft || 9;
  const wall_sf = wall_lf * wall_height;
  const ext_wall_sf = ext_lf * wall_height;

  const totalOpenings = (takeoff.openings.exterior_doors || 0)
    + (takeoff.openings.interior_doors || 0)
    + (takeoff.openings.sliding_glass || 0);

  const categories = [];

  for (const [catKey, cat] of Object.entries(db.categories)) {
    if (includeCategoryKeys && !includeCategoryKeys.includes(catKey)) continue;

    const lineItems = cat.items.map(item => {
      const ov = (overrides[catKey] || {})[item.key] || {};
      const unitCost = ov.unitCost ?? item.unitCost;
      let qty = ov.qty;
      if (qty == null) qty = inferQty(catKey, item.key, item, {
        gross_sf, conditioned_sf, roof_sf, slab_sf,
        wall_lf, ext_lf, wall_sf, ext_wall_sf, totalOpenings, takeoff
      });
      const total = Math.round(unitCost * qty * 100) / 100;
      return {
        description: item.label,
        qty: Math.round(qty * 100) / 100,
        unit: item.unit,
        unitCost,
        total
      };
    }).filter(li => li.qty > 0);

    const subtotal = lineItems.reduce((s, li) => s + li.total, 0);
    categories.push({
      key: catKey,
      label: cat.label,
      coordinatedWith: cat.coordinated_with || null,
      lineItems,
      subtotal: Math.round(subtotal * 100) / 100
    });
  }

  const subtotal = categories.reduce((s, c) => s + c.subtotal, 0);
  const contingency = Math.round(subtotal * (contingencyPct / 100) * 100) / 100;
  const total = Math.round((subtotal + contingency) * 100) / 100;

  return {
    project: takeoff.project,
    areas: takeoff.areas,
    region,
    categories,
    subtotal: Math.round(subtotal * 100) / 100,
    contingencyPct,
    contingency,
    total,
    notes: takeoff.notes,
    confidence: takeoff.confidence,
    generatedAt: new Date().toISOString()
  };
}

// ============== Quantity inference per item ==============

function inferQty(catKey, itemKey, item, ctx) {
  const { gross_sf, conditioned_sf, roof_sf, slab_sf, wall_lf, ext_lf, wall_sf, ext_wall_sf, totalOpenings, takeoff } = ctx;
  const sf1k = gross_sf / 1000;

  // Per-1000-SF flat-rate items
  if (item.default_qty_per_1000sf != null) return item.default_qty_per_1000sf * sf1k;

  switch (catKey + ':' + itemKey) {
    // Site work
    case '02_site_work:site_clearing': return gross_sf * 1.5;
    case '02_site_work:excavation': return Math.max(50, slab_sf * 0.15);
    case '02_site_work:gradin': return gross_sf * 1.5;
    case '02_site_work:utility_trenching': return Math.max(40, ext_lf * 0.4);

    // Concrete
    case '03_concrete:footings': return ext_lf;
    case '03_concrete:slab_on_grade': return slab_sf;
    case '03_concrete:stem_wall': return ext_lf;
    case '03_concrete:driveway_apron': return (takeoff.openings.garage_doors || 0) * 280;

    // Masonry — only if explicitly requested via override
    case '04_masonry:cmu_8in': return 0;
    case '04_masonry:stone_veneer': return 0;
    case '04_masonry:brick_veneer': return 0;

    // Framing
    case '05_framing:wall_framing': return wall_sf;
    case '05_framing:roof_framing': return roof_sf;
    case '05_framing:floor_framing': return (takeoff.project.stories || 1) > 1 ? gross_sf - slab_sf : 0;
    case '05_framing:sheathing': return ext_wall_sf + roof_sf;

    // Roofing
    case '06_roofing:asphalt_shingles': return roof_sf;
    case '06_roofing:clay_tile': return 0;
    case '06_roofing:tpo_membrane': return 0;
    case '06_roofing:gutters_downspouts': return Math.round(ext_lf * 0.55);
    case '06_roofing:underlayment': return roof_sf;

    // Windows / doors
    case '07_windows_doors:vinyl_window_dh': return takeoff.openings.windows_count || 0;
    case '07_windows_doors:fiberglass_window': return 0;
    case '07_windows_doors:entry_door_steel': return takeoff.openings.exterior_doors || 0;
    case '07_windows_doors:interior_door': return takeoff.openings.interior_doors || 0;
    case '07_windows_doors:sliding_glass': return takeoff.openings.sliding_glass || 0;
    case '07_windows_doors:garage_door': return takeoff.openings.garage_doors || 0;

    // HVAC
    case '08_mechanical_hvac:hvac_residential': return Math.max(2, Math.round(conditioned_sf / 600));
    case '08_mechanical_hvac:ductwork': return conditioned_sf;
    case '08_mechanical_hvac:thermostat_smart': return Math.max(1, Math.round(conditioned_sf / 1500));
    case '08_mechanical_hvac:exhaust_fan': return Math.max(1, Math.ceil((takeoff.project.bathrooms || 2)));

    // Electrical
    case '09_electrical:service_200a': return 1;
    case '09_electrical:rough_electrical': return conditioned_sf;
    case '09_electrical:finish_electrical': return conditioned_sf;
    case '09_electrical:recessed_can': return Math.round(conditioned_sf / 60);

    // Plumbing
    case '10_plumbing:rough_plumbing': return conditioned_sf;
    case '10_plumbing:water_heater_50g': return 1;
    case '10_plumbing:kitchen_fixture': return 1;
    case '10_plumbing:bathroom_fixture': return takeoff.project.bathrooms || 2;

    // Finishes
    case '11_finishes:drywall_finished': return wall_sf + conditioned_sf;  // walls + ceilings
    case '11_finishes:interior_paint': return wall_sf + conditioned_sf;
    case '11_finishes:exterior_paint': return ext_wall_sf;
    case '11_finishes:flooring_lvp': return conditioned_sf * 0.7;
    case '11_finishes:flooring_tile': return conditioned_sf * 0.2;
    case '11_finishes:cabinetry_kitchen': return 18;
    case '11_finishes:countertops_quartz': return 50;

    default: return 0;
  }
}

// ============== HTML / text rendering helpers ==============

function fmtUSD(n) {
  return n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
}

function estimateToHtml(est) {
  const rows = est.categories.map(cat => {
    const items = cat.lineItems.map(li =>
      `<tr><td>${escapeHtml(li.description)}</td><td>${li.qty}</td><td>${escapeHtml(li.unit)}</td><td>${fmtUSD(li.unitCost)}</td><td>${fmtUSD(li.total)}</td></tr>`
    ).join('');
    return `<tr class="cat-header"><th colspan="5">${escapeHtml(cat.label)}${cat.coordinatedWith ? ` <em>(coordinated w/ ${cat.coordinatedWith.toUpperCase()} Sensei)</em>` : ''}</th></tr>${items}<tr class="cat-subtotal"><td colspan="4">Subtotal — ${escapeHtml(cat.label)}</td><td><strong>${fmtUSD(cat.subtotal)}</strong></td></tr>`;
  }).join('');

  return `<table class="gc-estimate">
    <thead><tr><th>Description</th><th>Qty</th><th>Unit</th><th>Unit Cost</th><th>Total</th></tr></thead>
    <tbody>${rows}
      <tr class="grand-subtotal"><td colspan="4"><strong>Subtotal</strong></td><td><strong>${fmtUSD(est.subtotal)}</strong></td></tr>
      <tr class="contingency"><td colspan="4">Contingency (${est.contingencyPct}%)</td><td>${fmtUSD(est.contingency)}</td></tr>
      <tr class="grand-total"><td colspan="4"><strong>TOTAL</strong></td><td><strong>${fmtUSD(est.total)}</strong></td></tr>
    </tbody></table>`;
}

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

module.exports = {
  analyzeplan,
  generateEstimate,
  estimateToHtml,
  loadCostDb,
  fmtUSD
};
