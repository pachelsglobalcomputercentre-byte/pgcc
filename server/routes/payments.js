const express = require('express');
const Application = require('../models/Application');
const Payment = require('../models/Payment');
const { sendCredentialsEmail } = require('../utils/mailer');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

/* Online payment is only accepted with LIVE Flutterwave keys. With test
   keys (FLWSECK_TEST-...) or no key at all, Flutterwave's checkout still
   opens and test cards "succeed" — but no real money moves. Enrolling a
   student on that would be a fake success, so /verify declines instead.
   Set FLUTTERWAVE_ALLOW_TEST=true only while deliberately testing the
   full flow with test cards (never on the live site). */
function onlinePaymentsEnabled() {
  const key = process.env.FLUTTERWAVE_SECRET_KEY || '';
  if (!key) return false;
  if (/TEST/i.test(key)) return process.env.FLUTTERWAVE_ALLOW_TEST === 'true';
  return true;
}

const DECLINED_MESSAGE = 'Online payment is not available yet, so this payment was declined and your enrollment has not been completed. Please pay at the PGCC Institute office or contact us — the school will confirm your payment and activate your portal.';

/* GET /api/payments/status — public. Lets the payment page know whether
   online payment is live. */
router.get('/status', (req, res) => {
  res.json({ online: onlinePaymentsEnabled() });
});

/* GET /api/payments — admin only, full payment log */
router.get('/', requireAuth, requireRole('admin'), async (req, res) => {
  const payments = await Payment.find().sort({ date: -1 });
  res.json(payments);
});

/* POST /api/payments/verify — called by payment.html after Flutterwave's
   checkout reports success client-side. That report alone is NOT trusted —
   this re-checks the transaction directly with Flutterwave's own server
   using the secret key, which only this backend ever sees. */
router.post('/verify', async (req, res) => {
  const { transactionId, applicationId } = req.body;
  if (!transactionId || !applicationId) {
    return res.status(400).json({ error: 'transactionId and applicationId are required.' });
  }

  if (!onlinePaymentsEnabled()) {
    console.warn(`Declined payment verification for application ${applicationId}: Flutterwave live keys are not configured.`);
    return res.status(503).json({ declined: true, error: DECLINED_MESSAGE });
  }

  try {
    const application = await Application.findById(applicationId);
    if (!application) return res.status(404).json({ error: 'Application not found.' });
    if (application.status === 'enrolled') {
      return res.status(409).json({ error: 'This application has already been paid for. Please log in to your Student Portal.' });
    }
    if (application.status !== 'approved') {
      return res.status(400).json({ error: 'This application has not been approved for payment.' });
    }

    // The same Flutterwave transaction can't be used to enroll twice.
    const reused = await Payment.findOne({ method: 'flutterwave', transactionRef: String(transactionId) });
    if (reused) return res.status(409).json({ error: 'This transaction has already been used.' });

    const verifyRes = await fetch(`https://api.flutterwave.com/v3/transactions/${encodeURIComponent(transactionId)}/verify`, {
      headers: { Authorization: `Bearer ${process.env.FLUTTERWAVE_SECRET_KEY}` }
    });
    const verifyJson = await verifyRes.json();
    const tx = verifyJson.data || {};

    if (verifyJson.status !== 'success' || tx.status !== 'successful') {
      return res.status(402).json({ declined: true, error: 'Payment could not be verified, so it was declined. If you were charged, contact the school with your transaction ID.' });
    }

    // The transaction must be for THIS application and the right amount —
    // otherwise a cheap, unrelated successful transaction could be replayed here.
    const expectedRefPrefix = `PGCC-${applicationId}-`;
    if (!String(tx.tx_ref || '').startsWith(expectedRefPrefix)) {
      return res.status(400).json({ declined: true, error: 'This transaction does not belong to this application.' });
    }
    if (tx.currency !== 'NGN' || (application.courseCost && Number(tx.amount) < application.courseCost)) {
      return res.status(400).json({ declined: true, error: `Amount paid (${tx.currency} ${tx.amount}) does not match the course fee. Please contact the school with your transaction ID.` });
    }

    application.status = 'enrolled';
    application.paidAt = new Date();
    await application.save();

    await Payment.create({
      studentName: application.fullName,
      studentEmail: application.email,
      course: application.course,
      amount: tx.amount || 0,
      method: 'flutterwave',
      transactionRef: String(transactionId),
      applicationId: application._id
    });

    try {
      await sendCredentialsEmail(application);
    } catch (err) {
      console.error('Credentials email failed to send:', err.message);
    }

    res.json({ success: true, officialEmail: application.officialEmail, passkey: application.passkey });
  } catch (err) {
    console.error('Payment verification error:', err);
    res.status(500).json({ error: 'Payment verification failed. Please contact the school with your transaction ID.' });
  }
});

module.exports = router;
module.exports.onlinePaymentsEnabled = onlinePaymentsEnabled;
