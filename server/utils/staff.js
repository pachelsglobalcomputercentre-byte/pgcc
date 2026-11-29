const User = require('../models/User');
const Course = require('../models/Course');

/* Tutors (role "instructor") only work on the courses an admin assigned
   to them. Admins can work on everything. */

/** Course titles this tutor teaches ([] for anyone else). Read fresh from
    the database, so a change by the admin applies immediately. */
async function assignedCourseTitles(userId) {
  const user = await User.findById(userId).select('assignedCourses role');
  return user && user.role === 'instructor' ? (user.assignedCourses || []) : [];
}

/** True if this logged-in user may manage the course with this title. */
async function canManageCourse(reqUser, courseTitle) {
  if (!reqUser) return false;
  if (reqUser.role === 'admin') return true;
  if (reqUser.role !== 'instructor') return false;
  return (await assignedCourseTitles(reqUser.uid)).includes(courseTitle);
}

/** Express middleware for /courses/:id/... routes: admin, or the tutor of that course. */
async function requireCourseStaff(req, res, next) {
  if (req.user?.role === 'admin') return next();
  if (req.user?.role !== 'instructor') return res.status(403).json({ error: 'Only admin or tutor accounts can do this.' });
  const course = await Course.findById(req.params.id).select('title');
  if (!course) return res.status(404).json({ error: 'Course not found.' });
  if (!(await canManageCourse(req.user, course.title))) return res.status(403).json({ error: 'You are not assigned to this course.' });
  next();
}

/** Who made a change, for "awaiting approval" notes. */
function editorStamp(reqUser) {
  return { name: reqUser?.name || 'Unknown', role: reqUser?.role || '', at: new Date() };
}

module.exports = { assignedCourseTitles, canManageCourse, requireCourseStaff, editorStamp };
