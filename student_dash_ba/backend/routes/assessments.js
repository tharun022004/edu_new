const express = require('express');
const multer = require('multer');
const { protect, authorize } = require('../middleware/auth');
const { 
  getAssessments, 
  getAssessment, 
  submitAssessment, 
  uploadFile, 
  deleteFile 
} = require('../controllers/assessments');

const router = express.Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: parseInt(process.env.MAX_FILE_SIZE, 10) || 10485760 }
});
const receiveUpload = (req, res, next) => {
  upload.single('file')(req, res, error => {
    if (!error) return next();
    return res.status(400).json({
      success: false,
      message: error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE'
        ? 'File too large (max 10MB)'
        : error.message
    });
  });
};

// Apply protect + role middleware to all routes
router.use(protect, authorize('student'));

// @desc    Get all assessments
// @route   GET /api/assessments
// @access  Private
router.get('/', getAssessments);

// IMPORTANT: More specific routes must come BEFORE less specific ones
// @desc    Submit assessment
// @route   POST /api/assessments/:id/submit
// @access  Private
router.post('/:id/submit', submitAssessment);

// @desc    Upload file to assessment
// @route   POST /api/assessments/:id/upload
// @access  Private
router.post('/:id/upload', receiveUpload, uploadFile);

// @desc    Delete file from assessment
// @route   DELETE /api/assessments/:id/files/:fileId
// @access  Private
router.delete('/:id/files/:fileId', deleteFile);

// @desc    Get single assessment (must come AFTER more specific routes)
// @route   GET /api/assessments/:id
// @access  Private
router.get('/:id', getAssessment);

module.exports = router;
