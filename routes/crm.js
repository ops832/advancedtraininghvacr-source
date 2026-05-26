/**
 * CRM Routes — HubSpot Integration
 * Customer/contact sync, job tracking, activity logging
 */
const router = require('express').Router();
const hubspot = require('@hubspot/api-client');
const { requireAuth, requireJourneyman } = require('../middleware/auth');

function getHubSpotClient() {
  return new hubspot.Client({ accessToken: process.env.HUBSPOT_ACCESS_TOKEN });
}

// ==================== Contacts ====================

// List contacts (customers)
router.get('/contacts', requireAuth, async (req, res) => {
  try {
    const client = getHubSpotClient();
    const limit = parseInt(req.query.limit) || 20;
    const after = req.query.after || undefined;

    const response = await client.crm.contacts.basicApi.getPage(
      limit,
      after,
      ['firstname', 'lastname', 'email', 'phone', 'address', 'company', 'jobtitle', 'hs_lead_status']
    );

    const contacts = response.results.map(c => ({
      id: c.id,
      firstName: c.properties.firstname || '',
      lastName: c.properties.lastname || '',
      email: c.properties.email || '',
      phone: c.properties.phone || '',
      address: c.properties.address || '',
      company: c.properties.company || '',
      jobTitle: c.properties.jobtitle || '',
      status: c.properties.hs_lead_status || 'New'
    }));

    res.json({
      contacts,
      paging: response.paging || null,
      total: response.total || contacts.length
    });
  } catch (err) {
    console.error('HubSpot contacts error:', err);
    res.status(500).json({ error: 'Failed to fetch contacts from CRM' });
  }
});

// Get single contact
router.get('/contacts/:id', requireAuth, async (req, res) => {
  try {
    const client = getHubSpotClient();
    const contact = await client.crm.contacts.basicApi.getById(
      req.params.id,
      ['firstname', 'lastname', 'email', 'phone', 'address', 'company', 'jobtitle', 'notes_last_updated', 'hs_lead_status']
    );
    res.json({ contact: contact.properties });
  } catch (err) {
    console.error('HubSpot contact error:', err);
    res.status(500).json({ error: 'Failed to fetch contact' });
  }
});

// Create contact (from job/diagnosis data)
router.post('/contacts', requireJourneyman, async (req, res) => {
  try {
    const client = getHubSpotClient();
    const { firstName, lastName, email, phone, address, company } = req.body;

    const response = await client.crm.contacts.basicApi.create({
      properties: {
        firstname: firstName,
        lastname: lastName,
        email,
        phone: phone || '',
        address: address || '',
        company: company || ''
      }
    });

    res.json({ contact: response, id: response.id });
  } catch (err) {
    console.error('HubSpot create contact error:', err);
    res.status(500).json({ error: 'Failed to create contact' });
  }
});

// ==================== Deals (Jobs) ====================

router.get('/deals', requireJourneyman, async (req, res) => {
  try {
    const client = getHubSpotClient();
    const response = await client.crm.deals.basicApi.getPage(
      20,
      undefined,
      ['dealname', 'amount', 'dealstage', 'closedate', 'pipeline']
    );

    const deals = response.results.map(d => ({
      id: d.id,
      name: d.properties.dealname || '',
      amount: d.properties.amount || 0,
      stage: d.properties.dealstage || '',
      closeDate: d.properties.closedate || '',
      pipeline: d.properties.pipeline || ''
    }));

    res.json({ deals });
  } catch (err) {
    console.error('HubSpot deals error:', err);
    res.status(500).json({ error: 'Failed to fetch deals' });
  }
});

// ==================== Activity / Notes ====================

// Log a service activity (e.g., after completing a diagnosis)
router.post('/activity', requireAuth, async (req, res) => {
  try {
    const client = getHubSpotClient();
    const { contactId, type, subject, body } = req.body;

    const note = await client.crm.objects.notes.basicApi.create({
      properties: {
        hs_note_body: body,
        hs_timestamp: new Date().toISOString()
      },
      associations: contactId ? [{
        to: { id: contactId },
        types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: 202 }]
      }] : []
    });

    res.json({ note: note.id, logged: true });
  } catch (err) {
    console.error('HubSpot activity error:', err);
    res.status(500).json({ error: 'Failed to log activity' });
  }
});

// Connection status
router.get('/status', requireAuth, (req, res) => {
  const connected = !!process.env.HUBSPOT_ACCESS_TOKEN;
  res.json({ connected, provider: 'hubspot' });
});

module.exports = router;
