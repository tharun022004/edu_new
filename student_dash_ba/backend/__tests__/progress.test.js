const mongoose = require('mongoose');
const express = require('express');
const request = require('supertest');
const progressRoutes = require('../routes/progress');

const app = express();
app.use((req, res, next) => {
  req.user = {
    _id: new mongoose.Types.ObjectId('650000000000000000000001'),
    email: 'learner@example.com',
    role: 'student'
  };
  next();
});
app.use('/progress', progressRoutes);

const cursor = documents => ({
  toArray: jest.fn().mockResolvedValue(documents)
});

function installCollections({
  student,
  classes = [],
  assignments = [],
  quizzes = [],
  courses = [],
  standaloneQuizzes = [],
  standaloneSubmissions = [],
  doubts = []
}) {
  const collections = {
    students: { findOne: jest.fn().mockResolvedValue(student) },
    classes: { find: jest.fn().mockReturnValue(cursor(classes)) },
    assignments: { find: jest.fn().mockReturnValue(cursor(assignments)) },
    quizzes: { find: jest.fn().mockReturnValue(cursor(quizzes)) },
    courses: { find: jest.fn().mockReturnValue(cursor(courses)) },
    standalonequizzes: { find: jest.fn().mockReturnValue(cursor(standaloneQuizzes)) },
    standalonequizsubmissions: { find: jest.fn().mockReturnValue(cursor(standaloneSubmissions)) },
    doubts: { find: jest.fn().mockReturnValue(cursor(doubts)) }
  };
  jest.spyOn(mongoose.connection, 'collection').mockImplementation(name => collections[name]);
  return collections;
}

