const mongoose = require('mongoose');
const Class = require('../models/Class');
const Assignment = require('../models/Assignment');
const Doubt = require('../models/Doubt');
const Attendance = require('../models/Attendance');
const StandaloneQuiz = require('../models/StandaloneQuiz');
const StandaloneQuizSubmission = require('../models/StandaloneQuizSubmission');
const { getClassReports } = require('../controllers/classReports');

const query = result => ({
  populate: jest.fn().mockReturnThis(),
  select: jest.fn().mockReturnThis(),
  lean: jest.fn().mockResolvedValue(result)
});

const response = () => ({
  status: jest.fn().mockReturnThis(),
  set: jest.fn().mockReturnThis(),
  json: jest.fn()
});

describe('GET /api/classes/:id/reports', () => {
  afterEach(() => jest.restoreAllMocks());

  test('returns computed metrics for each class student and null for unrecorded data', async () => {
    const classId = new mongoose.Types.ObjectId('650000000000000000000001');
    const teacherId = new mongoose.Types.ObjectId('650000000000000000000002');
    const studentOneId = new mongoose.Types.ObjectId('650000000000000000000003');
    const studentTwoId = new mongoose.Types.ObjectId('650000000000000000000004');
    const quizId = new mongoose.Types.ObjectId('650000000000000000000005');
    const students = [
      { _id: studentOneId, name: 'Student One', email: 'one@example.com' },
      { _id: studentTwoId, name: 'Student Two', email: 'two@example.com' }
    ];
    const classQuery = query({
      _id: classId,
      name: 'Class A',
      subject: 'Mathematics',
      grade: '10',
      students
    });
    const assignments = [
      {
        totalPoints: 50,
        submissions: [
          {
            student: studentOneId,
            studentEmail: 'one@example.com',
            status: 'graded',
            score: 45,
            submittedAt: new Date('2026-10-01T10:00:00Z'),
            gradedAt: new Date('2026-10-02T10:00:00Z')
          },
          {
            student: studentTwoId,
            studentEmail: 'two@example.com',
            status: 'submitted',
            submittedAt: new Date('2026-10-03T10:00:00Z')
          }
        ]
      },
      { totalPoints: 20, submissions: [] }
    ];
    const doubts = [
      { student: { email: 'one@example.com' } },
      { student: { email: 'one@example.com' } }
    ];
    const attendance = [{
      records: [
        { student: studentOneId, status: 'present' },
        { student: studentOneId, status: 'late' },
        { student: studentOneId, status: 'absent' }
      ]
    }];
    const quizSubmissions = [{
      quiz: quizId,
      studentEmail: 'one@example.com',
      percentage: 80,
      submittedAt: new Date('2026-09-20T10:00:00Z')
    }];

    jest.spyOn(Class, 'findOne').mockReturnValue(classQuery);
    jest.spyOn(Assignment, 'find').mockReturnValue(query(assignments));
    jest.spyOn(Doubt, 'find').mockReturnValue(query(doubts));
    jest.spyOn(Attendance, 'find').mockReturnValue(query(attendance));
    jest.spyOn(StandaloneQuiz, 'find').mockReturnValue(query([{ _id: quizId }]));
    jest.spyOn(StandaloneQuizSubmission, 'find').mockReturnValue(query(quizSubmissions));

    const res = response();
    await getClassReports({
      params: { id: String(classId) },
      user: { id: String(teacherId) }
    }, res);

    expect(Class.findOne).toHaveBeenCalledWith({ _id: String(classId), teacher: String(teacherId) });
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      success: true,
      count: 2,
      data: expect.objectContaining({
        class: expect.objectContaining({ name: 'Class A' }),
        students: [
          expect.objectContaining({
            name: 'Student One',
            metrics: expect.objectContaining({
              avgScore: 85,
              gradedItems: 2,
              doubtsAsked: 2,
              completedAssignments: 1,
              totalAssignments: 2,
              attendance: 66.7,
              attendanceSessions: 3,
              completedQuizzes: 1
            })
          }),
          expect.objectContaining({
            name: 'Student Two',
            metrics: expect.objectContaining({
              avgScore: null,
              gradedItems: 0,
              completedAssignments: 1,
              totalAssignments: 2,
              attendance: null,
              attendanceSessions: 0
            })
          })
        ]
      })
    }));
  });

  test('rejects invalid class ids before querying MongoDB', async () => {
    const findOne = jest.spyOn(Class, 'findOne');
    const res = response();

    await getClassReports({ params: { id: 'not-an-object-id' }, user: { id: 'teacher' } }, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(findOne).not.toHaveBeenCalled();
  });

  test('returns 404 when the class does not belong to the teacher', async () => {
    jest.spyOn(Class, 'findOne').mockReturnValue(query(null));
    const res = response();

    await getClassReports({
      params: { id: '650000000000000000000001' },
      user: { id: '650000000000000000000002' }
    }, res);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({
      success: false,
      message: 'Class not found'
    });
  });
});
