const mongoose = require('mongoose');

const DAY_MS = 24 * 60 * 60 * 1000;
const VALID_TIMEFRAMES = new Set(['7d', '30d', 'all']);
const normalizeEmail = value => String(value || '').trim().toLowerCase();
const idOf = value => {
  if (!value) return '';
  if (typeof value === 'object' && value._id) return String(value._id);
  return String(value);
};
const normalizeText = value => String(value || '').trim().toLowerCase();
const finite = value => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
const round = value => Math.round(value * 10) / 10;

function percentage(score, total) {
  if (!finite(score)) return null;
  const value = Number(total) > 0 ? (Number(score) / Number(total)) * 100 : Number(score);
  return Number.isFinite(value) ? Math.max(0, Math.min(100, round(value))) : null;
}

function dateValue(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function dateKey(value) {
  const date = dateValue(value);
  return date ? date.toISOString().slice(0, 10) : '';
}

function shiftDateKey(value, offset) {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

function average(values) {
  return values.length ? round(values.reduce((sum, value) => sum + value, 0) / values.length) : null;
}

function finalSubmission(assignment, email, studentIds) {
  const submissions = (assignment.submissions || []).filter(submission =>
    (email && normalizeEmail(submission.studentEmail) === email) ||
    studentIds.has(idOf(submission.student))
  );
  return submissions
    .sort((a, b) => new Date(b.updatedAt || b.submittedAt || 0) - new Date(a.updatedAt || a.submittedAt || 0))[0] || null;
}

function scoreEvent(events, item) {
  if (item.scorePercent === null || !item.occurredAt) return;
  events.push(item);
}

function classForSubject(classes, subject) {
  const subjectKey = normalizeText(subject);
  if (!subjectKey) return null;
  const matches = classes.filter(classItem => normalizeText(classItem.subject) === subjectKey);
  return matches.length === 1 ? matches[0] : null;
}

function buildProgressData({
  user,
  classes,
  assignments,
  quizzes,
  courses,
  standaloneQuizzes,
  standaloneSubmissions,
  doubts,
  studentRecordId,
  classId,
  timeframe,
  now = new Date()
}) {
  const email = normalizeEmail(user.email);
  const studentIds = new Set([idOf(user._id || user.id), idOf(studentRecordId)].filter(Boolean));
  const classById = new Map(classes.map(classItem => [idOf(classItem._id), classItem]));
  const courseById = new Map(courses.map(course => [idOf(course._id), course]));
  const selectedClass = classId === 'all' ? null : classById.get(classId);
  const includesClass = (resourceClassId, subject) => {
    if (!selectedClass) return true;
    if (resourceClassId) return idOf(resourceClassId) === classId;
    return normalizeText(subject) === normalizeText(selectedClass.subject);
  };
  const allAssignmentRows = assignments
    .filter(assignment => ['published', 'active'].includes(assignment.status))
    .filter(assignment => {
      const ownerClassId = idOf(assignment.classId || assignment.class);
      return classById.has(ownerClassId);
    });
  const assignmentRows = allAssignmentRows.filter(assignment =>
    !selectedClass || idOf(assignment.classId || assignment.class) === classId
  );

  const activityEvents = [];
  const scoreEvents = [];
  const weakSignals = new Map();
  const classScores = new Map();
  const classAssignmentDone = new Map();
  const classAssignmentsTotal = new Map();
  const classDoubtCounts = new Map();

  const topicSignal = (classItem, subject, topic) => {
    const topicName = String(topic || subject || 'General').trim();
    const classKey = classItem ? idOf(classItem._id) : '';
    const key = `${classKey}:${normalizeText(topicName)}`;
    if (!weakSignals.has(key)) {
      weakSignals.set(key, {
        topic: topicName,
        classId: classItem?._id ? idOf(classItem._id) : null,
        className: classItem?.name || null,
        subject: classItem?.subject || subject || null,
        scores: [],
        doubts: 0,
        escalated: false
      });
    }
    return weakSignals.get(key);
  };

  let assignmentsCompleted = 0;
  let assignmentsMissing = 0;
  let dueSoon = 0;
  let onTimeAssignments = 0;

  for (const assignment of allAssignmentRows) {
    const ownerClassId = idOf(assignment.classId || assignment.class);
    const classItem = classById.get(ownerClassId);
    if (!classItem) continue;

    const inSelectedClass = !selectedClass || ownerClassId === classId;
    classAssignmentsTotal.set(ownerClassId, (classAssignmentsTotal.get(ownerClassId) || 0) + 1);
    const submission = finalSubmission(assignment, email, studentIds);
    const isFinal = ['submitted', 'graded'].includes(submission?.status);
    const dueAt = dateValue(assignment.dueDate);

    if (submission) {
      const activityAt = dateValue(submission.submittedAt || submission.updatedAt || submission.createdAt);
      if (activityAt) activityEvents.push({ occurredAt: activityAt, type: 'assignment', classId: ownerClassId, subject: classItem.subject });
    }

    if (isFinal) {
      classAssignmentDone.set(ownerClassId, (classAssignmentDone.get(ownerClassId) || 0) + 1);
      if (inSelectedClass) assignmentsCompleted += 1;
      if (inSelectedClass && dueAt && submission.submittedAt && dateValue(submission.submittedAt) <= dueAt) {
        onTimeAssignments += 1;
      }

      if (submission.status === 'graded') {
        const scorePercent = percentage(submission.score, assignment.totalPoints || assignment.totalMarks);
        const occurredAt = dateValue(submission.gradedAt || submission.updatedAt || submission.submittedAt);
        scoreEvent(scoreEvents, {
          scorePercent,
          occurredAt,
          type: 'assignment',
          topic: assignment.topic || assignment.title || assignment.subject,
          classId: ownerClassId,
          subject: assignment.subject || classItem.subject
        });
        if (scorePercent !== null) {
          classScores.set(ownerClassId, [...(classScores.get(ownerClassId) || []), scorePercent]);
          if (inSelectedClass && scorePercent < 70) {
            topicSignal(classItem, assignment.subject || classItem.subject, assignment.topic || assignment.title).scores.push(scorePercent);
          }
        }
      }
    } else if (inSelectedClass && dueAt && dueAt < now) {
      assignmentsMissing += 1;
    } else if (inSelectedClass && dueAt && dueAt >= now && dueAt <= new Date(now.getTime() + 7 * DAY_MS)) {
      dueSoon += 1;
    }
  }

  let quizzesTaken = 0;
  let highScoreQuizzes = 0;
  const quizEvents = [];

  for (const quiz of quizzes) {
    const course = courseById.get(idOf(quiz.course));
    const subject = quiz.subject || course?.category || course?.name || 'Practice';
    const classFromCourse = course?.classId ? classById.get(String(course.classId)) : null;
    const quizClass = classFromCourse || classForSubject(classes, subject);
    const resourceClassId = quizClass?._id || course?.classId || null;

    for (const attempt of quiz.attempts || []) {
      if (!studentIds.has(idOf(attempt.user))) continue;
      const occurredAt = dateValue(attempt.completedAt || attempt.createdAt);
      if (!occurredAt) continue;
      if (!includesClass(resourceClassId, subject)) continue;

      quizzesTaken += 1;
      activityEvents.push({ occurredAt, type: 'quiz', classId: resourceClassId, subject });
      const scorePercent = percentage(attempt.score, 100);
      const event = {
        scorePercent,
        occurredAt,
        type: 'quiz',
        topic: quiz.topic || quiz.tags?.[0] || quiz.title || subject,
        classId: quizClass?._id ? idOf(quizClass._id) : null,
        subject
      };
      quizEvents.push(event);
      scoreEvent(scoreEvents, event);
      if (scorePercent !== null) {
        if (scorePercent >= 80) highScoreQuizzes += 1;
        if (scorePercent < 70) {
          topicSignal(quizClass, subject, event.topic).scores.push(scorePercent);
        }
        if (quizClass) {
          const key = idOf(quizClass._id);
          classScores.set(key, [...(classScores.get(key) || []), scorePercent]);
        }
      }
    }
  }

  const standaloneById = new Map(standaloneQuizzes.map(quiz => [idOf(quiz._id), quiz]));
  for (const submission of standaloneSubmissions) {
    const quiz = standaloneById.get(idOf(submission.quiz));
    if (!quiz) continue;
    const targetIds = (quiz.targetClasses || []).map(idOf);
    const directClassId = idOf(quiz.classId) || targetIds.find(id => classById.has(id));
    const quizClass = (directClassId && classById.get(directClassId)) || classForSubject(classes, quiz.subject);
    const resourceClassId = directClassId || quizClass?._id || null;
    if (!includesClass(resourceClassId, quiz.subject)) continue;

    const occurredAt = dateValue(submission.submittedAt || submission.createdAt);
    if (!occurredAt) continue;
    quizzesTaken += 1;
    activityEvents.push({ occurredAt, type: 'quiz', classId: resourceClassId, subject: quiz.subject });
    const scorePercent = finite(submission.percentage)
      ? percentage(submission.percentage, 100)
      : percentage(submission.score, submission.totalPoints);
    const event = {
      scorePercent,
      occurredAt,
      type: 'quiz',
      topic: quiz.title || quiz.subject || 'Quiz',
      classId: quizClass?._id ? idOf(quizClass._id) : null,
      subject: quiz.subject
    };
    quizEvents.push(event);
    scoreEvent(scoreEvents, event);
    if (scorePercent !== null) {
      if (scorePercent >= 80) highScoreQuizzes += 1;
      if (scorePercent < 70) {
        topicSignal(quizClass, quiz.subject, event.topic).scores.push(scorePercent);
      }
      if (quizClass) {
        const key = idOf(quizClass._id);
        classScores.set(key, [...(classScores.get(key) || []), scorePercent]);
      }
    }
  }

  let doubtsResolved = 0;
  for (const doubt of doubts) {
    const doubtClassId = idOf(doubt.class);
    const classItem = classById.get(doubtClassId);
    if (!classItem || (selectedClass && doubtClassId !== classId)) continue;

    classDoubtCounts.set(doubtClassId, (classDoubtCounts.get(doubtClassId) || 0) + 1);
    if (doubt.status === 'resolved') {
      doubtsResolved += 1;
    }

    const topic = doubt.topic || doubt.title || doubt.subject;
    if (topic) {
      const signal = topicSignal(classItem, doubt.subject, topic);
      signal.doubts += 1;
      if (doubt.status === 'escalated') signal.escalated = true;
    }

    const askedAt = dateValue(doubt.createdAt);
    if (askedAt) activityEvents.push({ occurredAt: askedAt, type: 'doubt', classId: doubtClassId, subject: classItem.subject });
    if (doubt.resolvedAt && doubt.status === 'resolved') {
      const resolvedAt = dateValue(doubt.resolvedAt);
      if (resolvedAt) activityEvents.push({ occurredAt: resolvedAt, type: 'doubt', classId: doubtClassId, subject: classItem.subject });
    }
    for (const response of doubt.responses || []) {
      const repliedAt = dateValue(response.createdAt);
      if (repliedAt) activityEvents.push({ occurredAt: repliedAt, type: 'doubt', classId: doubtClassId, subject: classItem.subject });
    }
  }

  const selectedScoreEvents = scoreEvents.filter(event =>
    includesClass(event.classId, event.subject)
  );
  const selectedQuizEvents = quizEvents.filter(event =>
    includesClass(event.classId, event.subject)
  );
  const selectedActivityEvents = activityEvents.filter(event =>
    includesClass(event.classId, event.subject)
  );
  const activityDates = selectedActivityEvents
    .map(event => dateKey(event.occurredAt))
    .filter(Boolean)
    .sort();
  const todayKey = dateKey(now);
  const uniqueActivityDates = [...new Set(activityDates)];
  let studyStreak = 0;
  let streakKey = uniqueActivityDates.includes(todayKey) ? todayKey : shiftDateKey(todayKey, -1);
  while (uniqueActivityDates.includes(streakKey)) {
    studyStreak += 1;
    streakKey = shiftDateKey(streakKey, -1);
  }

  const allScores = selectedScoreEvents.map(event => event.scorePercent);
  let scoreDelta = null;
  if (timeframe !== 'all') {
    const periodDays = Number(timeframe.slice(0, -1));
    const currentStart = new Date(now.getTime() - periodDays * DAY_MS);
    const previousStart = new Date(now.getTime() - periodDays * 2 * DAY_MS);
    const currentPeriodScores = selectedScoreEvents
      .filter(event => event.occurredAt >= currentStart && event.occurredAt <= now)
      .map(event => event.scorePercent);
    const previousPeriodScores = selectedScoreEvents
      .filter(event => event.occurredAt >= previousStart && event.occurredAt < currentStart)
      .map(event => event.scorePercent);
    const currentAverage = average(currentPeriodScores);
    const previousAverage = average(previousPeriodScores);
    if (currentAverage !== null && previousAverage !== null) {
      scoreDelta = round(currentAverage - previousAverage);
    }
  }

  const trendStart = timeframe === 'all'
    ? null
    : new Date(now.getTime() - Number(timeframe.slice(0, -1)) * DAY_MS);
  const performanceTrend = selectedScoreEvents
    .filter(event => !trendStart || event.occurredAt >= trendStart)
    .sort((a, b) => a.occurredAt - b.occurredAt)
    .map(event => ({
      label: event.occurredAt.toLocaleDateString('en', { month: 'short', day: 'numeric', timeZone: 'UTC' }),
      score: event.scorePercent,
      type: event.type
    }));

  const weakTopics = [...weakSignals.values()]
    .filter(signal => signal.scores.length > 0 || signal.doubts >= 2 || signal.escalated)
    .map(signal => ({
      topic: signal.topic,
      classId: signal.classId,
      className: signal.className,
      subject: signal.subject,
      scorePercent: average(signal.scores),
      signalCount: signal.scores.length + signal.doubts
    }))
    .sort((a, b) => b.signalCount - a.signalCount ||
      (a.scorePercent ?? 101) - (b.scorePercent ?? 101))
    .slice(0, 4);

  const heatmapDays = timeframe === 'all'
    ? null
    : Number(timeframe.slice(0, -1));
  const heatmapStart = heatmapDays
    ? shiftDateKey(todayKey, -(heatmapDays - 1))
    : (activityDates[0] || shiftDateKey(todayKey, -364));
  const activityByDate = new Map();
  for (const event of activityEvents) {
    const key = dateKey(event.occurredAt);
    if (key >= heatmapStart && key <= todayKey) {
      activityByDate.set(key, (activityByDate.get(key) || 0) + 1);
    }
  }
  const activityHeatmap = [];
  for (let key = heatmapStart; key <= todayKey; key = shiftDateKey(key, 1)) {
    activityHeatmap.push({ date: key, count: activityByDate.get(key) || 0 });
  }

  const subjectMastery = classes.map(classItem => {
    const key = idOf(classItem._id);
    return {
      classId: key,
      className: classItem.name,
      subject: classItem.subject,
      avgScore: average(classScores.get(key) || []),
      assignmentsDone: classAssignmentDone.get(key) || 0,
      assignmentsTotal: classAssignmentsTotal.get(key) || 0,
      doubtsCount: classDoubtCounts.get(key) || 0
    };
  });

  const focusParts = [];
  if (assignmentsMissing > 0) {
    focusParts.push(`${assignmentsMissing} overdue assignment${assignmentsMissing === 1 ? '' : 's'}`);
  } else if (dueSoon > 0) {
    focusParts.push(`${dueSoon} assignment${dueSoon === 1 ? '' : 's'} due soon`);
  }
  if (weakTopics.length > 0) {
    focusParts.push(`${weakTopics.length} weak topic${weakTopics.length === 1 ? '' : 's'} to review`);
  }
  let focusInsight;
  if (focusParts.length) {
    focusInsight = focusParts.join(' · ');
  } else if (selectedActivityEvents.length) {
    focusInsight = studyStreak > 0
      ? `All caught up — keep your ${studyStreak}-day streak going!`
      : 'All caught up — keep learning to build your streak.';
  } else {
    focusInsight = 'Complete an assignment or quiz to start building your progress.';
  }

  return {
    kpis: {
      overallScore: average(allScores),
      scoreDelta,
      assignmentsCompleted,
      assignmentsTotal: assignmentRows.length,
      assignmentsMissing,
      quizzesTaken,
      doubtsResolved,
      studyStreak
    },
    focusInsight,
    weakTopics,
    performanceTrend,
    subjectMastery,
    activityHeatmap,
    milestones: [
      { id: 'on-time-finisher', label: 'On-Time Finisher', current: onTimeAssignments, target: 5, unlocked: onTimeAssignments >= 5 },
      { id: 'quiz-master', label: 'Quiz Master', current: highScoreQuizzes, target: 5, unlocked: highScoreQuizzes >= 5 },
      { id: 'curious-mind', label: 'Curious Mind', current: doubtsResolved, target: 5, unlocked: doubtsResolved >= 5 },
      { id: 'consistent-learner', label: 'Consistent Learner', current: studyStreak, target: 7, unlocked: studyStreak >= 7 }
    ]
  };
}

async function getProgress(req, res) {
  const classId = req.query.classId || 'all';
  const timeframe = req.query.timeframe || 'all';
  if (!VALID_TIMEFRAMES.has(timeframe)) {
    return res.status(400).json({ success: false, message: 'timeframe must be 7d, 30d or all' });
  }
  if (classId !== 'all' && !mongoose.Types.ObjectId.isValid(classId)) {
    return res.status(400).json({ success: false, message: 'classId must be all or a valid class id' });
  }

  try {
    const email = normalizeEmail(req.user.email);
    const studentId = idOf(req.user._id || req.user.id);
    const db = mongoose.connection;
    const studentRecord = email
      ? await db.collection('students').findOne({ email })
      : null;
    const enrollmentIds = (studentRecord?.classes || [])
      .filter(enrollment => !['inactive', 'suspended'].includes(enrollment.status))
      .map(enrollment => enrollment.class?._id || enrollment.class)
      .filter(Boolean);

    const classQuery = {
      isActive: { $ne: false },
      $or: [
        { _id: { $in: enrollmentIds } },
        ...(studentRecord?._id ? [{ students: studentRecord._id }] : [])
      ]
    };
    const classes = studentRecord
      ? await db.collection('classes').find(classQuery).toArray()
      : [];
    const enrolledClassIds = classes.map(classItem => classItem._id);

    if (classId !== 'all' && !classes.some(classItem => idOf(classItem._id) === classId)) {
      return res.status(403).json({ success: false, message: 'You are not enrolled in this class' });
    }

    const [assignments, quizzes, standaloneSubmissions, doubts] = await Promise.all([
      enrolledClassIds.length
        ? db.collection('assignments').find({
          $and: [
            { $or: [{ classId: { $in: enrolledClassIds } }, { class: { $in: enrolledClassIds } }] },
            { status: { $in: ['published', 'active'] } }
          ]
        }).toArray()
        : [],
      db.collection('quizzes').find({ 'attempts.user': req.user._id || req.user.id }).toArray(),
      db.collection('standalonequizsubmissions').find({ studentEmail: email }).toArray(),
      enrolledClassIds.length
        ? db.collection('doubts').find({
          'student.email': email,
          class: { $in: enrolledClassIds }
        }).toArray()
        : []
    ]);

    const courseIds = [...new Set(quizzes.map(quiz => idOf(quiz.course)).filter(Boolean))];
    const standaloneQuizIds = [...new Set(standaloneSubmissions.map(submission => idOf(submission.quiz)).filter(Boolean))]
      .map(id => new mongoose.Types.ObjectId(id));
    const [courses, standaloneQuizzes] = await Promise.all([
      courseIds.length
        ? db.collection('courses').find({
          _id: { $in: courseIds.map(id => new mongoose.Types.ObjectId(id)) }
        }).toArray()
        : [],
      standaloneQuizIds.length
        ? db.collection('standalonequizzes').find({ _id: { $in: standaloneQuizIds } }).toArray()
        : []
    ]);

    const data = buildProgressData({
      user: req.user,
      classes,
      assignments,
      quizzes,
      courses,
      standaloneQuizzes,
      standaloneSubmissions,
      doubts,
      studentRecordId: studentRecord?._id,
      classId,
      timeframe
    });
    return res.status(200).json({ success: true, data });
  } catch (error) {
    console.error('Get progress analytics error:', error);
    return res.status(500).json({
      success: false,
      message: 'Could not load learning progress'
    });
  }
}

module.exports = { getProgress, buildProgressData };
