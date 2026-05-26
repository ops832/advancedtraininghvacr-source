/**
 * Pricing template constants — frozen job-type enum + seed templates for
 * Journeyman Dashboard pricing panel. Keeps magic strings out of handlers.
 */

const PRICING_TEMPLATE_JOB_TYPES = Object.freeze([
  'hvacr_split_system_install',
  'hvacr_condenser_replace',
  'hvacr_maintenance',
  'hvacr_refrigerant_recover',
  'plumbing_water_heater_replace',
  'plumbing_drain_clear',
  'electrical_panel_upgrade',
  'electrical_circuit_add'
]);

const SEED_PRICING_TEMPLATES = Object.freeze([
  {
    name: 'Split System Install (3 ton)',
    jobType: 'hvacr_split_system_install',
    laborRate: 125,
    markup: 0.25,
    items: [
      { description: '3-ton condenser + coil bundle', qboItemId: null, qty: 1, unitPrice: 2850 },
      { description: 'Line set 3/8 x 7/8 x 25ft', qboItemId: null, qty: 1, unitPrice: 180 },
      { description: 'Install labor (8h)', qboItemId: null, qty: 8, unitPrice: 125 }
    ]
  },
  {
    name: 'Condenser-Only Replace',
    jobType: 'hvacr_condenser_replace',
    laborRate: 125,
    markup: 0.25,
    items: [
      { description: '3-ton condenser', qboItemId: null, qty: 1, unitPrice: 1650 },
      { description: 'Install labor (4h)', qboItemId: null, qty: 4, unitPrice: 125 }
    ]
  },
  {
    name: 'Seasonal Maintenance',
    jobType: 'hvacr_maintenance',
    laborRate: 110,
    markup: 0.2,
    items: [
      { description: 'Tune-up labor (1.5h)', qboItemId: null, qty: 1.5, unitPrice: 110 },
      { description: 'Filter + coil cleaner', qboItemId: null, qty: 1, unitPrice: 35 }
    ]
  }
]);

module.exports = { PRICING_TEMPLATE_JOB_TYPES, SEED_PRICING_TEMPLATES };
