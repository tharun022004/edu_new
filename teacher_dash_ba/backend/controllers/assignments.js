const fs = require('fs');
const path = require('path');
const Assignment = require('../models/Assignment');
const Class = require('../models/Class');
const Student = require('../models/Student');
const User = require('../models/User');
const {
  DEADLINE_MESSAGE,
  isDeadlinePassed,
  deriveStudentStatus
} = require('../utils/assignmentLifecycle');

const FINAL_STATUSES = ['submitted', 'graded'];
const ASSIGNMENT_FIELDS = [
  'title', 'description', 'topic', 'dueDate', 'totalPoints', 'totalMarks',
  'status', 'attachments', 'type', 'assignmentType', 'instructions',
  'questions', 'settings'
];

const idOf = value => value && (value._id || value).toString();
const emailOf = value => String(value || '').trim().toLowerCase();
const canonicalStatus = value => ({
  active: 'published',
  completed: 'closed',
  archived: 'closed'
}[value] || value);

function ownerQuery(userId) {
  return { $or: [{ teacherId: userId }, { teacher: userId }] };
}

async function findOwnedAssignment(id, userId) {
  return Assignment.findOne({ _id: id, ...ownerQuery(userId) });
}

function getAssignmentClassId(assignment) {
  return idOf(assignment.classId || assignment.class);
}

function submissionFor(assignment, student) {
  const studentId = idOf(student);
  const email = emailOf(student.email);
  return assignment.submissions.find(submission =>
    idOf(submission.student) === studentId ||
    (email && emailOf(submission.studentEmail) === email)
  );
}

async function getClassWithRoster(classId) {
  if (!classId) return null;
  return Class.findById(classId).populate('students', 'name email avatar');
}

async function assignmentStats(assignment, classItem, now = new Date()) {
  const roster = classItem?.students || [];
  const finalSubmissions = assignment.submissions.filter(sub => FINAL_STATUSES.includes(sub.status));
  const completedStudentIds = new Set(finalSubmissions.map(sub => idOf(sub.student)));
  const completedEmails = new Set(finalSubmissions.map(sub => emailOf(sub.studentEmail)).filter(Boolean));
  const hasFinalSubmission = student =>
    completedStudentIds.has(idOf(student)) || completedEmails.has(emailOf(student.email));
  const pendingCount = roster.filter(student => !hasFinalSubmission(student) && !isDeadlinePassed(assignment.dueDate, now)).length;
  const missingCount = roster.filter(student => !hasFinalSubmission(student) && isDeadlinePassed(assignment.dueDate, now)).length;
  return {
    totalStudents: roster.length,
    turnedIn: finalSubmissions.filter(sub => sub.status === 'submitted').length,
    graded: finalSubmissions.filter(sub => sub.status === 'graded').length,
    missing: missingCount,
    pending: pendingCount,
    totalSubmissions: finalSubmissions.length
  };
}

function assignmentToApi(assignment, classItem, stats) {
  const data = assignment.toObject ? assignment.toObject() : { ...assignment };
  data.submissions = undefined;
  data.classId = classItem || data.classId || data.class;
  data.class = data.classId;
  data.teacherId = data.teacherId || data.teacher;
  data.totalPoints = data.totalPoints !== undefined ? data.totalPoints : data.totalMarks;
  data.totalMarks = data.totalPoints;
  if (stats) data.rosterStats = stats;
  return data;
}

function assignmentToStudentApi(assignment, classItem) {
  const data = assignmentToApi(assignment, classItem);
  const publicClass = classItem && {
    _id: classItem._id,
    name: classItem.name,
    subject: classItem.subject,
    grade: classItem.grade
  };
  data.classId = publicClass;
  data.class = publicClass;
  data.questions = (data.questions || []).map(({ correctAnswer, ...question }) => question);
  data.stats = undefined;
  data.settings = undefined;
  return data;
}

async function resolveStudent(emailValue, authenticatedStudent) {
  const email = emailOf(authenticatedStudent?.email || emailValue);
  if (!email) return { error: 'Student email is required', status: 400 };
  if (authenticatedStudent && emailValue && emailOf(emailValue) !== email) {
    return { error: 'Student identity does not match the authenticated account', status: 403 };
  }
  const user = authenticatedStudent || await User.findOne({ email, role: 'student' }).select('_id email fullName name');
  if (!user) return { error: 'Student account not found', status: 404 };
  const student = await Student.findOne({ email }).select('_id email name avatar');
  if (!student) return { error: 'Student is not enrolled in this class', status: 403 };
  return { user, student };
}

