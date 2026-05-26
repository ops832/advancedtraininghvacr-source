/**
 * Firestore Data Layer
 * Collections: users, progress, diagnoses, equipment, jobs, mentorships
 */
const { Firestore } = require('@google-cloud/firestore');
const db = new Firestore({ projectId: process.env.GCP_PROJECT_ID });

// ==================== USERS ====================

async function getUser(id) {
  const doc = await db.collection('users').doc(id).get();
  if (!doc.exists) return null;
  return { id: doc.id, ...doc.data() };
}

async function getUserByGoogleId(googleId) {
  const snap = await db.collection('users').where('googleId', '==', googleId).limit(1).get();
  if (snap.empty) return null;
  const doc = snap.docs[0];
  return { id: doc.id, ...doc.data() };
}

async function createOrUpdateUser(userData) {
  // Check if user already exists
  let existing = await getUserByGoogleId(userData.googleId);

  if (existing) {
    // Update last login and tokens
    await db.collection('users').doc(existing.id).update({
      lastLogin: userData.lastLogin,
      googleAccessToken: userData.googleAccessToken,
      ...(userData.googleRefreshToken && { googleRefreshToken: userData.googleRefreshToken }),
      photo: userData.photo,
      displayName: userData.displayName
    });
    return { ...existing, ...userData, id: existing.id };
  }

  // Create new user
  const newUser = {
    ...userData,
    role: null,           // set during first login via role picker
    trade: 'hvacr',       // default
    year: 1,              // default apprentice year
    mentorId: null,
    companyId: null,
    onboardingComplete: false,
    createdAt: new Date().toISOString(),
    settings: {
      notifications: true,
      darkMode: false,
      emailDigest: 'weekly'
    }
  };

  const ref = await db.collection('users').add(newUser);
  return { id: ref.id, ...newUser };
}

async function updateUserRole(userId, role) {
  await db.collection('users').doc(userId).update({ role });
}

async function updateUserProfile(userId, updates) {
  const allowed = ['trade', 'year', 'phone', 'address', 'employer', 'settings', 'role', 'onboardingComplete', 'firstName', 'lastName'];
  const filtered = {};
  for (const key of allowed) {
    if (updates[key] !== undefined) filtered[key] = updates[key];
  }
  await db.collection('users').doc(userId).update(filtered);
  return getUser(userId);
}

async function listUsers(filters = {}) {
  let query = db.collection('users');
  if (filters.role) query = query.where('role', '==', filters.role);
  if (filters.mentorId) query = query.where('mentorId', '==', filters.mentorId);
  if (filters.companyId) query = query.where('companyId', '==', filters.companyId);
  const snap = await query.orderBy('createdAt', 'desc').limit(filters.limit || 100).get();
  return snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
}

// ==================== PROGRESS ====================

async function getProgress(userId) {
  const doc = await db.collection('users').doc(userId).collection('progress').doc('main').get();
  if (!doc.exists) {
    // Initialize default progress
    const defaults = {
      userId,
      aiSessions: 0,
      diagnosesCompleted: 0,
      accuracyRate: 0,
      trainingHours: 0,
      skills: {
        refrigerationTheory: 0,
        electricalFundamentals: 0,
        systemDiagnosis: 0,
        safetyCodes: 0,
        toolProficiency: 0,
        customerCommunication: 0
      },
      curriculum: {
        refrigerationFundamentals: 0,
        basicElectricalTheory: 0,
        safetyEpa608: 0,
        toolMasteryBrazing: 0,
        residentialSystems: 0
      },
      mentorSignOffs: [],
      updatedAt: new Date().toISOString()
    };
    await db.collection('users').doc(userId).collection('progress').doc('main').set(defaults);
    return defaults;
  }
  return { id: doc.id, ...doc.data() };
}

async function updateProgress(userId, updates) {
  updates.updatedAt = new Date().toISOString();
  await db.collection('users').doc(userId).collection('progress').doc('main').update(updates);
  return getProgress(userId);
}

