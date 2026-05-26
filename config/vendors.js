/**
 * Vendor directory constants — categories + seed data for trade supply vendors.
 * Referenced by services/firestore.js (seed loader) and routes/api.js (validation).
 */

const VENDOR_CATEGORIES = Object.freeze(['hvacr', 'plumbing', 'electrical', 'cross-trade']);

const SEED_VENDORS = Object.freeze([
  { name: 'Fieldpiece Pro Tools', category: 'hvacr', subcategory: 'instruments', description: 'Manifolds, scales, vacuum gauges.', catalogueUrl: 'https://www.fieldpiece.com/products', homepageUrl: 'https://www.fieldpiece.com' },
  { name: 'Navac', category: 'hvacr', subcategory: 'instruments', description: 'Vacuum pumps and recovery units.', catalogueUrl: 'https://www.navacglobal.com/products', homepageUrl: 'https://www.navacglobal.com' },
  { name: 'Testo', category: 'hvacr', subcategory: 'instruments', description: 'Combustion and IAQ instruments.', catalogueUrl: 'https://www.testo.com/en-US/products', homepageUrl: 'https://www.testo.com/en-US' },
  { name: 'Yellow Jacket', category: 'hvacr', subcategory: 'tools', description: 'Refrigeration service tools.', catalogueUrl: 'https://yellowjacket.com/products', homepageUrl: 'https://yellowjacket.com' },
  { name: 'MeasureQuick', category: 'hvacr', subcategory: 'software', description: 'Diagnostic app integrations.', catalogueUrl: 'https://measurequick.com', homepageUrl: 'https://measurequick.com' },
  { name: 'Refrigeration Technologies', category: 'hvacr', subcategory: 'consumables', description: 'Chemicals and leak detection.', catalogueUrl: 'https://refrigtech.com/products', homepageUrl: 'https://refrigtech.com' },
  { name: 'Malco Tools', category: 'hvacr', subcategory: 'hand_tools', description: 'Sheet metal hand tools.', catalogueUrl: 'https://www.malcotools.com/products', homepageUrl: 'https://www.malcotools.com' },
  { name: 'RIDGID', category: 'plumbing', subcategory: 'power_tools', description: 'Threading, drain, press tools.', catalogueUrl: 'https://www.ridgid.com/us/en/products', homepageUrl: 'https://www.ridgid.com' },
  { name: 'Milwaukee Plumbing', category: 'plumbing', subcategory: 'power_tools', description: 'Cordless power tools and press jaws.', catalogueUrl: 'https://www.milwaukeetool.com/Products', homepageUrl: 'https://www.milwaukeetool.com' },
  { name: 'Rothenberger', category: 'plumbing', subcategory: 'power_tools', description: 'Press and pipe tools.', catalogueUrl: 'https://rothenberger.com/us-en', homepageUrl: 'https://rothenberger.com' },
  { name: 'Viega', category: 'plumbing', subcategory: 'fittings', description: 'Press-fit fittings.', catalogueUrl: 'https://www.viega.us/en/products.html', homepageUrl: 'https://www.viega.us' },
  { name: 'Zurn', category: 'plumbing', subcategory: 'fixtures', description: 'Commercial fixtures.', catalogueUrl: 'https://www.zurn.com/products', homepageUrl: 'https://www.zurn.com' },
  { name: 'Klein Tools', category: 'cross-trade', subcategory: 'hand_tools', description: 'Hand tools for electrical and HVAC.', catalogueUrl: 'https://www.kleintools.com/catalog', homepageUrl: 'https://www.kleintools.com' },
  { name: 'Fluke', category: 'electrical', subcategory: 'instruments', description: 'Test and measurement.', catalogueUrl: 'https://www.fluke.com/en-us/products', homepageUrl: 'https://www.fluke.com' },
  { name: 'Ideal Industries', category: 'electrical', subcategory: 'hand_tools', description: 'Wire tools and testers.', catalogueUrl: 'https://www.idealind.com/us/en/products.html', homepageUrl: 'https://www.idealind.com' },
  { name: 'Southwire', category: 'electrical', subcategory: 'consumables', description: 'Wire and tools.', catalogueUrl: 'https://www.southwire.com/products', homepageUrl: 'https://www.southwire.com' },
  { name: 'Milwaukee Electrical', category: 'electrical', subcategory: 'power_tools', description: 'Cordless power tools.', catalogueUrl: 'https://www.milwaukeetool.com/Products', homepageUrl: 'https://www.milwaukeetool.com' },
  { name: 'Greenlee', category: 'electrical', subcategory: 'power_tools', description: 'Conduit bending and pulling.', catalogueUrl: 'https://www.greenlee.com/Greenlee/site/products', homepageUrl: 'https://www.greenlee.com' }
]);

module.exports = { VENDOR_CATEGORIES, SEED_VENDORS };