async function resolveStudentAssignment(assignmentId, emailValue, authenticatedStudent) {
  const resolvedStudent = await resolveStudent(emailValue, authenticatedStudent);
  if (resolvedStudent.error) return resolvedStudent;
  const assignment = await Assignment.findById(assignmentId);
  if (!assignment) return { error: 'Assignment not found', status: 404 };
  const classItem = await getClassWithRoster(getAssignmentClassId(assignment));
  if (!classItem || !classItem.isActive) return { error: 'Class not found', status: 404 };
  const student = resolvedStudent.student;
  const enrolled = (classItem.students || []).some(item => idOf(item) === idOf(student));
  if (!enrolled) return { error: 'Student is not enrolled in this class', status: 403 };
  return { assignment, classItem, ...resolvedStudent };
}

function deadlinePassed(assignment, res) {
  if (isDeadlinePassed(assignment.dueDate)) {
    res.status(403).json({ success: false, message: DEADLINE_MESSAGE });
    return true;
  }
  return false;
}

function closedForSubmissions(assignment, res) {
  if (assignment.status !== 'published') {
    res.status(403).json({ success: false, message: 'This assignment is not accepting submissions.' });
    return true;
  }
  return false;
}

exports.getAssignments = async (req, res) => {
  try {
    const requestedStatus = canonicalStatus(req.query.status);
    const classId = req.query.classId || req.query.class;
    const conditions = [ownerQuery(req.user.id)];
    if (requestedStatus) {
      const statuses = requestedStatus === 'published'
        ? ['published', 'active']
        : requestedStatus === 'closed'
          ? ['closed', 'completed', 'archived']
          : [requestedStatus];
      conditions.push({ status: { $in: statuses } });
    }
    if (classId) conditions.push({ $or: [{ classId }, { class: classId }] });
    const query = { $and: conditions };
    const assignments = await Assignment.find(query).sort({ createdAt: -1 });
    const classIds = [...new Set(assignments.map(getAssignmentClassId).filter(Boolean))];
    const classes = await Class.find({ _id: { $in: classIds } }).populate('students', 'name email avatar');
    const classById = new Map(classes.map(classItem => [idOf(classItem), classItem]));
    const data = await Promise.all(assignments.map(async assignment => {
      const classItem = classById.get(getAssignmentClassId(assignment));
      const stats = await assignmentStats(assignment, classItem);
      return assignmentToApi(assignment, classItem, stats);
    }));
    res.status(200).json({ success: true, count: data.length, data });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Could not load assignments', error: error.message });
  }
};

exports.getAssignment = async (req, res) => {
  try {
    const assignment = await findOwnedAssignment(req.params.id, req.user.id);
    if (!assignment) return res.status(404).json({ success: false, message: 'Assignment not found' });
    const classItem = await getClassWithRoster(getAssignmentClassId(assignment));
    const stats = await assignmentStats(assignment, classItem);
    res.status(200).json({ success: true, data: assignmentToApi(assignment, classItem, stats) });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Could not load assignment', error: error.message });
  }
};

exports.createAssignment = async (req, res) => {
  try {
    const classId = req.body.classId || req.body.class;
    const classItem = await Class.findOne({ _id: classId, teacher: req.user.id });
    if (!classItem) return res.status(403).json({ success: false, message: 'Not authorized to create assignment for this class' });
    const totalPoints = req.body.totalPoints !== undefined ? req.body.totalPoints : req.body.totalMarks;
    const assignment = await Assignment.create({
      ...req.body,
      classId,
      teacherId: req.user.id,
      totalPoints,
      status: canonicalStatus(req.body.status || 'draft')
    });
    classItem.stats.totalAssignments += 1;
    await classItem.save();
    const populatedClass = await getClassWithRoster(classId);
    res.status(201).json({
      success: true,
      data: assignmentToApi(assignment, populatedClass, await assignmentStats(assignment, populatedClass)),
      message: 'Assignment created successfully'
    });
  } catch (error) {
    res.status(400).json({ success: false, message: 'Could not create assignment', error: error.message });
  }
};