async function incrementStat(userId, field, amount = 1) {
  const { FieldValue } = require('@google-cloud/firestore');
  await db.collection('users').doc(userId).collection('progress').doc('main').update({
    [field]: FieldValue.increment(amount),
    updatedAt: new Date().toISOString()
  });
}

// ==================== DIAGNOSES ====================

async function saveDiagnosis(userId, diagnosis) {
  const entry = {
    userId,
    system: diagnosis.system,
    symptoms: diagnosis.symptoms || [],
    steps: diagnosis.steps || [],
    result: diagnosis.result,         // 'correct' | 'partial' | 'missed'
    score: diagnosis.score || 0,
    aiGuidance: diagnosis.aiGuidance || '',
    mentorReview: null,               // filled in by journeyman
    imageUrl: diagnosis.imageUrl || null,
    createdAt: new Date().toISOString()
  };
  const ref = await db.collection('users').doc(entry.userId).collection('diagnoses').add(entry);

  // Increment stats
  await incrementStat(userId, 'diagnosesCompleted');

  return { id: ref.id, ...entry };
}

async function getDiagnoses(userId, limit = 20) {
  const snap = await db.collection('users').doc(userId).collection('diagnoses')
    .orderBy('createdAt', 'desc')
    .limit(limit)
    .get();
  return snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
}

async function getPendingReviews(mentorId) {
  // Get all apprentices assigned to this mentor
  const apprentices = await listUsers({ mentorId, role: 'apprentice' });
  const apprenticeIds = apprentices.map(a => a.id);
  if (apprenticeIds.length === 0) return [];

  // Firestore 'in' queries limited to 30 items
  const batches = [];
  for (let i = 0; i < apprenticeIds.length; i += 30) {
    const batch = apprenticeIds.slice(i, i + 30);
    const snap = await db.collectionGroup('diagnoses')
      .where('userId', 'in', batch)
      .where('mentorReview', '==', null)
      .orderBy('createdAt', 'desc')
      .get();
    batches.push(...snap.docs.map(doc => ({ id: doc.id, ...doc.data() })));
  }
  return batches;
}

async function submitReview(diagnosisId, review) {
  const snap = await db.collectionGroup('diagnoses').get();
  const match = snap.docs.find(d => d.id === diagnosisId);
  if (!match) throw new Error('Diagnosis not found');
  await match.ref.update({
    mentorReview: {
      reviewerId: review.reviewerId,
      approved: review.approved,
      feedback: review.feedback || '',
      reviewedAt: new Date().toISOString()
    }
  });
}

// ==================== EQUIPMENT ====================

async function getEquipment(companyId) {
  const snap = await db.collection('equipment')
    .where('companyId', '==', companyId)
    .orderBy('name')
    .get();
  return snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
}

async function addEquipment(item) {
  const entry = {
    companyId: item.companyId,
    name: item.name,
    type: item.type,           // 'HVAC' | 'Plumbing' | 'Electrical' | 'Welding'
    model: item.model || '',
    serial: item.serial || '',
    location: item.location || '',
    condition: item.condition || 'Good',
    qboItemId: item.qboItemId || null,
    assignedTo: item.assignedTo || null,
    purchaseDate: item.purchaseDate || null,
    value: item.value || 0,
    createdAt: new Date().toISOString()
  };
  const ref = await db.collection('equipment').add(entry);
  return { id: ref.id, ...entry };
}

async function updateEquipmentCondition(equipmentId, condition, reportedBy) {
  await db.collection('equipment').doc(equipmentId).update({
    condition,
    lastConditionReport: {
      reportedBy,
      condition,
      reportedAt: new Date().toISOString()
    }
  });
}

// ==================== JOBS ====================

async function getJobs(userId, role) {
  let query = db.collection('jobs');
  if (role === 'apprentice') {
    query = query.where('apprenticeId', '==', userId);
  } else if (role === 'journeyman') {
    query = query.where('journeymanId', '==', userId);
  }
  const snap = await query.orderBy('createdAt', 'desc').limit(50).get();
  return snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
}

