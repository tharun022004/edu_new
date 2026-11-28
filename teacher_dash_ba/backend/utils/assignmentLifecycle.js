const DEADLINE_MESSAGE = 'Deadline has passed. Submissions and changes are locked.';

function isDeadlinePassed(dueDate, now = new Date()) {
  return now > new Date(dueDate);
}

function deriveStudentStatus(submissionStatus, dueDate, now = new Date()) {
  if (submissionStatus === 'submitted' || submissionStatus === 'graded') return submissionStatus;
  return isDeadlinePassed(dueDate, now) ? 'missing' : 'pending';
}

module.exports = {
  DEADLINE_MESSAGE,
  isDeadlinePassed,
  deriveStudentStatus
};
