jest.mock('../models/Doubt', () => ({
  create: jest.fn(),
  findOneAndUpdate: jest.fn()
}));
jest.mock('../models/Class', () => ({
  findById: jest.fn()
}));
jest.mock('../models/Student', () => ({
  findOne: jest.fn()
}));

const express = require('express');
const request = require('supertest');
const Doubt = require('../models/Doubt');
const Class = require('../models/Class');
const studentDoubtRoutes = require('../routes/studentDoubts');

const app = express();
app.use(express.json());
app.use('/student-doubts', studentDoubtRoutes);

describe('student doubt chat adapter', () => {
  beforeEach(() => jest.clearAllMocks());

  test('creates an AI-answered doubt with its topic and chat response', async () => {
    Class.findById.mockResolvedValue({ _id: 'class-1', teacher: 'teacher-1' });
    Doubt.create.mockResolvedValue({
      _id: 'doubt-1',
      status: 'answered',
      topic: 'Chapter 4',
      responses: [{ authorType: 'ai', message: 'Try factoring the expression.' }]
    });

    const response = await request(app)
      .post('/student-doubts')
      .send({
        studentEmail: 'learner@example.com',
        studentName: 'Learner',
        title: 'How do I factor this?',
        question: 'How do I factor this expression?',
        subject: 'Mathematics',
        topic: 'Chapter 4',
        classId: 'class-1',
        initialAiAnswer: 'Try factoring the expression.'
      });

    expect(response.status).toBe(201);
    expect(Doubt.create).toHaveBeenCalledWith(expect.objectContaining({
      topic: 'Chapter 4',
      status: 'answered',
      responses: [{
        author: 'AI Tutor',
        authorType: 'ai',
        message: 'Try factoring the expression.'
      }]
    }));
  });

  test('reopens an owned doubt to pending without triggering save hooks', async () => {
    const updatedDoubt = { _id: 'doubt-1', status: 'pending' };
    const populate = jest.fn().mockResolvedValue(updatedDoubt);
    Doubt.findOneAndUpdate.mockReturnValue({ populate });

    const response = await request(app)
      .patch(`/student-doubts/${encodeURIComponent('learner@example.com')}/doubt-1/status`)
      .send({ status: 'pending' });

    expect(response.status).toBe(200);
    expect(response.body.data.status).toBe('pending');
    expect(Doubt.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: 'doubt-1', 'student.email': 'learner@example.com' },
      {
        $set: { status: 'pending', isResolved: false },
        $unset: { resolvedAt: 1 }
      },
      { new: true, runValidators: true }
    );
  });

  test('records a student handoff as escalated for the teacher inbox', async () => {
    const updatedDoubt = { _id: 'doubt-1', status: 'escalated' };
    const populate = jest.fn().mockResolvedValue(updatedDoubt);
    Doubt.findOneAndUpdate.mockReturnValue({ populate });

    const response = await request(app)
      .patch(`/student-doubts/${encodeURIComponent('learner@example.com')}/doubt-1/status`)
      .send({ status: 'escalated' });

    expect(response.status).toBe(200);
    expect(response.body.data.status).toBe('escalated');
    expect(Doubt.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: 'doubt-1', 'student.email': 'learner@example.com' },
      {
        $set: { status: 'escalated', isResolved: false },
        $unset: { resolvedAt: 1 }
      },
      { new: true, runValidators: true }
    );
  });

  test('rejects unsupported status transitions', async () => {
    const response = await request(app)
      .patch(`/student-doubts/${encodeURIComponent('learner@example.com')}/doubt-1/status`)
      .send({ status: 'ai_answered' });

    expect(response.status).toBe(400);
    expect(Doubt.findOneAndUpdate).not.toHaveBeenCalled();
  });
});
