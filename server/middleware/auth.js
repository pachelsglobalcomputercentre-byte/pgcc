const jwt = require('jsonwebtoken');
const User = require('../models/User');

/** Requires a valid login token. Attaches { uid, role, name } to req.user.
    Also checks the account still exists and isn't paused, so deleting or
    pausing someone (e.g. a tutor) takes effect immediately, not only when
    their 12-hour login token runs out. */
async function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Not logged in.' });

  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch (err) {
    return res.status(401).json({ error: 'Session expired or invalid — please log in again.' });
  }
  const account = await User.findById(decoded.uid).select('status role').lean();
  if (!account) return res.status(401).json({ error: 'This account no longer exists.' });
  if (account.status === 'suspended') return res.status(401).json({ error: 'Your account has been paused. Please contact the school admin.' });
  req.user = { ...decoded, role: account.role };
  next();
}

/** Use after requireAuth. Blocks anyone whose role doesn't match.
    Accepts one role ('admin') or several (['admin', 'instructor']). */
function requireRole(role) {
  const allowed = Array.isArray(role) ? role : [role];
  return (req, res, next) => {
    if (!allowed.includes(req.user?.role)) {
      return res.status(403).json({ error: `Only ${allowed.join(' or ')} accounts can do this.` });
    }
    next();
  };
}

module.exports = { requireAuth, requireRole };
