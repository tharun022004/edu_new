const teacherApiUrl = () => (process.env.TEACHER_API_URL || 'http://localhost:5001').replace(/\/$/, '');
const authenticatedHeaders = req => ({
  'Content-Type': 'application/json',
  Authorization: req.headers.authorization
});

async function proxyTeacherRequest(req, res, url, options = {}) {
  try {
    const response = await fetch(url, options);
    const payload = await response.json().catch(() => ({}));
    return res.status(response.status).json(payload);
  } catch (error) {
    return res.status(502).json({
      success: false,
      message: 'Teacher assignment service is unavailable',
      error: error.message
    });
  }
}

exports.getAssessments = async (req, res) => {
  const query = new URLSearchParams();
  ['classId', 'status'].forEach(key => {
    if (req.query[key]) query.set(key, req.query[key]);
  });
  const suffix = query.toString() ? `?${query.toString()}` : '';
  const email = encodeURIComponent(req.user.email);
  return proxyTeacherRequest(req, res,
    `${teacherApiUrl()}/api/assignments/student/${email}${suffix}`,
    { headers: authenticatedHeaders(req) }
  );
};

exports.getAssessment = async (req, res) => {
  const email = encodeURIComponent(req.user.email);
  return proxyTeacherRequest(req, res,
    `${teacherApiUrl()}/api/assignments/student/${email}/${encodeURIComponent(req.params.id)}`,
    { headers: authenticatedHeaders(req) }
  );
};

exports.submitAssessment = async (req, res) => {
  const payload = {
    ...req.body,
    studentEmail: req.user.email,
    studentName: req.user.fullName || req.user.name
  };
  return proxyTeacherRequest(req, res,
    `${teacherApiUrl()}/api/assignments/student/submit/${encodeURIComponent(req.params.id)}`,
    {
      method: 'POST',
      headers: authenticatedHeaders(req),
      body: JSON.stringify(payload)
    }
  );
};

exports.uploadFile = async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ success: false, message: 'Please select a file to upload' });
  }
  const email = encodeURIComponent(req.user.email);
  const form = new FormData();
  form.append('file', new Blob([req.file.buffer], { type: req.file.mimetype }), req.file.originalname);
  return proxyTeacherRequest(req, res,
    `${teacherApiUrl()}/api/assignments/student/upload/${encodeURIComponent(req.params.id)}?studentEmail=${email}`,
    { method: 'POST', headers: { Authorization: req.headers.authorization }, body: form }
  );
};

exports.deleteFile = async (req, res) => {
  const email = encodeURIComponent(req.user.email);
  return proxyTeacherRequest(req, res,
    `${teacherApiUrl()}/api/assignments/student/${encodeURIComponent(req.params.id)}/files/${encodeURIComponent(req.params.fileId)}?studentEmail=${email}`,
    { method: 'DELETE', headers: { Authorization: req.headers.authorization } }
  );
};