describe('GET /api/progress analytics', () => {
  let collectionSpy;

  afterEach(() => {
    if (collectionSpy) collectionSpy.mockRestore();
    jest.restoreAllMocks();
  });

  test('aggregates graded assignments, quizzes, weak topics, and class mastery', async () => {
    const now = new Date();
    const studentClassId = new mongoose.Types.ObjectId('650000000000000000000002');
    const studentRecordId = new mongoose.Types.ObjectId('650000000000000000000003');
    const quizId = new mongoose.Types.ObjectId('650000000000000000000004');
    const embeddedQuizId = new mongoose.Types.ObjectId('650000000000000000000014');
    const student = {
      _id: studentRecordId,
      email: 'learner@example.com',
      classes: [{ class: studentClassId, status: 'active' }]
    };
    const classItem = {
      _id: studentClassId,
      name: 'Algebra',
      subject: 'Mathematics',
      isActive: true
    };
    const assignment = {
      _id: new mongoose.Types.ObjectId('650000000000000000000005'),
      classId: studentClassId,
      title: 'Fractions practice',
      topic: 'Fractions',
      subject: 'Mathematics',
      status: 'published',
      dueDate: new Date(now.getTime() + 10 * 86400000),
      totalPoints: 100,
      submissions: [{
        student: studentRecordId,
        studentEmail: student.email,
        status: 'graded',
        score: 50,
        submittedAt: new Date(now.getTime() - 86400000),
        gradedAt: now
      }]
    };
    const missingAssignment = {
      _id: new mongoose.Types.ObjectId('650000000000000000000006'),
      classId: studentClassId,
      title: 'Geometry practice',
      topic: 'Geometry',
      subject: 'Mathematics',
      status: 'published',
      dueDate: new Date(now.getTime() - 86400000),
      totalPoints: 20,
      submissions: []
    };
    const standaloneQuiz = {
      _id: quizId,
      classId: studentClassId,
      subject: 'Mathematics',
      title: 'Linear equations'
    };
    const submission = {
      quiz: quizId,
      studentEmail: student.email,
      score: 9,
      totalPoints: 10,
      percentage: 90,
      submittedAt: now
    };
    const doubts = [
      {
        class: studentClassId,
        student: { email: student.email },
        status: 'escalated',
        topic: 'Fractions',
        createdAt: new Date(now.getTime() - 3600000),
        responses: [{ authorType: 'ai', createdAt: now }]
      },
      {
        class: studentClassId,
        student: { email: student.email },
        status: 'resolved',
        topic: 'Geometry',
        createdAt: new Date(now.getTime() - 7200000),
        resolvedAt: now,
        responses: []
      }
    ];

    const collections = installCollections({
      student,
      classes: [classItem],
      assignments: [assignment, missingAssignment],
      quizzes: [{
        _id: embeddedQuizId,
        subject: 'Mathematics',
        topic: 'Linear equations',
        attempts: [{
          user: new mongoose.Types.ObjectId('650000000000000000000001'),
          score: 70,
          completedAt: new Date(now.getTime() - 2 * 86400000)
        }]
      }],
      standaloneQuizzes: [standaloneQuiz],
      standaloneSubmissions: [submission],
      doubts
    });
    collectionSpy = mongoose.connection.collection;

    const response = await request(app).get('/progress?classId=all&timeframe=all');

    expect(response.status).toBe(200);
    expect(response.body.data.kpis).toEqual(expect.objectContaining({
      overallScore: 70,
      scoreDelta: null,
      assignmentsCompleted: 1,
      assignmentsTotal: 2,
      assignmentsMissing: 1,
      quizzesTaken: 2,
      doubtsResolved: 1
    }));
    expect(response.body.data.weakTopics[0]).toEqual(expect.objectContaining({
      topic: 'Fractions',
      classId: String(studentClassId),
      scorePercent: 50,
      signalCount: 2
    }));
    expect(response.body.data.subjectMastery[0]).toEqual(expect.objectContaining({
      classId: String(studentClassId),
      avgScore: 70,
      assignmentsDone: 1,
      assignmentsTotal: 2,
      doubtsCount: 2
    }));
    expect(response.body.data.focusInsight).toContain('1 overdue assignment');
    expect(collections.assignments.find).toHaveBeenCalled();
  });

  test('scopes KPIs, weak topics, and activity to the selected class but keeps mastery per class', async () => {
    const now = new Date();
    const classAId = new mongoose.Types.ObjectId('650000000000000000000021');
    const classBId = new mongoose.Types.ObjectId('650000000000000000000022');
    const student = {
      _id: new mongoose.Types.ObjectId('650000000000000000000023'),
      email: 'learner@example.com',
      classes: [
        { class: classAId, status: 'active' },
        { class: classBId, status: 'active' }
      ]
    };
    const assignmentA = {
      _id: new mongoose.Types.ObjectId('650000000000000000000024'),
      classId: classAId,
      title: 'Ratios',
      topic: 'Ratios',
      status: 'published',
      dueDate: new Date(now.getTime() + 86400000),
      totalPoints: 100,
      submissions: [{
        studentEmail: student.email,
        status: 'graded',
        score: 40,
        submittedAt: now,
        gradedAt: now
      }]
    };
    const assignmentB = {
      _id: new mongoose.Types.ObjectId('650000000000000000000025'),
      classId: classBId,
      title: 'Cells',
      topic: 'Cells',
      status: 'published',
      dueDate: new Date(now.getTime() - 86400000),
      totalPoints: 100,
      submissions: []
    };
    installCollections({
      student,
      classes: [
        { _id: classAId, name: 'Math', subject: 'Mathematics', isActive: true },
        { _id: classBId, name: 'Biology', subject: 'Biology', isActive: true }
      ],
      assignments: [assignmentA, assignmentB],
      doubts: [{
        class: classBId,
        student: { email: student.email },
        status: 'escalated',
        topic: 'Cells',
        createdAt: now,
        responses: []
      }]
    });
    collectionSpy = mongoose.connection.collection;

    const response = await request(app).get(`/progress?classId=${classAId}&timeframe=30d`);

    expect(response.status).toBe(200);
    expect(response.body.data.kpis).toEqual(expect.objectContaining({
      assignmentsCompleted: 1,
      assignmentsTotal: 1,
      assignmentsMissing: 0,
      doubtsResolved: 0
    }));
    expect(response.body.data.weakTopics.map(topic => topic.topic)).toEqual(['Ratios']);
    expect(response.body.data.subjectMastery).toHaveLength(2);
    expect(response.body.data.subjectMastery.find(item => item.classId === String(classBId))).toEqual(expect.objectContaining({
      assignmentsTotal: 1
    }));
    expect(response.body.data.activityHeatmap.reduce((sum, day) => sum + day.count, 0)).toBe(1);
  });

  test('returns zero-valued analytics and no motivational claim without activity', async () => {
    const studentClassId = new mongoose.Types.ObjectId('650000000000000000000012');
    installCollections({
      student: {
        _id: new mongoose.Types.ObjectId('650000000000000000000013'),
        email: 'learner@example.com',
        classes: [{ class: studentClassId, status: 'active' }]
      },
      classes: [{ _id: studentClassId, name: 'Biology', subject: 'Biology', isActive: true }]
    });
    collectionSpy = mongoose.connection.collection;

    const response = await request(app).get('/progress?classId=all&timeframe=7d');

    expect(response.status).toBe(200);
    expect(response.body.data.kpis).toEqual(expect.objectContaining({
      overallScore: null,
      scoreDelta: null,
      assignmentsCompleted: 0,
      assignmentsTotal: 0,
      assignmentsMissing: 0,
      quizzesTaken: 0,
      doubtsResolved: 0,
      studyStreak: 0
    }));
    expect(response.body.data.focusInsight).toContain('Complete an assignment or quiz');
    expect(response.body.data.focusInsight).not.toContain('on fire');
    expect(response.body.data.weakTopics).toEqual([]);
    expect(response.body.data.performanceTrend).toEqual([]);
    expect(response.body.data.milestones.every(milestone => milestone.current === 0 && !milestone.unlocked)).toBe(true);
    expect(response.body.data.activityHeatmap.every(day => day.count === 0)).toBe(true);
  });

  test('rejects unsupported timeframe values', async () => {
    const response = await request(app).get('/progress?timeframe=90d');
    expect(response.status).toBe(400);
    expect(response.body.message).toMatch(/timeframe must be/);
  });
});
