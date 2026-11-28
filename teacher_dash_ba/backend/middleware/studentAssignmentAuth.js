const jwt = require('jsonwebtoken');
const User = require('../models/User');

module.exports = async function studentAssignmentAuth(req, res, next) {
  const authorization = req.headers.authorization || '';
  const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  if (!token) {
    return res.status(401).json({ success: false, message: 'Student authentication is required' });
  }

  const secret = process.env.STUDENT_JWT_SECRET || process.env.JWT_SECRET;
  if (!secret) {
    return res.status(500).json({ success: false, message: 'Student JWT verification is not configured' });
  }

  let decoded;
  try {
    decoded = jwt.verify(token, secret);
  } catch (error) {
    return res.status(401).json({ success: false, message: 'Invalid student authentication token' });
  }
  if (decoded.role !== 'student' || !decoded.id) {
    return res.status(403).json({ success: false, message: 'Only enrolled students can access assignments' });
  }

  try {
    const student = await User.findById(decoded.id).select('_id email fullName name role isActive');
    if (!student || student.role !== 'student' || !student.isActive) {
      return res.status(401).json({ success: false, message: 'Student account is unavailable' });
    }
    req.assignmentStudent = student;
    next();
  } catch (error) {
    next(error);
  }
};
