jest.mock('../models/Doubt', () => ({
  find: jest.fn(),
  findOne: jest.fn(),
  findOneAndUpdate: jest.fn(),
  countDocuments: jest.fn()
}));
jest.mock('../models/Class', () => ({
  find: jest.fn()
}));

const express = require('express');
const request = require('supertest');
const Doubt = require('../models/Doubt');
const Class = require('../models/Class');
const doubtRoutes = require('../routes/doubts');

const app = express();
app.use(express.json());
app.use((req, res, next) => {
  req.user = { id: 'teacher-1', fullName: 'Teacher' };
  next();
});
app.use('/doubts', doubtRoutes);

const mockTeacherClasses = ids => {
  Class.find.mockReturnValue({
    select: jest.fn().mockResolvedValue(ids.map(_id => ({ _id })))
  });
};

const mockDoubtQuery = doubt => {
  const query = {
    populate: jest.fn().mockReturnThis(),
    sort: jest.fn().mockResolvedValue(doubt)
  };
  Doubt.find.mockReturnValue(query);
  return query;
};

describe('teacher doubt workspace API', () => {
  beforeEach(() => jest.clearAllMocks());

  test('returns full AI and class context for all teacher classes', async () => {
    mockTeacherClasses(['class-1']);
    const doubt = {
      _id: 'doubt-1',
      status: 'escalated',
      topic: 'Chapter 4',
      class: { _id: 'class-1', name: 'Algebra' },
      responses: [{ authorType: 'ai', message: 'Try factoring first.' }],
      toObject() {
        return {
          _id: this._id,
          status: this.status,
          topic: this.topic,
          class: this.class,
          responses: this.responses
        };
      }
    };
    const query = mockDoubtQuery([doubt]);

    const response = await request(app).get('/doubts');

    expect(response.status).toBe(200);
    expect(Doubt.find).toHaveBeenCalledWith({ class: { $in: ['class-1'] } });
    expect(query.populate).toHaveBeenCalledWith('class', 'name subject grade');
    expect(response.body.data[0]).toEqual(expect.objectContaining({
      topic: 'Chapter 4',
      status: 'escalated',
      aiResponse: 'Try factoring first.',
      responses: [{ authorType: 'ai', message: 'Try factoring first.' }]
    }));
  });

  test('returns full thread data for an authorized class-scoped query', async () => {
    mockTeacherClasses(['class-1']);
    const query = mockDoubtQuery([]);

    const response = await request(app).get('/doubts?class=class-1');

    expect(response.status).toBe(200);
    expect(Doubt.find).toHaveBeenCalledWith({ class: 'class-1' });
    expect(query.populate).toHaveBeenCalledWith('class', 'name subject grade');
    expect(response.body.data).toEqual([]);
  });

  test('scopes class-filtered inbox queries to the requesting teacher', async () => {
    mockTeacherClasses(['class-1']);

    const response = await request(app).get('/doubts?class=class-2');

    expect(response.status).toBe(403);
    expect(Doubt.find).not.toHaveBeenCalled();
  });

  test('allows teachers to resolve and reopen an owned doubt', async () => {
    mockTeacherClasses(['class-1']);
    const doubt = {
      _id: 'doubt-1',
      class: { _id: 'class-1', name: 'Algebra' },
      save: jest.fn().mockResolvedValue(undefined),
      toObject() {
        return {
          _id: this._id,
          class: this.class,
          status: this.status,
          isResolved: this.isResolved
        };
      }
    };
    Doubt.findOne.mockReturnValue({
      populate: jest.fn().mockResolvedValue(doubt)
    });

    const resolved = await request(app)
      .patch('/doubts/doubt-1/status')
      .send({ status: 'resolved' });

    expect(resolved.status).toBe(200);
    expect(resolved.body.data.status).toBe('resolved');
    expect(doubt.isResolved).toBe(true);

    const reopened = await request(app)
      .patch('/doubts/doubt-1/status')
      .send({ status: 'pending' });

    expect(reopened.status).toBe(200);
    expect(reopened.body.data.status).toBe('pending');
    expect(doubt.isResolved).toBe(false);
  });

  test('rejects unsupported teacher status transitions', async () => {
    const response = await request(app)
      .patch('/doubts/doubt-1/status')
      .send({ status: 'escalated' });

    expect(response.status).toBe(400);
    expect(Class.find).not.toHaveBeenCalled();
  });
});
