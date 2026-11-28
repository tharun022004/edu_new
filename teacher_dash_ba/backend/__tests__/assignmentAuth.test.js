jest.mock('../models/User', () => ({
  findById: jest.fn()
}));

const jwt = require('jsonwebtoken');
const User = require('../models/User');
const authenticateStudent = require('../middleware/studentAssignmentAuth');

describe('student assignment proxy authentication', () => {
  const previousSecret = process.env.STUDENT_JWT_SECRET;

  beforeAll(() => {
    process.env.STUDENT_JWT_SECRET = 'test-student-jwt-secret';
  });

  afterAll(() => {
    if (previousSecret === undefined) delete process.env.STUDENT_JWT_SECRET;
    else process.env.STUDENT_JWT_SECRET = previousSecret;
  });

  beforeEach(() => jest.clearAllMocks());

  test('rejects identity supplied without a bearer token', async () => {
    const res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn()
    };

    await authenticateStudent({ headers: {} }, res, jest.fn());

    expect(res.status).toHaveBeenCalledWith(401);
    expect(User.findById).not.toHaveBeenCalled();
  });

  test('attaches the verified active student identity', async () => {
    const student = { _id: 'student-1', email: 'learner@example.com', role: 'student', isActive: true };
    User.findById.mockReturnValue({ select: jest.fn().mockResolvedValue(student) });
    const token = jwt.sign({ id: 'student-1', role: 'student' }, process.env.STUDENT_JWT_SECRET);
    const req = { headers: { authorization: `Bearer ${token}` } };
    const next = jest.fn();

    await authenticateStudent(req, {}, next);

    expect(req.assignmentStudent).toBe(student);
    expect(next).toHaveBeenCalledTimes(1);
  });
});
