const API = 'https://api.resend.com/emails';
async function sendRaw({ to, subject, html, text }) {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM || 'Advanced Training HVACR <no-reply@advancedtraininghvacr.com>';
  if (!key) { console.log(JSON.stringify({ severity: 'INFO', message: 'email skipped (no RESEND_API_KEY)', to, subject })); return { skipped: true }; }
  try {
    const res = await fetch(API, { method: 'POST', headers: { 'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json' }, body: JSON.stringify({ from, to: Array.isArray(to) ? to : [to], subject, html, text }) });
    const body = await res.json();
    if (!res.ok) { console.error('Resend error', body); return { error: body }; }
    return { id: body.id };
  } catch (e) { console.error('Email send failed', e.message); return { error: e.message }; }
}
function layout({ heading, body, cta }) {
  const ctaHtml = cta ? `<p style="margin:24px 0"><a href="${cta.url}" style="background:#f97316;color:#fff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:600">${cta.label}</a></p>` : '';
  return `<div style="font-family:-apple-system,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#1f2937"><h1 style="color:#0f172a">${heading}</h1><div>${body}</div>${ctaHtml}<hr style="border:none;border-top:1px solid #e5e7eb;margin:28px 0"><p style="color:#64748b;font-size:13px">Advanced Training HVACR - Torus LLC</p></div>`;
}
async function notifyMentorRequest({ mentorEmail, apprenticeEmail, dashboardUrl }) {
  return sendRaw({ to: mentorEmail, subject: `New apprentice request from ${apprenticeEmail}`,
    html: layout({ heading: 'New apprentice request', body: `<p><strong>${apprenticeEmail}</strong> would like to join your roster.</p><p>Review in your mentor dashboard.</p>`, cta: { url: dashboardUrl, label: 'Open mentor dashboard' } }),
    text: `${apprenticeEmail} requested to join. Review: ${dashboardUrl}` });
}
async function notifyTrialEnding({ to, trialEnd, billingUrl }) {
  const when = trialEnd ? new Date(trialEnd).toLocaleDateString() : 'soon';
  return sendRaw({ to, subject: `Your trial ends ${when}`,
    html: layout({ heading: 'Your trial ends soon', body: `<p>Your 14-day free trial ends <strong>${when}</strong>. Cancel anytime via the billing portal.</p>`, cta: { url: billingUrl, label: 'Manage subscription' } }),
    text: `Trial ends ${when}. Manage: ${billingUrl}` });
}
async function welcomeEmail({ to, name, dashboardUrl }) {
  return sendRaw({ to, subject: 'Welcome to Advanced Training HVACR',
    html: layout({ heading: `Welcome${name ? ', ' + name : ''}`, body: `<p>Your account is set up. Jump in to track progress, log time, and chat with the AI tutor.</p>`, cta: { url: dashboardUrl, label: 'Go to dashboard' } }),
    text: `Welcome. Dashboard: ${dashboardUrl}` });
}
module.exports = { sendRaw, notifyMentorRequest, notifyTrialEnding, welcomeEmail, layout };
