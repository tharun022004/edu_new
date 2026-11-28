const mongoose = require('mongoose');
const Assignment = require('../models/Assignment');

describe('canonical assignment model', () => {
  const validAssignment = () => ({
    title: 'Cell structure',
    description: 'Complete the cell structure worksheet.',
    dueDate: new Date('2026-12-01T10:00:00.000Z'),
    totalPoints: 20,
    classId: new mongoose.Types.ObjectId(),
    teacherId: new mongoose.Types.ObjectId()
  });

  test('uses canonical fields and maps legacy published status', async () => {
    const assignment = new Assignment({ ...validAssignment(), status: 'active' });
    await assignment.validate();

    expect(assignment.status).toBe('published');
    expect(assignment.classId.toString()).toBe(assignment.class.toString());
    expect(assignment.teacherId.toString()).toBe(assignment.teacher.toString());
    expect(assignment.totalPoints).toBe(assignment.totalMarks);
  });

  test('requires a class and teacher', async () => {
    const assignment = new Assignment({
      title: 'Cell structure',
      description: 'Complete the cell structure worksheet.',
      dueDate: new Date('2026-12-01T10:00:00.000Z'),
      totalPoints: 20
    });

    await expect(assignment.validate()).rejects.toMatchObject({
      errors: expect.objectContaining({
        classId: expect.any(Object),
        teacherId: expect.any(Object)
      })
    });
  });
});
