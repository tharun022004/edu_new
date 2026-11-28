const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const {
  getStudentAssignments,
  getStudentAssignment,
  submitAssignment,
  uploadSubmissionFile,
  authorizeSubmissionUpload,
  deleteSubmissionFile
} = require('../controllers/assignments');
const studentAssignmentAuth = require('../middleware/studentAssignmentAuth');

const router = express.Router();
router.use(studentAssignmentAuth);

const submissionUploadDir = path.join(process.cwd(), 'uploads', 'submissions');
if (!fs.existsSync(submissionUploadDir)) {
  fs.mkdirSync(submissionUploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, submissionUploadDir),
  filename: (req, file, cb) => {
    cb(null, `${Date.now()}-${Math.round(Math.random() * 1e9)}${path.extname(file.originalname)}`);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: parseInt(process.env.MAX_FILE_SIZE, 10) || 10485760 },
  fileFilter: (req, file, cb) => {
    const allowedExtensions = ['.pdf', '.doc', '.docx', '.ppt', '.pptx', '.xls', '.xlsx', '.txt', '.rtf', '.png', '.jpg', '.jpeg', '.gif'];
    if (allowedExtensions.includes(path.extname(file.originalname).toLowerCase())) return cb(null, true);
    cb(new Error('Unsupported submission file type'));
  }
});

// IMPORTANT: More specific routes must come first
const receiveUpload = (req, res, next) => {
  upload.single('file')(req, res, (err) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ success: false, message: 'File too large (max 10MB)' });
      }
      return res.status(400).json({ success: false, message: err.message });
    }
    if (err) {
      return res.status(400).json({ success: false, message: err.message || 'Upload failed' });
    }
    next();
  });
};

router.post('/upload/:assignmentId', authorizeSubmissionUpload, receiveUpload, uploadSubmissionFile);
router.post('/upload', (req, res) => res.status(400).json({
  success: false,
  message: 'Assignment ID is required for file uploads'
}));
router.post('/submit/:assignmentId', submitAssignment);
router.delete('/:assignmentId/files/:fileId', deleteSubmissionFile);

router.get('/:studentEmail', getStudentAssignments);
router.get('/:studentEmail/:assignmentId', getStudentAssignment);

module.exports = router;
