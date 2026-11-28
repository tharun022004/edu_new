jest.mock('../models/Assignment', () => ({
  create: jest.fn(),
  findById: jest.fn(),
  findOne: jest.fn()
}));
jest.mock('../models/Class', () => ({
  findOne: jest.fn(),
  findById: jest.fn()
}));
jest.mock('../models/Student', () => ({
  findOne: jest.fn()
}));
jest.mock('../models/User', () => ({
  findOne: jest.fn()
}));

const Assignment = require('../models/Assignment');
const Class = require('../models/Class');
const Student = require('../models/Student');
const User = require('../models/User');
const controller = require('../controllers/assignments');
const express = require('express');
const request = require('supertest');
const { validateAssignment, validate } = require('../middleware/validation');

function responseMock() {
  const res = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
}

function mockEnrolledStudent(assignment, dueDate) {
  const student = { _id: 'student-1', email: 'learner@example.com', name: 'Learner' };
  User.findOne.mockReturnValue({ select: jest.fn().mockResolvedValue({ _id: 'user-1', email: student.email }) });
  Student.findOne.mockReturnValue({ select: jest.fn().mockResolvedValue(student) });
  Assignment.findById.mockResolvedValue({ ...assignment, dueDate });
  Class.findById.mockReturnValue({
    populate: jest.fn().mockResolvedValue({ _id: 'class-1', isActive: true, students: [student] })
  });
}

describe('assignment controller visibility and deadline enforcement', () => {
  beforeEach(() => jest.clearAllMocks());

  test('creates an assignment using the frontend payload and returns 201', async () => {
    const teacherId = 'teacher-1';
    const classId = 'class-1';
    const payload = {
      classId,
      title: 'Cell structure worksheet',
      topic: 'Cell biology',
      description: 'Complete the worksheet about cell structure.',
      instructions: 'Answer each question in complete sentences.',
      dueDate: new Date(Date.now() + 60_000).toISOString(),
      totalPoints: 25,
      status: 'draft',
      type: 'Assignment',
      assignmentType: 'text',
      attachments: [{
        filename: 'worksheet.pdf',
        originalName: 'worksheet.pdf',
        mimetype: 'application/pdf',
        size: 1024,
        path: '/uploads/content/worksheet.pdf'
      }],
      questions: []
    };
    const classItem = {
      _id: classId,
      teacher: teacherId,
      stats: { totalAssignments: 0 },
      save: jest.fn().mockResolvedValue(undefined)
    };
    const populatedClass = { _id: classId, name: 'Biology', students: [] };
    const createdAssignment = {
      ...payload,
      _id: 'assignment-1',
      teacherId,
      submissions: []
    };
    Class.findOne.mockResolvedValue(classItem);
    Class.findById.mockReturnValue({
      populate: jest.fn().mockResolvedValue(populatedClass)
    });
    Assignment.create.mockResolvedValue(createdAssignment);

    const app = express();
    app.use(express.json());
    app.use((req, res, next) => {
      req.user = { id: teacherId };
      next();
    });
    app.post('/assignments', validateAssignment, validate, controller.createAssignment);

    const response = await request(app).post('/assignments').send(payload);

    expect(response.status).toBe(201);
    expect(response.body.success).toBe(true);
    expect(Assignment.create).toHaveBeenCalledWith(expect.objectContaining({
      classId,
      teacherId,
      totalPoints: 25,
      attachments: payload.attachments
    }));
    expect(classItem.save).toHaveBeenCalled();
  });

  test.each(['submitted', 'draft'])('rejects %s changes after the deadline with 403', async status => {
    mockEnrolledStudent(
      { _id: 'assignment-1', classId: 'class-1', status: 'published', submissions: [] },
      new Date(Date.now() - 1000)
    );
    const res = responseMock();

    await controller.submitAssignment({
      params: { assignmentId: 'assignment-1' },
      body: { studentEmail: 'learner@example.com', status }
    }, res);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({
      success: false,
      message: 'Deadline has passed. Submissions and changes are locked.'
    });
  });

  test('does not expose draft content in the teacher work list', async () => {
    const roster = [
      { _id: 'student-1', name: 'Turned In', email: 'turned@example.com' },
      { _id: 'student-2', name: 'Draft', email: 'draft@example.com' },
      { _id: 'student-3', name: 'Pending', email: 'pending@example.com' }
    ];
    const submitted = {
      _id: 'submission-1',
      student: 'student-1',
      studentEmail: 'turned@example.com',
      status: 'submitted',
      content: 'final answer',
      submittedAt: new Date(),
      toObject() { return { ...this }; }
    };
    const draft = {
      _id: 'submission-2',
      student: 'student-2',
      studentEmail: 'draft@example.com',
      status: 'draft',
      content: 'private draft'
    };
    Assignment.findOne.mockResolvedValue({
      _id: 'assignment-1',
      dueDate: new Date(Date.now() + 60_000),
      classId: 'class-1',
      submissions: [submitted, draft]
    });
    Class.findById.mockReturnValue({ populate: jest.fn().mockResolvedValue({ students: roster }) });
    const res = responseMock();

    await controller.getSubmissions({ params: { id: 'assignment-1' }, user: { id: 'teacher-1' } }, res);

    const rows = res.json.mock.calls[0][0].data;
    expect(rows.map(row => row.status)).toEqual(['submitted', 'assigned', 'assigned']);
    expect(rows[0].submission.content).toBe('final answer');
    expect(rows[1].submission).toBeNull();
    expect(JSON.stringify(rows)).not.toContain('private draft');
  });

  test('hides answer keys and class roster details from students', async () => {
    const student = { _id: 'student-1', email: 'learner@example.com', name: 'Learner' };
    const assignment = {
      _id: 'assignment-1',
      classId: 'class-1',
      teacherId: 'teacher-1',
      status: 'published',
      dueDate: new Date(Date.now() + 60_000),
      submissions: [],
      questions: [{ question: 'What is 2 + 2?', correctAnswer: '4', points: 2 }],
      toObject() {
        return {
          ...this,
          questions: this.questions.map(question => ({ ...question }))
        };
      }
    };
    Student.findOne.mockReturnValue({ select: jest.fn().mockResolvedValue(student) });
    Assignment.findById.mockResolvedValue(assignment);
    Class.findById.mockReturnValue({
      populate: jest.fn().mockResolvedValue({
        _id: 'class-1',
        isActive: true,
        name: 'Math',
        subject: 'Mathematics',
        students: [student]
      })
    });
    const res = responseMock();

    await controller.getStudentAssignment({
      params: { studentEmail: student.email, assignmentId: assignment._id },
      assignmentStudent: { ...student, role: 'student' }
    }, res);

    const result = res.json.mock.calls[0][0].data;
    expect(result.questions[0]).not.toHaveProperty('correctAnswer');
    expect(result.class.students).toBeUndefined();
    expect(result.submissions).toBeUndefined();
  });
});