exports.updateAssignment = async (req, res) => {
  try {
    const assignment = await findOwnedAssignment(req.params.id, req.user.id);
    if (!assignment) return res.status(404).json({ success: false, message: 'Assignment not found' });
    const updates = {};
    ASSIGNMENT_FIELDS.forEach(field => {
      if (Object.prototype.hasOwnProperty.call(req.body, field)) updates[field] = req.body[field];
    });
    if (Object.prototype.hasOwnProperty.call(req.body, 'totalMarks') && !Object.prototype.hasOwnProperty.call(updates, 'totalPoints')) {
      updates.totalPoints = req.body.totalMarks;
    }
    if (updates.status) updates.status = canonicalStatus(updates.status);
    if (req.body.classId || req.body.class) {
      const classId = req.body.classId || req.body.class;
      const classItem = await Class.findOne({ _id: classId, teacher: req.user.id });
      if (!classItem) return res.status(403).json({ success: false, message: 'Not authorized to move assignment to this class' });
      updates.classId = classId;
    }
    Object.assign(assignment, updates);
    await assignment.save();
    const classItem = await getClassWithRoster(getAssignmentClassId(assignment));
    res.status(200).json({
      success: true,
      data: assignmentToApi(assignment, classItem, await assignmentStats(assignment, classItem)),
      message: 'Assignment updated successfully'
    });
  } catch (error) {
    res.status(400).json({ success: false, message: 'Could not update assignment', error: error.message });
  }
};

