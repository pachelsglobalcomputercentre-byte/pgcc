const nodemailer = require('nodemailer');

/* Email delivery.
   Render's free tier blocks outbound SMTP (ports 25/465/587) since Sept 2025,
   so Gmail SMTP can't work there. When BREVO_API_KEY is set we send over
   HTTPS through Brevo's API instead (port 443, never blocked). With no
   BREVO_API_KEY (e.g. running locally) it falls back to Gmail SMTP exactly
   as before. */
let smtpTransporter = null;
function getSmtpTransporter() {
  if (!smtpTransporter) {
    smtpTransporter = nodemailer.createTransport({
      service: 'gmail',
      auth: { user: process.env.GMAIL_EMAIL, pass: process.env.GMAIL_APP_PASSWORD }
    });
  }
  return smtpTransporter;
}

async function deliver({ to, subject, html, replyTo, attachments }) {
  // attachments: [{ name, url }] — files are fetched by the email service from their (Cloudinary) URL
  const senderEmail = process.env.BREVO_SENDER_EMAIL || process.env.GMAIL_EMAIL;

  if (process.env.BREVO_API_KEY) {
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': process.env.BREVO_API_KEY, 'Content-Type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ sender: { name: SCHOOL_NAME, email: senderEmail }, to: [{ email: to }], subject, htmlContent: html, ...(replyTo ? { replyTo: { email: replyTo } } : {}), ...(attachments?.length ? { attachment: attachments.map(a => ({ url: a.url, name: a.name })) } : {}) }),
      signal: AbortSignal.timeout(15000)
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`Brevo rejected the email (${res.status}): ${detail.slice(0, 300)}`);
    }
    return res.json();
  }

  return getSmtpTransporter().sendMail({ from: `"${SCHOOL_NAME}" <${senderEmail}>`, to, subject, html, ...(replyTo ? { replyTo } : {}), ...(attachments?.length ? { attachments: attachments.map(a => ({ filename: a.name, path: a.url })) } : {}) });
}

const SCHOOL_NAME = 'PGCC Institute';

async function sendApplicationReceivedEmail(application) {
  return deliver({
    to: application.email,
    subject: 'Your PGCC Institute Application Has Been Received',
    html: `
      <p>Dear ${application.fullName},</p>
      <p>Thank you for applying to <b>${application.course}</b> at ${SCHOOL_NAME}.</p>
      <p>Your application has been received and is currently under review. You'll hear back from us within <b>24 hours</b> with a decision.</p>
      <p>No action is needed from you right now — just keep an eye on this inbox.</p>
      <p>— ${SCHOOL_NAME}</p>
    `
  });
}

async function sendApprovalEmail(application) {
  const paymentLink = `${process.env.SITE_URL}/payment.html?applicationId=${application._id}`;
  return deliver({
    to: application.email,
    subject: 'Your PGCC Institute Application Has Been Approved',
    html: `
      <p>Dear ${application.fullName},</p>
      <p>Congratulations — your application for <b>${application.course}</b> has been approved.</p>
      <p>The final step is payment. Click below to complete your enrollment:</p>
      <p><a href="${paymentLink}" style="background:#17a34a;color:#fff;padding:12px 22px;border-radius:999px;text-decoration:none;">Complete Payment</a></p>
      <p>Once payment is confirmed, your Student Portal login details will be sent to this email.</p>
      <p>— ${SCHOOL_NAME}</p>
    `
  });
}

async function sendCredentialsEmail(application) {
  return deliver({
    to: application.email,
    subject: 'Welcome to PGCC Institute — Your Login Details',
    html: `
      <p>Congratulations, ${application.fullName}!</p>
      <p>Your payment has been received and your Student Portal account is ready.</p>
      <p><b>Login Email:</b> ${application.officialEmail}<br>
      <b>Passkey:</b> ${application.passkey}</p>
      <p style="color:#a3382a;"><b>Do not share this with anyone.</b></p>
      <p><a href="${process.env.SITE_URL}/login.html?role=student">Log in to your Student Portal</a></p>
    `
  });
}