async function createJob(job) {
  const entry = {
    title: job.title,
    customerName: job.customerName,
    customerContact: job.customerContact || '',
    address: job.address || '',
    system: job.system,
    status: 'active',           // 'active' | 'completed' | 'on-hold'
    journeymanId: job.journeymanId,
    apprenticeId: job.apprenticeId || null,
    notes: job.notes || '',
    createdAt: new Date().toISOString()
  };
  const ref = await db.collection('jobs').add(entry);
  return { id: ref.id, ...entry };
}

// ==================== MENTORSHIPS ====================

async function getMentorship(apprenticeId) {
  const snap = await db.collection('mentorships')
    .where('apprenticeId', '==', apprenticeId)
    .where('active', '==', true)
    .limit(1)
    .get();
  if (snap.empty) return null;
  const doc = snap.docs[0];
  return { id: doc.id, ...doc.data() };
}

async function getMeetingHistory(mentorshipId, limit = 10) {
  const snap = await db.collection('mentorships').doc(mentorshipId)
    .collection('meetings')
    .orderBy('date', 'desc')
    .limit(limit)
    .get();
  return snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
}

// ==================== CHAT HISTORY ====================

async function saveChatMessage(userId, message) {
  const entry = {
    userId,
    role: message.role,       // 'user' | 'assistant'
    content: message.content,
    trade: message.trade || 'hvacr',
    createdAt: new Date().toISOString()
  };
  await db.collection('users').doc(entry.userId).collection('chat_history').add(entry);
}

async function getChatHistory(userId, limit = 50) {
  const snap = await db.collection('users').doc(userId).collection('chat_history')
    .orderBy('createdAt', 'desc')
    .limit(limit)
    .get();
  return snap.docs.map(doc => ({ id: doc.id, ...doc.data() })).reverse();
}


// =================== PHASE2: NEW SUBCOLLECTION HELPERS ===================

async function addNote(userId, note) {
  const entry = { ...note, createdAt: new Date().toISOString() };
  const ref = await db.collection('users').doc(userId).collection('notes').add(entry);
  return { id: ref.id, ...entry };
}
async function listNotes(userId, limit = 100) {
  const snap = await db.collection('users').doc(userId).collection('notes')
    .orderBy('createdAt', 'desc').limit(limit).get();
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}
async function deleteNote(userId, noteId) {
  await db.collection('users').doc(userId).collection('notes').doc(noteId).delete();
  return { id: noteId, deleted: true };
}

