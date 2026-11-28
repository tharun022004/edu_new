const mongoose = require('mongoose');

const attachmentSchema = new mongoose.Schema({
  filename: String,
  originalName: String,
  mimetype: String,
  size: Number,
  path: String,
  uploadedAt: { type: Date, default: Date.now }
}, { _id: true });

const submissionSchema = new mongoose.Schema({
  student: {
    type: mongoose.Schema.ObjectId,
    ref: 'Student',
    required: true
  },
  studentEmail: { type: String, lowercase: true, trim: true },
  studentName: String,
  submittedAt: Date,
  status: {
    type: String,
    enum: ['draft', 'submitted', 'graded'],
    default: 'draft'
  },
  content: { type: String, default: '' },
  answers: [{
    questionIndex: { type: Number, required: true },
    answer: { type: String, default: '' }
  }],
  attachments: [attachmentSchema],
  score: { type: Number, min: 0 },
  feedback: String,
  isLate: { type: Boolean, default: false },
  gradedAt: Date,
  gradedBy: { type: mongoose.Schema.ObjectId, ref: 'User' }
}, { timestamps: true });

const assignmentSchema = new mongoose.Schema({
  classId: {
    type: mongoose.Schema.ObjectId,
    ref: 'Class',
    required: true,
    index: true
  },
  teacherId: {
    type: mongoose.Schema.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  title: {
    type: String,
    required: [true, 'Please add an assignment title'],
    trim: true,
    maxlength: [200, 'Title cannot be more than 200 characters']
  },
  description: {
    type: String,
    required: [true, 'Please add a description'],
    maxlength: [1000, 'Description cannot be more than 1000 characters']
  },
  topic: { type: String, trim: true, maxlength: 120 },
  dueDate: {
    type: Date,
    required: [true, 'Please add a due date']
  },
  totalPoints: {
    type: Number,
    required: [true, 'Please add total points'],
    min: [0, 'Total points cannot be negative']
  },
  status: {
    type: String,
    enum: ['draft', 'published', 'closed'],
    default: 'draft',
    index: true
  },
  attachments: [attachmentSchema],

  // Kept during the data transition so older documents and clients remain readable.
  class: { type: mongoose.Schema.ObjectId, ref: 'Class' },
  teacher: { type: mongoose.Schema.ObjectId, ref: 'User' },
  totalMarks: Number,
  type: {
    type: String,
    enum: ['Assignment', 'Quiz', 'Homework', 'Project', 'Exam'],
    default: 'Assignment'
  },
  assignmentType: {
    type: String,
    enum: ['text', 'upload', 'quiz', 'qa'],
    default: 'text'
  },
  instructions: { type: String, maxlength: 2000 },
  questions: [{
    question: { type: String, required: true },
    type: {
      type: String,
      enum: ['multiple-choice', 'true-false', 'short-answer', 'essay'],
      default: 'multiple-choice'
    },
    options: [String],
    correctAnswer: String,
    points: { type: Number, default: 1, min: 0 }
  }],
  submissions: [submissionSchema],
  settings: {
    allowLateSubmissions: { type: Boolean, default: false },
    showScoreImmediately: { type: Boolean, default: false },
    randomizeQuestions: { type: Boolean, default: false },
    timeLimit: Number
  },
  stats: {
    totalSubmissions: { type: Number, default: 0 },
    averageScore: { type: Number, default: 0 },
    highestScore: { type: Number, default: 0 },
    lowestScore: { type: Number, default: 0 }
  }
}, {
  timestamps: true,
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

assignmentSchema.pre('init', function(data) {
  data.classId = data.classId || data.class;
  data.teacherId = data.teacherId || data.teacher;
  data.totalPoints = data.totalPoints !== undefined ? data.totalPoints : data.totalMarks;
  if (data.status === 'active') data.status = 'published';
  if (data.status === 'completed' || data.status === 'archived') data.status = 'closed';
});

assignmentSchema.pre('validate', function(next) {
  this.classId = this.classId || this.class;
  this.teacherId = this.teacherId || this.teacher;
  this.totalPoints = this.totalPoints !== undefined ? this.totalPoints : this.totalMarks;
  this.class = this.classId;
  this.teacher = this.teacherId;
  this.totalMarks = this.totalPoints;
  if (this.status === 'active') this.status = 'published';
  if (this.status === 'completed' || this.status === 'archived') this.status = 'closed';
  next();
});

assignmentSchema.index({ teacherId: 1, classId: 1, status: 1, dueDate: 1 });
assignmentSchema.index({ 'submissions.student': 1 });

module.exports = mongoose.model('Assignment', assignmentSchema);