async function sendTwoFactorCode(toEmail, code) {
  return deliver({
    to: toEmail,
    subject: `Your PGCC Institute verification code: ${code}`,
    html: `<p>Your admin login verification code is:</p><h2 style="letter-spacing:4px;">${code}</h2><p>This code expires in 10 minutes. If you didn't request this, ignore this email.</p>`
  });
}

async function sendBroadcastEmail(toEmail, subject, bodyHtml) {
  return deliver({
    to: toEmail,
    subject,
    html: `${bodyHtml}<p style="margin-top:24px;color:#8a8a8a;font-size:12px;">— ${SCHOOL_NAME}</p>`
  });
}

// Visitor-typed text going into an HTML email must be escaped, or someone
// could inject links/markup into the school's inbox.
function esc(s) {
  return String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const SCHOOL_INBOX_DEFAULT = 'pachelsglobalcomputercentre@gmail.com';
function schoolInbox() {
  return process.env.ADMIN_NOTIFY_EMAIL || SCHOOL_INBOX_DEFAULT;
}

// Uploaded file paths are full https URLs on Cloudinary; locally they're
// "/uploads/..." on this server, which an email can't link to usefully.
function absoluteFileUrl(u) {
  if (!u) return '';
  if (/^https?:\/\//.test(u)) return u;
  return (process.env.PUBLIC_API_URL || `http://localhost:${process.env.PORT || 5000}`) + u;
}

function extOf(name, url) {
  const m = String(name || url || '').match(/\.([a-z0-9]{2,5})(?:$|\?)/i);
  return m ? m[1].toLowerCase() : '';
}

/* New Careers application → the school's inbox, with the passport, CV and
   letter attached (and linked, in case an attachment can't be fetched). */
async function sendJobApplicationNotification(a) {
  const isIt = a.applicantType === 'it';
  const safe = (n) => String(n || '').replace(/[^a-zA-Z0-9 ._-]/g, '').trim().replace(/\s+/g, '_') || 'Applicant';
  const who = safe(a.fullName);
  const files = [
    { label: 'Passport photograph', url: absoluteFileUrl(a.passportUrl), name: `${who}_passport.${extOf('', a.passportUrl) || 'jpg'}` },
    { label: 'CV', url: absoluteFileUrl(a.cvUrl), name: `${who}_CV.${extOf(a.cvName, a.cvUrl) || 'pdf'}` },
    ...(a.letterUrl ? [{ label: 'Application letter', url: absoluteFileUrl(a.letterUrl), name: `${who}_application_letter.${extOf(a.letterName, a.letterUrl) || 'pdf'}` }] : [])
  ];
  const row = (k, v) => `<tr><td style="padding:4px 12px 4px 0;color:#666;vertical-align:top;">${k}</td><td style="padding:4px 0;"><b>${esc(v) || '—'}</b></td></tr>`;
  const html = `
    <p><b>New ${isIt ? 'IT / SIWES placement' : 'job'} application from the PGCC website</b></p>
    <p style="font-size:16px;margin:0 0 12px;">Position: <b>${esc(a.positionTitle)}</b></p>
    ${/^https?:/.test(files[0].url) ? `<p><img src="${esc(files[0].url)}" alt="Passport" style="width:120px;height:140px;object-fit:cover;border-radius:6px;border:1px solid #ddd;"></p>` : ''}
    <table style="border-collapse:collapse;font-size:14px;">
      ${a.surname ? row('First name', a.firstName) + row('Middle name', a.middleName) + row('Surname', a.surname) : row('Full name', a.fullName)}${row('Email', a.email)}${row('Phone', a.phone)}
      ${row('Gender', a.gender)}${row('Date of birth', a.dob)}${row('State of origin', a.stateOfOrigin)}${row('Address', a.address)}
      ${isIt
        ? row('Institution', a.institution) + row('Course of study', a.courseOfStudy) + row('Level', a.level) + row('IT duration', a.itDuration) + row('Preferred start', a.startDate)
        : row('Highest qualification', a.qualification) + row('Years of experience', a.yearsExperience)}
    </table>
    <p style="margin-top:16px;"><b>Documents</b> (also attached to this email):</p>
    <ul>${files.map(f => `<li><a href="${esc(f.url)}">${esc(f.label)}</a></li>`).join('')}</ul>
    ${a.letterText ? `<p><b>Application letter</b> (typed):</p><div style="white-space:pre-wrap;border-left:3px solid #1f7a45;padding-left:12px;">${esc(a.letterText)}</div>` : ''}
    <p style="color:#777;font-size:12px;">Reply to this email to contact the applicant. Manage all applications in the Admin Portal → Careers.</p>`;
  const subject = `New ${isIt ? 'IT placement' : 'job'} application: ${a.positionTitle} — ${a.fullName}`.slice(0, 180);
  const attachable = files.filter(f => /^https:\/\//.test(f.url));
  try {
    return await deliver({ to: schoolInbox(), replyTo: a.email, subject, html, attachments: attachable });
  } catch (err) {
    if (!attachable.length) throw err;
    // If the email service couldn't fetch an attachment, still deliver the
    // email — the links above point to the same files.
    console.warn('Sending with attachments failed, retrying with links only:', err.message);
    return deliver({ to: schoolInbox(), replyTo: a.email, subject, html });
  }
}

/* Short confirmation to the applicant. */
async function sendJobApplicationReceived(a) {
  return deliver({
    to: a.email,
    replyTo: schoolInbox(),
    subject: `We received your application — ${SCHOOL_NAME}`,
    html: `
      <p>Dear ${esc(a.fullName)},</p>
      <p>Thank you for applying for <b>${esc(a.positionTitle)}</b> at ${SCHOOL_NAME}. Your application and documents have been received.</p>
      <p>Our team will review it and contact you by email or phone if you are shortlisted.</p>
      <p>— ${SCHOOL_NAME}</p>`
  });
}

/* New Contact-page message → the school's inbox. Reply-To is the visitor,
   so pressing "Reply" in Gmail answers them directly. */
async function sendContactNotification(msg) {
  return deliver({
    to: schoolInbox(),
    replyTo: msg.email,
    subject: `New contact message: ${msg.subject} — ${msg.name}`.slice(0, 180),
    html: `
      <p><b>New message from the PGCC website contact form</b></p>
      <p><b>Name:</b> ${esc(msg.name)}<br>
         <b>Email:</b> ${esc(msg.email)}<br>
         <b>Phone:</b> ${esc(msg.phone) || '—'}<br>
         <b>Subject:</b> ${esc(msg.subject)}</p>
      <p style="white-space:pre-wrap;border-left:3px solid #1f7a45;padding-left:12px;">${esc(msg.message)}</p>
      <p style="color:#777;font-size:12px;">Reply to this email to answer them, or use Messages in the Admin Portal.</p>
    `
  });
}

/* Admin's reply from the dashboard → the visitor. */
async function sendContactReply(msg, replyText) {
  return deliver({
    to: msg.email,
    replyTo: schoolInbox(),
    subject: `Re: ${msg.subject} — ${SCHOOL_NAME}`,
    html: `
      <p>Dear ${esc(msg.name)},</p>
      <p style="white-space:pre-wrap;">${esc(replyText)}</p>
      <p>— ${SCHOOL_NAME}</p>
      <hr style="border:none;border-top:1px solid #ddd;margin:20px 0;">
      <p style="color:#777;font-size:12px;">You wrote:</p>
      <p style="color:#777;font-size:12px;white-space:pre-wrap;">${esc(msg.message)}</p>
    `
  });
}

module.exports = { sendApplicationReceivedEmail, sendApprovalEmail, sendCredentialsEmail, sendTwoFactorCode, sendBroadcastEmail, sendContactNotification, sendContactReply, sendJobApplicationNotification, sendJobApplicationReceived };