exports.deleteAssignment = async (req, res) => {
  try {
    const assignment = await findOwnedAssignment(req.params.id, req.user.id);
    if (!assignment) return res.status(404).json({ success: false, message: 'Assignment not found' });
    await assignment.deleteOne();
    await Class.updateOne(
      { _id: getAssignmentClassId(assignment), stats: { $exists: true } },
      { $inc: { 'stats.totalAssignments': -1 } }
    );
    res.status(200).json({ success: true, message: 'Assignment deleted successfully' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Could not delete assignment', error: error.message });
  }
};

exports.publishAssignment = async (req, res) => {
  try {
    const assignment = await findOwnedAssignment(req.params.id, req.user.id);
    if (!assignment) return res.status(404).json({ success: false, message: 'Assignment not found' });
    assignment.status = req.body.status === 'closed' ? 'closed' : 'published';
    await assignment.save();
    const classItem = await getClassWithRoster(getAssignmentClassId(assignment));
    res.status(200).json({
      success: true,
      data: assignmentToApi(assignment, classItem, await assignmentStats(assignment, classItem)),
      message: assignment.status === 'published' ? 'Assignment published successfully' : 'Assignment closed successfully'
    });
  } catch (error) {
    res.status(400).json({ success: false, message: 'Could not change assignment status', error: error.message });
  }
};

exports.gradeSubmission = async (req, res) => {
  try {
    const assignment = await findOwnedAssignment(req.params.id, req.user.id);
    if (!assignment) return res.status(404).json({ success: false, message: 'Assignment not found' });
    const submission = assignment.submissions.id(req.params.submissionId);
    if (!submission || !FINAL_STATUSES.includes(submission.status)) {
      return res.status(404).json({ success: false, message: 'Final submission not found' });
    }
    const score = Number(req.body.score);
    if (!Number.isFinite(score) || score < 0 || score > assignment.totalPoints) {
      return res.status(400).json({ success: false, message: `Score must be between 0 and ${assignment.totalPoints}` });
    }
    submission.score = score;
    submission.feedback = String(req.body.feedback || '');
    submission.gradedAt = new Date();
    submission.gradedBy = req.user.id;
    submission.status = 'graded';
    await assignment.save();
    res.status(200).json({ success: true, data: submission, message: 'Grade returned successfully' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Could not return grade', error: error.message });
  }
};

exports.getSubmissions = async (req, res) => {
  try {
    const assignment = await findOwnedAssignment(req.params.id, req.user.id);
    if (!assignment) return res.status(404).json({ success: false, message: 'Assignment not found' });
    const classItem = await getClassWithRoster(getAssignmentClassId(assignment));
    const roster = classItem?.students || [];
    const now = new Date();
    const rows = roster.map(student => {
      const submission = submissionFor(assignment, student);
      const finalSubmission = submission && FINAL_STATUSES.includes(submission.status) ? submission : null;
      const derivedStatus = deriveStudentStatus(submission?.status || 'not_submitted', assignment.dueDate, now);
      const status = finalSubmission ? finalSubmission.status : derivedStatus === 'missing' ? 'missing' : 'assigned';
      return {
        ...(finalSubmission ? finalSubmission.toObject() : {}),
        _id: finalSubmission?._id || idOf(student),
        student: { _id: idOf(student), name: student.name, email: student.email, avatar: student.avatar },
        status,
        submittedAt: finalSubmission?.submittedAt || null,
        submission: finalSubmission ? finalSubmission.toObject() : null,
        score: finalSubmission?.score,
        feedback: finalSubmission?.feedback
      };
    });
    res.status(200).json({
      success: true,
      count: rows.filter(row => row.submission).length,
      data: rows
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Could not load student work', error: error.message });
  }
};

exports.getAssignmentStats = async (req, res) => {
  try {
    const assignment = await findOwnedAssignment(req.params.id, req.user.id);
    if (!assignment) return res.status(404).json({ success: false, message: 'Assignment not found' });
    const classItem = await getClassWithRoster(getAssignmentClassId(assignment));
    res.status(200).json({ success: true, data: await assignmentStats(assignment, classItem) });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Could not load assignment statistics', error: error.message });
  }
};

exports.getStudentAssignments = async (req, res) => {
  try {
    const resolved = await resolveStudent(req.params.studentEmail, req.assignmentStudent);
    if (resolved.error) return res.status(resolved.status).json({ success: false, message: resolved.error });
    const classItems = await Class.find({ students: resolved.student._id, isActive: true }).select('_id name subject grade');
    const classIds = classItems.map(classItem => classItem._id);
    if (!classIds.length) {
      return res.status(200).json({
        success: true,
        count: 0,
        data: { assignments: [], stats: { totalAssigned: 0, pending: 0, turnedIn: 0, missing: 0, averageScore: 0 } }
      });
    }
    const assignments = await Assignment.find({
      $and: [
        { $or: [{ classId: { $in: classIds } }, { class: { $in: classIds } }] },
        { $or: [{ status: 'published' }, { status: 'active' }] }
      ]
    }).sort({ dueDate: 1 });
    const classById = new Map(classItems.map(classItem => [idOf(classItem), classItem]));
    const now = new Date();
    const rows = assignments.map(assignment => {
      const submission = submissionFor(assignment, resolved.student);
      const rawStatus = submission?.status || 'not_submitted';
      const derivedStatus = deriveStudentStatus(rawStatus, assignment.dueDate, now);
      const classItem = classById.get(getAssignmentClassId(assignment));
      const row = assignmentToStudentApi(assignment, classItem);
      row.studentStatus = derivedStatus;
      row.submissionStatus = rawStatus;
      row.studentSubmission = submission || null;
      row.isLate = Boolean(submission?.submittedAt && isDeadlinePassed(assignment.dueDate, submission.submittedAt));
      return row;
    });
    const graded = rows.filter(row => row.studentSubmission?.status === 'graded' && Number.isFinite(row.studentSubmission.score));
    const stats = {
      totalAssigned: rows.length,
      pending: rows.filter(row => row.studentStatus === 'pending').length,
      turnedIn: rows.filter(row => row.studentStatus === 'submitted' || row.studentStatus === 'graded').length,
      missing: rows.filter(row => row.studentStatus === 'missing').length,
      averageScore: graded.length
        ? Math.round(graded.reduce((sum, row) => sum + (row.totalPoints
          ? (row.studentSubmission.score / row.totalPoints) * 100
          : 0), 0) / graded.length)
        : 0
    };
    res.status(200).json({ success: true, count: rows.length, data: { assignments: rows, stats } });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Could not load student assignments', error: error.message });
  }
};

exports.getStudentAssignment = async (req, res) => {
  try {
    const resolved = await resolveStudentAssignment(req.params.assignmentId, req.params.studentEmail, req.assignmentStudent);
    if (resolved.error) return res.status(resolved.status).json({ success: false, message: resolved.error });
    const { assignment, classItem, student } = resolved;
    if (assignment.status !== 'published' && assignment.status !== 'active') {
      return res.status(404).json({ success: false, message: 'Assignment not found' });
    }
    const submission = submissionFor(assignment, student);
    const data = assignmentToStudentApi(assignment, classItem);
    data.submissions = undefined;
    data.studentSubmission = submission || null;
    data.submissionStatus = submission?.status || 'not_submitted';
    data.studentStatus = deriveStudentStatus(submission?.status || 'not_submitted', assignment.dueDate);
    res.status(200).json({ success: true, data });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Could not load assignment', error: error.message });
  }
};

exports.submitAssignment = async (req, res) => {
  try {
    const resolved = await resolveStudentAssignment(req.params.assignmentId, req.body.studentEmail || req.assignmentStudent.email, req.assignmentStudent);
    if (resolved.error) return res.status(resolved.status).json({ success: false, message: resolved.error });
    const { assignment, student, user } = resolved;
    if (deadlinePassed(assignment, res)) return;
    if (closedForSubmissions(assignment, res)) return;
    const status = req.body.status || 'submitted';
    if (!['draft', 'submitted'].includes(status)) {
      return res.status(400).json({ success: false, message: 'Submission status must be draft or submitted' });
    }
    let submission = submissionFor(assignment, student);
    if (submission?.status === 'graded') {
      return res.status(403).json({ success: false, message: 'This submission has been graded and is locked.' });
    }
    if (!submission) {
      submission = assignment.submissions.create({
        student: student._id,
        studentEmail: emailOf(student.email),
        studentName: student.name || user.fullName || user.name
      });
      assignment.submissions.push(submission);
    }
    if (Object.prototype.hasOwnProperty.call(req.body, 'content')) submission.content = String(req.body.content || '');
    if (Array.isArray(req.body.answers)) submission.answers = req.body.answers;
    if (Array.isArray(req.body.attachments)) {
      submission.attachments = req.body.attachments.map(file => ({
        filename: path.basename(String(file.filename || '')),
        originalName: String(file.originalName || file.filename || ''),
        mimetype: String(file.mimetype || ''),
        size: Number(file.size) || 0,
        path: String(file.path || ''),
        uploadedAt: file.uploadedAt || new Date()
      }));
    }
    submission.studentEmail = emailOf(student.email);
    submission.studentName = student.name || user.fullName || user.name;
    submission.status = status;
    submission.submittedAt = status === 'submitted' ? new Date() : null;
    submission.isLate = false;
    await assignment.save();
    const saved = submissionFor(assignment, student);
    res.status(200).json({
      success: true,
      data: saved,
      message: status === 'submitted' ? 'Assignment turned in successfully' : 'Draft saved successfully'
    });
  } catch (error) {
    res.status(400).json({ success: false, message: 'Could not save submission', error: error.message });
  }
};

exports.authorizeSubmissionUpload = async (req, res, next) => {
  try {
    const resolved = await resolveStudentAssignment(req.params.assignmentId, req.query.studentEmail || req.assignmentStudent.email, req.assignmentStudent);
    if (resolved.error) return res.status(resolved.status).json({ success: false, message: resolved.error });
    if (deadlinePassed(resolved.assignment, res)) return;
    if (closedForSubmissions(resolved.assignment, res)) return;
    const existing = submissionFor(resolved.assignment, resolved.student);
    if (existing?.status === 'graded') {
      return res.status(403).json({ success: false, message: 'This submission has been graded and is locked.' });
    }
    req.assignment = resolved.assignment;
    req.submissionStudent = resolved.student;
    req.assignmentStudent = resolved.user;
    next();
  } catch (error) {
    res.status(500).json({ success: false, message: 'Could not authorize file upload', error: error.message });
  }
};

exports.uploadSubmissionFile = async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ success: false, message: 'Please upload a file' });
    const { assignment, submissionStudent: student, assignmentStudent: user } = req;
    let submission = submissionFor(assignment, student);
    if (submission?.status === 'graded') {
      return res.status(403).json({ success: false, message: 'This submission has been graded and is locked.' });
    }
    if (!submission) {
      submission = assignment.submissions.create({
        student: student._id,
        studentEmail: emailOf(student.email),
        studentName: student.name || user.fullName || user.name,
        status: 'draft'
      });
      assignment.submissions.push(submission);
    }
    const file = {
      filename: req.file.filename,
      originalName: req.file.originalname,
      mimetype: req.file.mimetype,
      size: req.file.size,
      path: `/uploads/submissions/${req.file.filename}`,
      uploadedAt: new Date()
    };
    submission.attachments.push(file);
    await assignment.save();
    res.status(201).json({
      success: true,
      data: { ...file, uploadedAt: file.uploadedAt.toISOString() },
      message: 'File uploaded successfully'
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Could not save uploaded file', error: error.message });
  }
};

exports.deleteSubmissionFile = async (req, res) => {
  try {
    const resolved = await resolveStudentAssignment(
      req.params.assignmentId,
      req.body.studentEmail || req.query.studentEmail || req.assignmentStudent.email,
      req.assignmentStudent
    );
    if (resolved.error) return res.status(resolved.status).json({ success: false, message: resolved.error });
    const { assignment, student } = resolved;
    if (deadlinePassed(assignment, res)) return;
    if (closedForSubmissions(assignment, res)) return;
    const submission = submissionFor(assignment, student);
    if (!submission || submission.status === 'graded') {
      return res.status(403).json({ success: false, message: 'This submission cannot be changed.' });
    }
    const file = submission.attachments.id(req.params.fileId);
    if (!file) return res.status(404).json({ success: false, message: 'File not found' });
    const filename = path.basename(file.path || '');
    if (filename) {
      const filePath = path.join(process.cwd(), 'uploads', 'submissions', filename);
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    }
    file.deleteOne();
    await assignment.save();
    res.status(200).json({ success: true, message: 'File removed successfully' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Could not remove file', error: error.message });
  }
};
