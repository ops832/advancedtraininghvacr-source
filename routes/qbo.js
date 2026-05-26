/**
 * QuickBooks Online Routes — Equipment Inventory & Financial Sync
 * Uses node-quickbooks SDK for REST API calls
 */
const router = require('express').Router();
const QuickBooks = require('node-quickbooks');
const { requireAuth, requireJourneyman } = require('../middleware/auth');
const { db } = require('../services/firestore');

const REFRESH_SKEW_MS = 5 * 60 * 1000; // refresh if expiring within 5 minutes
const INTUIT_TOKEN_URL = 'https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer';

async function getQBOTokens(companyId) {
  const doc = await db.collection('qboTokens').doc(companyId).get();
  return doc.exists ? doc.data() : null;
}

async function saveQBOTokens(companyId, tokens) {
  await db.collection('qboTokens').doc(companyId).set({
    ...tokens,
    updatedAt: new Date().toISOString()
  });
}

// Exchange a refresh token for a fresh access token at Intuit.
async function refreshQBOTokens(companyId, tokens) {
  const basic = Buffer.from(`${process.env.QBO_CLIENT_ID}:${process.env.QBO_CLIENT_SECRET}`).toString('base64');
  const body = new URLSearchParams({ grant_type: 'refresh_token', refresh_token: tokens.refreshToken });
  const res = await fetch(INTUIT_TOKEN_URL, {
    method: 'POST',
    headers: { 'Authorization': `Basic ${basic}`, 'Accept': 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
    body
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    const err = new Error(`QBO refresh failed: ${res.status} ${text}`);
    err.status = res.status;
    throw err;
  }
  const data = await res.json();
  // Intuit rotates refresh tokens — persist whichever it returned, keeping realmId.
  const next = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || tokens.refreshToken,
    realmId: tokens.realmId,
    expiresAt: new Date(Date.now() + (data.expires_in || 3600) * 1000).toISOString()
  };
  await saveQBOTokens(companyId, next);
  return next;
}

// Return a token set guaranteed to be valid for the next few minutes.
async function getValidQBOTokens(companyId) {
  const tokens = await getQBOTokens(companyId);
  if (!tokens) return null;
  const expiresAtMs = tokens.expiresAt ? Date.parse(tokens.expiresAt) : 0;
  if (!expiresAtMs || expiresAtMs - Date.now() < REFRESH_SKEW_MS) {
    return refreshQBOTokens(companyId, tokens);
  }
  return tokens;
}

function createQBOClient(tokens) {
  return new QuickBooks(
    process.env.QBO_CLIENT_ID,
    process.env.QBO_CLIENT_SECRET,
    tokens.accessToken,
    false,
    tokens.realmId,
    process.env.QBO_ENVIRONMENT === 'sandbox',
    true,
    null,
    '2.0',
    tokens.refreshToken
  );
}

// ==================== OAuth Flow ====================

// Start QBO connection
router.get('/connect', requireJourneyman, (req, res) => {
  const authUrl = QuickBooks.authorizeUrl(
    process.env.QBO_CLIENT_ID,
    process.env.QBO_REDIRECT_URI,
    QuickBooks.scopes.Accounting
  );
  res.json({ authUrl });
});

// OAuth callback
router.get('/callback', requireAuth, async (req, res) => {
  try {
    const { code, realmId } = req.query;

    const tokenResponse = await new Promise((resolve, reject) => {
      QuickBooks.createToken(
        process.env.QBO_CLIENT_ID,
        process.env.QBO_CLIENT_SECRET,
        code,
        process.env.QBO_REDIRECT_URI,
        (err, token) => {
          if (err) reject(err);
          else resolve(token);
        }
      );
    });

    // Save tokens linked to the user's company
    const companyId = req.user.companyId || req.user.id;
    await saveQBOTokens(companyId, {
      accessToken: tokenResponse.access_token,
      refreshToken: tokenResponse.refresh_token,
      realmId,
      expiresAt: new Date(Date.now() + tokenResponse.expires_in * 1000).toISOString()
    });

    res.redirect('/#equipment?qbo=connected');
  } catch (err) {
    console.error('QBO callback error:', err);
    res.redirect('/#equipment?qbo=error');
  }
});

// ==================== Equipment / Items ====================

// Get all items (equipment inventory) from QBO
router.get('/items', requireAuth, async (req, res) => {
  try {
    const companyId = req.user.companyId || req.user.id;
    const tokens = await getValidQBOTokens(companyId);
    if (!tokens) return res.status(400).json({ error: 'QuickBooks not connected', connectUrl: '/api/qbo/connect' });

    const qbo = createQBOClient(tokens);

    const items = await new Promise((resolve, reject) => {
      qbo.findItems({ fetchAll: true }, (err, data) => {
        if (err) reject(err);
        else resolve(data?.QueryResponse?.Item || []);
      });
    });

    // Map QBO items to our equipment format
    const equipment = items.map(item => ({
      qboId: item.Id,
      name: item.Name,
      type: item.Type,
      description: item.Description || '',
      unitPrice: item.UnitPrice || 0,
      quantity: item.QtyOnHand || 0,
      active: item.Active,
      category: item.SubItem ? item.ParentRef?.name : 'Uncategorized'
    }));

    res.json({ equipment, count: equipment.length, synced: new Date().toISOString() });
  } catch (err) {
    console.error('QBO items error:', err);
    if (err.status === 400 || err.status === 401) {
      return res.status(401).json({ error: 'QuickBooks reconnect required', connectUrl: '/api/qbo/connect' });
    }
    res.status(500).json({ error: 'Failed to fetch QBO inventory' });
  }
});

// ==================== Financial Snapshot ====================

router.get('/financials', requireJourneyman, async (req, res) => {
  try {
    const companyId = req.user.companyId || req.user.id;
    const tokens = await getValidQBOTokens(companyId);
    if (!tokens) return res.status(400).json({ error: 'QuickBooks not connected' });

    const qbo = createQBOClient(tokens);

    // Get company info
    const companyInfo = await new Promise((resolve, reject) => {
      qbo.getCompanyInfo(tokens.realmId, (err, data) => {
        if (err) reject(err);
        else resolve(data);
      });
    });

    // Get P&L report
    const pnl = await new Promise((resolve, reject) => {
      qbo.reportProfitAndLoss({ date_macro: 'This Month' }, (err, data) => {
        if (err) reject(err);
        else resolve(data);
      });
    });

    res.json({
      company: {
        name: companyInfo.CompanyName,
        address: companyInfo.CompanyAddr,
        phone: companyInfo.PrimaryPhone?.FreeFormNumber
      },
      profitAndLoss: pnl,
      synced: new Date().toISOString()
    });
  } catch (err) {
    console.error('QBO financials error:', err);
    if (err.status === 400 || err.status === 401) {
      return res.status(401).json({ error: 'QuickBooks reconnect required', connectUrl: '/api/qbo/connect' });
    }
    res.status(500).json({ error: 'Failed to fetch financial data' });
  }
});

// Connection status
router.get('/status', requireAuth, async (req, res) => {
  const companyId = req.user.companyId || req.user.id;
  const tokens = await getQBOTokens(companyId);
  if (!tokens) return res.json({ connected: false });
  const expiresAtMs = tokens.expiresAt ? Date.parse(tokens.expiresAt) : 0;
  const secondsUntilExpiry = expiresAtMs ? Math.max(0, Math.round((expiresAtMs - Date.now()) / 1000)) : null;
  res.json({
    connected: true,
    realmId: tokens.realmId || null,
    lastSync: tokens.updatedAt || null,
    expiresAt: tokens.expiresAt || null,
    secondsUntilExpiry,
    needsRefresh: secondsUntilExpiry !== null && secondsUntilExpiry < 300
  });
});

module.exports = router;
