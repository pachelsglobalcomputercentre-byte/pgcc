const User = require('../models/User');

/* The school's test student account (made by the admin in Settings).
   It can open every course, but is never counted or listed as a student:
   not in the admin's numbers or lists, not in a tutor's class, not in
   exam results or assignment marking, not in the website's figures. */

/** Add to a User or Application filter to leave the test account out. */
const NOT_TEST = { isTest: { $ne: true } };

let cache = null, cachedAt = 0;
/** The test account's user and application ids, for filtering exam attempts, submissions, etc. */
async function testIds() {
  if (cache && Date.now() - cachedAt < 60 * 1000) return cache;
  const users = await User.find({ isTest: true }).select('_id applicationId');
  cache = { userIds: users.map(u => u._id), appIds: users.map(u => u.applicationId).filter(Boolean) };
  cachedAt = Date.now();
  return cache;
}
/** Call after the test account is made or removed. */
function forgetTestIds() { cache = null; }

/** Filter part that leaves out records made by the test account. */
async function notByTest(field = 'userId') {
  const ids = await testIds();
  return { [field]: { $nin: field === 'applicationId' ? ids.appIds : ids.userIds } };
}

module.exports = { NOT_TEST, testIds, forgetTestIds, notByTest };
