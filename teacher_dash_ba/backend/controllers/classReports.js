const mongoose = require('mongoose');
const Class = require('../models/Class');
const Assignment = require('../models/Assignment');
const Doubt = require('../models/Doubt');
const Attendance = require('../models/Attendance');
const StandaloneQuiz = require('../models/StandaloneQuiz');
const StandaloneQuizSubmission = require('../models/StandaloneQuizSubmission');

const normalizeEmail = value => String(value || '').trim().toLowerCase();
const idOf = value => {
  if (!value) return '';
  if (typeof value === 'object' && value._id) return String(value._id);
  return String(value);
};
const finite = value => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
const round = value => Math.round(value * 10) / 10;

function latestSubmission(assignment, student) {
  const studentId = idOf(student._id);
  const email = normalizeEmail(student.email);
  return (assignment.submissions || [])
    .filter(submission =>
      (studentId && idOf(submission.student) === studentId) ||
      (email && normalizeEmail(submission.studentEmail) === email)
    )
    .sort((left, right) =>
      new Date(right.updatedAt || right.submittedAt || right.createdAt || 0) -
      new Date(left.updatedAt || left.submittedAt || left.createdAt || 0)
    )[0] || null;
}

function quizPercentage(submission) {
  if (finite(submission.percentage)) {
    return Math.max(0, Math.min(100, Number(submission.percentage)));
  }
  const score = Number(submission.score);
  const totalPoints = Number(submission.totalPoints);
  if (!Number.isFinite(score) || !Number.isFinite(totalPoints) || totalPoints <= 0) return null;
  return Math.max(0, Math.min(100, round((score / totalPoints) * 100)));
}

function buildStudentMetrics(student, assignments, doubts, attendanceCounts, quizSubmissions) {
  const scoreEvents = [];
  let completedAssignments = 0;

  for (const assignment of assignments) {
    const submission = latestSubmission(assignment, student);
    if (!submission || !['submitted', 'graded'].includes(submission.status)) continue;
    completedAssignments += 1;

    if (submission.status !== 'graded' || !finite(submission.score)) continue;
    const totalPoints = Number(assignment.totalPoints ?? assignment.totalMarks);
    if (!Number.isFinite(totalPoints) || totalPoints <= 0) continue;

    scoreEvents.push({
      score: (Number(submission.score) / totalPoints) * 100,
      date: submission.gradedAt || submission.updatedAt || submission.submittedAt,
      type: 'assignment'
    });
  }

  const studentEmail = normalizeEmail(student.email);
  for (const submission of quizSubmissions) {
    if (normalizeEmail(submission.studentEmail) !== studentEmail) continue;
    const score = quizPercentage(submission);
    if (score === null) continue;
    scoreEvents.push({
      score,
      date: submission.submittedAt || submission.createdAt,
      type: 'quiz'
    });
  }

  scoreEvents.sort((left, right) => new Date(left.date || 0) - new Date(right.date || 0));
  const averageScore = scoreEvents.length
    ? round(scoreEvents.reduce((sum, item) => sum + item.score, 0) / scoreEvents.length)
    : null;
  const recentScores = scoreEvents.slice(-5).map(item => round(item.score));
  const hasTrend = recentScores.length >= 2;
  const trendValue = hasTrend ? round(recentScores[recentScores.length - 1] - recentScores[0]) : null;
  const attendance = attendanceCounts.get(idOf(student._id)) || { attended: 0, recorded: 0 };
  const doubtsAsked = doubts.filter(doubt =>
    normalizeEmail(doubt.student?.email) === studentEmail
  ).length;

  return {
    avgScore: averageScore,
    gradedItems: scoreEvents.length,
    trend: !hasTrend ? null : trendValue > 0 ? 'up' : trendValue < 0 ? 'down' : 'stable',
    trendValue,
    doubtsAsked,
    completedAssignments,
    totalAssignments: assignments.length,
    attendance: attendance.recorded
      ? round((attendance.attended / attendance.recorded) * 100)
      : null,
    attendanceSessions: attendance.recorded,
    completedQuizzes: quizSubmissions.filter(submission =>
      normalizeEmail(submission.studentEmail) === studentEmail
    ).length
  };
}

exports.getClassReports = async (req, res) => {
  const { id: classId } = req.params;
  res.set('Cache-Control', 'no-store');
  if (!mongoose.Types.ObjectId.isValid(classId)) {
    return res.status(400).json({ success: false, message: 'A valid class id is required' });
  }

  try {
    const classItem = await Class.findOne({ _id: classId, teacher: req.user.id })
      .populate('students', 'name email avatar')
      .lean();

    if (!classItem) {
      return res.status(404).json({ success: false, message: 'Class not found' });
    }

    const studentList = classItem.students || [];
    const studentEmails = [...new Set(studentList.map(student => normalizeEmail(student.email)).filter(Boolean))];
    const [assignments, doubts, attendance, quizzes] = await Promise.all([
      Assignment.find({
        $or: [{ classId }, { class: classId }],
        status: { $in: ['published', 'closed', 'active'] }
      }).select('classId class totalPoints totalMarks submissions').lean(),
      Doubt.find({ class: classId }).select('student.email').lean(),
      Attendance.find({ class: classId }).select('records').lean(),
      StandaloneQuiz.find({
        $or: [{ classId }, { targetClasses: classId }]
      }).select('_id').lean()
    ]);

    const quizIds = quizzes.map(quiz => quiz._id);
    const quizSubmissions = quizIds.length && studentEmails.length
      ? await StandaloneQuizSubmission.find({
        quiz: { $in: quizIds },
        studentEmail: { $in: studentEmails }
      }).select('quiz studentEmail score totalPoints percentage submittedAt createdAt').lean()
      : [];

    const attendanceCounts = new Map();
    const rosterIds = new Set(studentList.map(student => idOf(student._id)));
    for (const attendanceRecord of attendance) {
      for (const record of attendanceRecord.records || []) {
        const studentId = idOf(record.student);
        if (!rosterIds.has(studentId)) continue;
        const counts = attendanceCounts.get(studentId) || { attended: 0, recorded: 0 };
        counts.recorded += 1;
        if (record.status === 'present' || record.status === 'late') counts.attended += 1;
        attendanceCounts.set(studentId, counts);
      }
    }

    const reports = studentList.map(student => ({
      _id: idOf(student._id),
      name: student.name,
      email: student.email,
      avatar: student.avatar || '',
      metrics: buildStudentMetrics(student, assignments, doubts, attendanceCounts, quizSubmissions)
    }));

    return res.status(200).json({
      success: true,
      count: reports.length,
      data: {
        class: {
          _id: idOf(classItem._id),
          name: classItem.name,
          subject: classItem.subject,
          grade: classItem.grade
        },
        students: reports
      }
    });
  } catch (error) {
    console.error('Get class reports error:', error);
    return res.status(500).json({ success: false, message: 'Could not load class reports' });
  }
};

exports.buildStudentMetrics = buildStudentMetrics;
