const {
  DEADLINE_MESSAGE,
  isDeadlinePassed,
  deriveStudentStatus
} = require('../utils/assignmentLifecycle');

describe('assignment submission deadline lifecycle', () => {
  const dueDate = new Date('2026-11-28T12:00:00.000Z');

  test('the exact due instant remains open', () => {
    expect(isDeadlinePassed(dueDate, dueDate)).toBe(false);
    expect(deriveStudentStatus('draft', dueDate, dueDate)).toBe('pending');
  });

  test('draft and not-submitted work become missing strictly after the deadline', () => {
    const now = new Date('2026-11-28T12:00:00.001Z');
    expect(isDeadlinePassed(dueDate, now)).toBe(true);
    expect(deriveStudentStatus('draft', dueDate, now)).toBe('missing');
    expect(deriveStudentStatus('not_submitted', dueDate, now)).toBe('missing');
  });

  test('final submissions retain their state after the deadline', () => {
    const now = new Date('2026-11-28T12:00:00.001Z');
    expect(deriveStudentStatus('submitted', dueDate, now)).toBe('submitted');
    expect(deriveStudentStatus('graded', dueDate, now)).toBe('graded');
    expect(DEADLINE_MESSAGE).toBe('Deadline has passed. Submissions and changes are locked.');
  });
});