async function saveStudyPlan(userId, plan) {
  const entry = { ...plan, createdAt: new Date().toISOString() };
  const ref = await db.collection('users').doc(userId).collection('study_plans').add(entry);
  return { id: ref.id, ...entry };
}
async function listStudyPlans(userId, limit = 50) {
  const snap = await db.collection('users').doc(userId).collection('study_plans')
    .orderBy('createdAt', 'desc').limit(limit).get();
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

async function saveCertificate(userId, cert) {
  const entry = { ...cert, issuedAt: cert.issuedAt || new Date().toISOString() };
  const ref = await db.collection('users').doc(userId).collection('certificates').add(entry);
  return { id: ref.id, ...entry };
}
async function listCertificates(userId) {
  const snap = await db.collection('users').doc(userId).collection('certificates')
    .orderBy('issuedAt', 'desc').get();
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

async function logTime(userId, log) {
  const entry = {
    hours: Number(log.hours) || 0,
    note: log.note || '',
    category: log.category || 'work',
    loggedAt: log.loggedAt || new Date().toISOString(),
    createdAt: new Date().toISOString()
  };
  const ref = await db.collection('users').doc(userId).collection('time_logs').add(entry);
  return { id: ref.id, ...entry };
}
async function listTimeLogs(userId, limit = 100) {
  const snap = await db.collection('users').doc(userId).collection('time_logs')
    .orderBy('loggedAt', 'desc').limit(limit).get();
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

async function saveVisualDiagnosis(userId, diagnosis) {
  const entry = { ...diagnosis, createdAt: new Date().toISOString() };
  const ref = await db.collection('users').doc(userId).collection('visual_diagnoses').add(entry);
  return { id: ref.id, ...entry };
}
async function listVisualDiagnoses(userId, limit = 20) {
  const snap = await db.collection('users').doc(userId).collection('visual_diagnoses')
    .orderBy('createdAt', 'desc').limit(limit).get();
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

// PHASE2_APPLIED


// =================== PHASE4_INVITES ===================

const crypto = require('crypto');

async function createInvite(mentorId, opts = {}) {
  const token = crypto.randomBytes(18).toString('base64url');
  const entry = {
    token, mentorId,
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
    note: opts.note || '', used: false, usedByUserId: null, usedAt: null
  };
  await db.collection('invites').doc(token).set(entry);
  return entry;
}
async function getInvite(token) {
  const snap = await db.collection('invites').doc(token).get();
  return snap.exists ? snap.data() : null;
}
async function consumeInvite(token, userId) {
  await db.collection('invites').doc(token).update({
    used: true, usedByUserId: userId, usedAt: new Date().toISOString()
  });
}
async function listMyInvites(mentorId) {
  const snap = await db.collection('invites').where('mentorId', '==', mentorId).orderBy('createdAt', 'desc').limit(50).get();
  return snap.docs.map(d => d.data());
}
async function createMentorRequest(apprenticeId, apprenticeEmail, mentorEmail) {
  const mentorSnap = await db.collection('users').where('email', '==', mentorEmail).limit(1).get();
  if (mentorSnap.empty) {
    const err = new Error('No journeyman account found for that email. Ask them to sign up first.');
    err.status = 404; throw err;
  }
  const mentorDoc = mentorSnap.docs[0];
  const mentor = mentorDoc.data();
  if (mentor.role !== 'journeyman' && mentor.role !== 'admin') {
    const err = new Error('That account exists but is not a journeyman.');
    err.status = 400; throw err;
  }
  const entry = {
    apprenticeId, apprenticeEmail,
    mentorId: mentorDoc.id, mentorEmail,
    status: 'pending',
    createdAt: new Date().toISOString(),
    respondedAt: null
  };
  const ref = await db.collection('mentor_requests').add(entry);
  return { id: ref.id, ...entry };
}
async function listMentorRequestsInbox(mentorId) {
  const snap = await db.collection('mentor_requests').where('mentorId', '==', mentorId).where('status', '==', 'pending').orderBy('createdAt', 'desc').get();
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}
async function listMentorRequestsOutbox(apprenticeId) {
  const snap = await db.collection('mentor_requests').where('apprenticeId', '==', apprenticeId).orderBy('createdAt', 'desc').limit(20).get();
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}
async function respondToMentorRequest(requestId, mentorId, approve) {
  const ref = db.collection('mentor_requests').doc(requestId);
  const snap = await ref.get();
  if (!snap.exists) throw Object.assign(new Error('Request not found'), { status: 404 });
  const req = snap.data();
  if (req.mentorId !== mentorId) throw Object.assign(new Error('Not your request'), { status: 403 });
  const status = approve ? 'accepted' : 'declined';
  await ref.update({ status, respondedAt: new Date().toISOString() });
  if (approve) {
    await db.collection('users').doc(req.apprenticeId).update({ mentorId });
  }
  return { id: requestId, status };
}
// PHASE4_INVITES end


// =================== PHASE7_LESSONS ===================

async function listLessons(filters = {}) {
  let q = db.collection('curriculum');
  if (filters.cert) q = q.where('cert', '==', filters.cert);
  if (filters.level) q = q.where('level', 'array-contains', filters.level);
  const snap = await q.orderBy('order').get();
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

async function getLesson(id) {
  const snap = await db.collection('curriculum').doc(id).get();
  return snap.exists ? { id: snap.id, ...snap.data() } : null;
}

async function saveLessonProgress(userId, lessonId, update) {
  const ref = db.collection('users').doc(userId).collection('lesson_progress').doc(lessonId);
  const entry = {
    lessonId,
    status: update.status || 'in_progress',
    percent: typeof update.percent === 'number' ? update.percent : null,
    score: typeof update.score === 'number' ? update.score : null,
    updatedAt: new Date().toISOString()
  };
  await ref.set(entry, { merge: true });
  return entry;
}

async function listLessonProgress(userId) {
  const snap = await db.collection('users').doc(userId).collection('lesson_progress').get();
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

// PHASE7_LESSONS end

// ==================== Vendors (rev 101) ====================

async function listVendors(category) {
  const q = category ? db.collection('vendors').where('category', '==', category) : db.collection('vendors');
  const snap = await q.get();
  return snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(v => v.active !== false);
}

async function createVendor(data) {
  const now = new Date().toISOString();
  const ref = await db.collection('vendors').add({ active: true, ...data, createdAt: now, updatedAt: now });
  const doc = await ref.get();
  return { id: ref.id, ...doc.data() };
}

async function updateVendor(id, updates) {
  await db.collection('vendors').doc(id).update({ ...updates, updatedAt: new Date().toISOString() });
  const doc = await db.collection('vendors').doc(id).get();
  return { id, ...doc.data() };
}

async function deleteVendor(id) {
  await db.collection('vendors').doc(id).delete();
}

async function seedVendorsIfEmpty(seeds) {
  const snap = await db.collection('vendors').limit(1).get();
  if (!snap.empty) return 0;
  const now = new Date().toISOString();
  const batch = db.batch();
  seeds.forEach(s => {
    const ref = db.collection('vendors').doc();
    batch.set(ref, { active: true, ...s, createdAt: now, updatedAt: now });
  });
  await batch.commit();
  return seeds.length;
}

// ==================== Pricing Templates (rev 101) ====================

async function listPricingTemplates(jobType) {
  let q = db.collection('pricingTemplates');
  if (jobType) q = q.where('jobType', '==', jobType);
  const snap = await q.get();
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

async function createPricingTemplate(data, createdBy) {
  const now = new Date().toISOString();
  const ref = await db.collection('pricingTemplates').add({ ...data, createdBy, createdAt: now, updatedAt: now });
  const doc = await ref.get();
  return { id: ref.id, ...doc.data() };
}

async function updatePricingTemplate(id, updates) {
  await db.collection('pricingTemplates').doc(id).update({ ...updates, updatedAt: new Date().toISOString() });
  const doc = await db.collection('pricingTemplates').doc(id).get();
  return { id, ...doc.data() };
}

async function deletePricingTemplate(id) {
  await db.collection('pricingTemplates').doc(id).delete();
}

async function seedPricingTemplatesIfEmpty(seeds, createdBy = 'system-seed') {
  const snap = await db.collection('pricingTemplates').limit(1).get();
  if (!snap.empty) return 0;
  const now = new Date().toISOString();
  const batch = db.batch();
  seeds.forEach(s => {
    const ref = db.collection('pricingTemplates').doc();
    batch.set(ref, { ...s, createdBy, createdAt: now, updatedAt: now });
  });
  await batch.commit();
  return seeds.length;
}

module.exports = {
  db,
  getUser,
  getUserByGoogleId,
  createOrUpdateUser,
  updateUserRole,
  updateUserProfile,
  listUsers,
  getProgress,
  updateProgress,
  incrementStat,
  saveDiagnosis,
  getDiagnoses,
  getPendingReviews,
  submitReview,
  getEquipment,
  addEquipment,
  updateEquipmentCondition,
  getJobs,
  createJob,
  getMentorship,
  getMeetingHistory,
  saveChatMessage,
  getChatHistory,
  addNote,
  listNotes,
  deleteNote,
  saveStudyPlan,
  listStudyPlans,
  saveCertificate,
  listCertificates,
  logTime,
  listTimeLogs,
  saveVisualDiagnosis,
  listVisualDiagnoses,
  createInvite,
  getInvite,
  consumeInvite,
  listMyInvites,
  createMentorRequest,
  listMentorRequestsInbox,
  listMentorRequestsOutbox,
  respondToMentorRequest,
  listLessons,
  getLesson,
  saveLessonProgress,
  listLessonProgress,
  listVendors,
  createVendor,
  updateVendor,
  deleteVendor,
  seedVendorsIfEmpty,
  listPricingTemplates,
  createPricingTemplate,
  updatePricingTemplate,
  deletePricingTemplate,
  seedPricingTemplatesIfEmpty
};
