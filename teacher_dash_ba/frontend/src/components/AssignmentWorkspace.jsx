import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowLeft,
  Check,
  ChevronDown,
  Clock3,
  FileText,
  Loader2,
  MessageSquareText,
  Paperclip,
  Plus,
  Search,
  Send,
  Trash2,
  X
} from 'lucide-react';
import apiService from '../services/api';

const STATUS_FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'published', label: 'Published' },
  { value: 'draft', label: 'Draft' },
  { value: 'closed', label: 'Closed' }
];

const WORK_FILTERS = [
  { value: 'all', label: 'All Students' },
  { value: 'submitted', label: 'Turned In' },
  { value: 'graded', label: 'Graded' },
  { value: 'missing', label: 'Missing' },
  { value: 'assigned', label: 'Assigned' }
];

const statusClass = {
  published: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  draft: 'bg-slate-100 text-slate-700 ring-slate-200',
  closed: 'bg-rose-50 text-rose-700 ring-rose-200',
  submitted: 'bg-blue-50 text-blue-700 ring-blue-200',
  graded: 'bg-violet-50 text-violet-700 ring-violet-200',
  missing: 'bg-rose-50 text-rose-700 ring-rose-200',
  assigned: 'bg-amber-50 text-amber-700 ring-amber-200'
};
const countClass = {
  emerald: 'text-emerald-700',
  amber: 'text-amber-700',
  blue: 'text-blue-700'
};

const toId = value => String(value?._id || value || '');
const dueDateValue = value => {
  if (!value) return '';
  const date = new Date(value);
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
};
const formatDate = value => value
  ? new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
  : 'No due date';

const teacherOrigin = () => {
  const configured = import.meta.env.VITE_API_URL || 'http://localhost:5001/api';
  return configured.replace(/\/api\/?$/, '').replace(/\/$/, '');
};

function attachmentUrl(filePath, defaultFolder = 'content') {
  if (!filePath) return '';
  if (/^https?:\/\//i.test(filePath)) return filePath;
  const normalized = String(filePath).replace(/\\/g, '/');
  const uploadsIndex = normalized.toLowerCase().lastIndexOf('uploads/');
  const relativePath = uploadsIndex >= 0
    ? normalized.slice(uploadsIndex)
    : `uploads/${defaultFolder}/${normalized.split('/').pop()}`;
  return `${teacherOrigin()}/${relativePath.replace(/^\/+/, '')}`;
}

function StatusBadge({ status }) {
  const label = status === 'published' ? 'Published'
    : status === 'submitted' ? 'Turned In'
      : status?.charAt(0).toUpperCase() + status?.slice(1);
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${statusClass[status] || statusClass.draft}`}>
      {label || 'Draft'}
    </span>
  );
}

const AssignmentWorkspace = ({ classId }) => {
  const [assignments, setAssignments] = useState([]);
  const [classes, setClasses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState(classId || 'all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [activeDetailTab, setActiveDetailTab] = useState('instructions');
  const [submissions, setSubmissions] = useState([]);
  const [workFilter, setWorkFilter] = useState('all');
  const [workSearch, setWorkSearch] = useState('');
  const [expandedRow, setExpandedRow] = useState('');
  const [gradeDraft, setGradeDraft] = useState({ score: '', feedback: '' });
  const [grading, setGrading] = useState(false);
  const [notice, setNotice] = useState('');
  const [modalError, setModalError] = useState('');
  const [formErrors, setFormErrors] = useState([]);
  const [form, setForm] = useState({
    title: '',
    description: '',
    instructions: '',
    topic: '',
    dueDate: '',
    totalPoints: 100,
    status: 'draft',
    type: 'Assignment',
    assignmentType: 'text',
    classId: classId || ''
  });

  const refreshAssignments = useCallback(async () => {
    const query = classId ? `?classId=${encodeURIComponent(classId)}` : '';
    const response = await apiService.getAssignments(query);
    setAssignments(Array.isArray(response.data) ? response.data : []);
  }, [classId]);

  useEffect(() => {
    setClassFilter(classId || 'all');
    let active = true;
    const load = async () => {
      setLoading(true);
      setError('');
      try {
        const [assignmentResponse, classResponse] = await Promise.all([
          apiService.getAssignments(classId ? `?classId=${encodeURIComponent(classId)}` : ''),
          classId ? Promise.resolve({ data: [] }) : apiService.getClasses()
        ]);
        if (!active) return;
        setAssignments(Array.isArray(assignmentResponse.data) ? assignmentResponse.data : []);
        setClasses(Array.isArray(classResponse.data) ? classResponse.data : []);
      } catch (loadError) {
        if (active) setError(loadError.message || 'Could not load assignments.');
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => { active = false; };
  }, [classId]);

  const filteredAssignments = useMemo(() => assignments.filter(assignment => {
    const classValue = assignment.classId || assignment.class;
    const matchesClass = classId || classFilter === 'all' || toId(classValue) === classFilter;
    const matchesStatus = statusFilter === 'all' || assignment.status === statusFilter;
    const text = `${assignment.title || ''} ${assignment.topic || ''} ${classValue?.name || ''}`.toLowerCase();
    return matchesClass && matchesStatus && text.includes(search.toLowerCase());
  }), [assignments, classFilter, classId, search, statusFilter]);

  const resetForm = () => {
    setForm({
      title: '',
      description: '',
      instructions: '',
      topic: '',
      dueDate: '',
      totalPoints: 100,
      status: 'draft',
      type: 'Assignment',
      assignmentType: 'text',
      classId: classId || ''
    });
    setEditing(null);
    setSelectedFiles([]);
    setModalError('');
    setFormErrors([]);
  };

  const startCreate = () => {
    resetForm();
    setShowForm(true);
  };

  const startEdit = assignment => {
    setModalError('');
    setFormErrors([]);
    setEditing(assignment);
    setSelectedFiles([]);
    setForm({
      title: assignment.title || '',
      description: assignment.description || '',
      instructions: assignment.instructions || '',
      topic: assignment.topic || '',
      dueDate: dueDateValue(assignment.dueDate),
      totalPoints: assignment.totalPoints ?? assignment.totalMarks ?? 100,
      status: assignment.status || 'draft',
      type: assignment.type || 'Assignment',
      assignmentType: assignment.assignmentType || 'text',
      classId: toId(assignment.classId || assignment.class)
    });
    setShowForm(true);
  };

  const uploadTeacherFiles = async files => {
    const attachments = [];
    for (const file of files) {
      const payload = new FormData();
      payload.append('file', file);
      payload.append('addToAi', 'false');
      payload.append('skipPdfExtraction', 'true');
      const response = await apiService.uploadContentFile(payload);
      const uploaded = response.data;
      attachments.push({
        filename: uploaded.filename,
        originalName: uploaded.originalName || file.name,
        mimetype: uploaded.mimetype || file.type,
        size: uploaded.size || file.size,
        path: uploaded.url || uploaded.path
      });
    }
    return attachments;
  };

  const saveAssignment = async event => {
    event.preventDefault();
    setModalError('');
    setFormErrors([]);
    if (!classId && !form.classId) {
      setModalError('Select a class before saving this assignment.');
      setFormErrors([{ field: 'classId', msg: 'A class is required.' }]);
      return;
    }
    const points = Number(form.totalPoints);
    const localErrors = [];
    if (!form.dueDate || Number.isNaN(new Date(form.dueDate).getTime())) {
      localErrors.push({ field: 'dueDate', msg: 'Enter a valid due date.' });
    }
    if (!Number.isFinite(points) || points < 0 || points > 1000) {
      localErrors.push({ field: 'totalPoints', msg: 'Total points must be between 0 and 1000.' });
    }
    if (form.title.trim().length < 2 || form.title.trim().length > 200) {
      localErrors.push({ field: 'title', msg: 'Title must be between 2 and 200 characters.' });
    }
    if (form.description.trim().length < 10 || form.description.trim().length > 1000) {
      localErrors.push({ field: 'description', msg: 'Description must be between 10 and 1000 characters.' });
    }
    if (form.topic.trim().length > 120) {
      localErrors.push({ field: 'topic', msg: 'Topic cannot be more than 120 characters.' });
    }
    if (form.instructions.trim().length > 2000) {
      localErrors.push({ field: 'instructions', msg: 'Instructions cannot be more than 2000 characters.' });
    }
    if (localErrors.length) {
      setModalError('Please correct the following fields.');
      setFormErrors(localErrors);
      return;
    }
    setSaving(true);
    setNotice('');
    try {
      const uploadedAttachments = await uploadTeacherFiles(selectedFiles);
      const payload = {
        title: form.title.trim(),
        description: form.description.trim(),
        instructions: form.instructions.trim(),
        topic: form.topic.trim(),
        dueDate: new Date(form.dueDate).toISOString(),
        totalPoints: Number(form.totalPoints),
        status: form.status,
        type: form.type,
        assignmentType: form.assignmentType,
        classId: classId || form.classId,
        attachments: [...(editing?.attachments || []), ...uploadedAttachments],
        questions: editing?.questions || []
      };
      if (editing) {
        await apiService.updateAssignment(editing._id, payload);
      } else {
        await apiService.createAssignment(payload);
      }
      await refreshAssignments();
      if (detail && editing?._id === detail._id) {
        const response = await apiService.getAssignment(detail._id);
        setDetail(response.data);
      }
      setShowForm(false);
      resetForm();
      setNotice(editing ? 'Assignment updated.' : 'Assignment created.');
    } catch (saveError) {
      const errors = Array.isArray(saveError.errors) ? saveError.errors : [];
      setModalError(errors.length ? 'Please correct the following fields.' : (saveError.message || 'Could not save the assignment.'));
      setFormErrors(errors);
    } finally {
      setSaving(false);
    }
  };

  const changeAssignmentStatus = async (assignment, status) => {
    try {
      await apiService.updateAssignment(assignment._id, { status });
      await refreshAssignments();
      if (detail?._id === assignment._id) {
        const response = await apiService.getAssignment(assignment._id);
        setDetail(response.data);
      }
      setNotice(status === 'published' ? 'Assignment published.' : 'Assignment closed.');
    } catch (statusError) {
      setNotice(statusError.message || 'Could not update assignment status.');
    }
  };

  const deleteAssignment = async assignment => {
    if (!window.confirm(`Delete "${assignment.title}" and its submissions?`)) return;
    try {
      await apiService.deleteAssignment(assignment._id);
      if (detail?._id === assignment._id) setDetail(null);
      await refreshAssignments();
      setNotice('Assignment deleted.');
    } catch (deleteError) {
      setNotice(deleteError.message || 'Could not delete the assignment.');
    }
  };

  const openDetail = async assignment => {
    setDetailLoading(true);
    setDetail(null);
    setActiveDetailTab('instructions');
    setExpandedRow('');
    setNotice('');
    try {
      const [assignmentResponse, submissionResponse] = await Promise.all([
        apiService.getAssignment(assignment._id),
        apiService.getAssignmentSubmissions(assignment._id)
      ]);
      setDetail(assignmentResponse.data);
      setSubmissions(Array.isArray(submissionResponse.data) ? submissionResponse.data : []);
    } catch (detailError) {
      setNotice(detailError.message || 'Could not open assignment.');
    } finally {
      setDetailLoading(false);
    }
  };

  const openWork = row => {
    if (!row.submission) return;
    setExpandedRow(expandedRow === row._id ? '' : row._id);
    setGradeDraft({
      score: row.score ?? row.submission.score ?? '',
      feedback: row.feedback || row.submission.feedback || ''
    });
  };

  const returnGrade = async row => {
    const score = Number(gradeDraft.score);
    const totalPoints = Number(detail.totalPoints ?? detail.totalMarks ?? 0);
    if (!Number.isFinite(score) || score < 0 || score > totalPoints) {
      setNotice(`Score must be between 0 and ${totalPoints}.`);
      return;
    }
    setGrading(true);
    setNotice('');
    try {
      await apiService.gradeSubmission(detail._id, row.submission?._id || row._id, {
        score,
        feedback: gradeDraft.feedback
      });
      const response = await apiService.getAssignmentSubmissions(detail._id);
      setSubmissions(Array.isArray(response.data) ? response.data : []);
      await refreshAssignments();
      setNotice('Grade returned to student.');
    } catch (gradeError) {
      setNotice(gradeError.message || 'Could not return grade.');
    } finally {
      setGrading(false);
    }
  };

  const visibleSubmissions = useMemo(() => submissions.filter(row => {
    const student = row.student || {};
    const searchText = `${student.name || ''} ${student.email || ''}`.toLowerCase();
    const matchesSearch = searchText.includes(workSearch.toLowerCase());
    const matchesStatus = workFilter === 'all'
      || (workFilter === 'submitted' && row.status === 'submitted')
      || row.status === workFilter;
    return matchesSearch && matchesStatus;
  }), [submissions, workFilter, workSearch]);

  const renderAssignmentList = () => (
    <div className="space-y-6">
      <header className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Assignments</h1>
          <p className="mt-1 text-sm text-slate-600">
            {classId ? 'Assignments for this class.' : 'Plan work and review student progress across your classes.'}
          </p>
        </div>
        <button onClick={startCreate} className="inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700">
          <Plus className="h-4 w-4" /> Create assignment
        </button>
      </header>

      <section className="grid gap-3 sm:grid-cols-3">
        {[
          ['Published', assignments.filter(item => item.status === 'published').length, 'emerald'],
          ['Drafts', assignments.filter(item => item.status === 'draft').length, 'amber'],
          ['Turned in', assignments.reduce((total, item) => total + (item.rosterStats?.turnedIn || 0), 0), 'blue']
        ].map(([label, count, color]) => (
          <div key={label} className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-sm text-slate-500">{label}</p>
            <p className={`mt-1 text-2xl font-bold ${countClass[color]}`}>{count}</p>
          </div>
        ))}
      </section>

      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-slate-200 p-4 lg:flex-row lg:items-center">
          <label className="relative min-w-48 flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search title, topic, or class" className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100" />
          </label>
          {!classId && (
            <label className="relative">
              <select value={classFilter} onChange={event => setClassFilter(event.target.value)} className="min-w-44 appearance-none rounded-lg border border-slate-300 bg-white px-3 py-2 pr-9 text-sm">
                <option value="all">All Classes</option>
                {classes.map(item => <option key={item._id} value={item._id}>{item.name}</option>)}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            </label>
          )}
          <label className="relative">
            <select value={statusFilter} onChange={event => setStatusFilter(event.target.value)} className="min-w-40 appearance-none rounded-lg border border-slate-300 bg-white px-3 py-2 pr-9 text-sm">
              {STATUS_FILTERS.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
            <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          </label>
        </div>

        {error ? (
          <div className="p-8 text-center text-sm text-rose-700">{error}</div>
        ) : loading ? (
          <div className="flex justify-center p-12"><Loader2 className="h-7 w-7 animate-spin text-indigo-600" /></div>
        ) : filteredAssignments.length === 0 ? (
          <div className="p-12 text-center">
            <FileText className="mx-auto h-10 w-10 text-slate-300" />
            <p className="mt-3 font-semibold text-slate-700">No assignments match these filters</p>
            <p className="mt-1 text-sm text-slate-500">Create an assignment or adjust your search.</p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredAssignments.map(assignment => {
              const classItem = assignment.classId || assignment.class;
              const stats = assignment.rosterStats || {};
              const isPastDue = new Date(assignment.dueDate) < new Date();
              return (
                <article key={assignment._id} className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-semibold text-slate-900">{assignment.title}</h2>
                      <span className="rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700">{classItem?.name || 'Class'}</span>
                      {assignment.topic && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-600">{assignment.topic}</span>}
                      <StatusBadge status={assignment.status} />
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1"><Clock3 className="h-3.5 w-3.5" /> Due {formatDate(assignment.dueDate)}</span>
                      {isPastDue && assignment.status === 'published' && <span className="font-medium text-rose-600">Deadline passed</span>}
                      <span>{assignment.totalPoints ?? assignment.totalMarks ?? 0} points</span>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs">
                      <span className="text-blue-700">Turned In <strong>{stats.turnedIn || 0}</strong></span>
                      <span className="text-violet-700">Graded <strong>{stats.graded || 0}</strong></span>
                      <span className="text-rose-700">Missing <strong>{stats.missing || 0}</strong></span>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <button onClick={() => openDetail(assignment)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">View</button>
                    <button onClick={() => startEdit(assignment)} title="Edit" className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50">Edit</button>
                    {(assignment.status === 'draft' || assignment.status === 'closed') && <button onClick={() => changeAssignmentStatus(assignment, 'published')} className="rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-700">{assignment.status === 'closed' ? 'Reopen' : 'Publish'}</button>}
                    {assignment.status === 'published' && <button onClick={() => changeAssignmentStatus(assignment, 'closed')} className="rounded-lg border border-rose-200 px-3 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-50">Close</button>}
                    <button onClick={() => deleteAssignment(assignment)} aria-label={`Delete ${assignment.title}`} className="rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600"><Trash2 className="h-4 w-4" /></button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );

  const renderDetail = () => {
    if (detailLoading) return <div className="flex justify-center py-24"><Loader2 className="h-8 w-8 animate-spin text-indigo-600" /></div>;
    if (!detail) return null;
    const classItem = detail.classId || detail.class;
    const totalPoints = detail.totalPoints ?? detail.totalMarks ?? 0;
    const stats = {
      turnedIn: submissions.filter(row => row.status === 'submitted').length,
      graded: submissions.filter(row => row.status === 'graded').length,
      missing: submissions.filter(row => row.status === 'missing').length,
      pending: submissions.filter(row => row.status === 'assigned').length
    };
    return (
      <div className="space-y-5">
        <button onClick={() => setDetail(null)} className="inline-flex items-center gap-2 text-sm font-semibold text-indigo-700 hover:text-indigo-900"><ArrowLeft className="h-4 w-4" /> All assignments</button>
        <header className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2"><h1 className="text-2xl font-bold text-slate-900">{detail.title}</h1><StatusBadge status={detail.status} /></div>
              <p className="mt-2 text-sm text-slate-600">{classItem?.name || 'Class'} · Due {formatDate(detail.dueDate)} · {totalPoints} points</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button onClick={() => startEdit(detail)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700">Edit</button>
              {(detail.status === 'draft' || detail.status === 'closed') && <button onClick={() => changeAssignmentStatus(detail, 'published')} className="rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white">{detail.status === 'closed' ? 'Reopen' : 'Publish'}</button>}
              {detail.status === 'published' && <button onClick={() => changeAssignmentStatus(detail, 'closed')} className="rounded-lg border border-rose-200 px-3 py-2 text-sm font-semibold text-rose-700">Close</button>}
              <button onClick={() => deleteAssignment(detail)} className="rounded-lg border border-rose-200 px-3 py-2 text-sm font-semibold text-rose-700">Delete</button>
            </div>
          </div>
          <div className="mt-5 grid grid-cols-3 gap-3 border-t border-slate-100 pt-4 text-center">
            <div><p className="text-xl font-bold text-blue-700">{stats.turnedIn || 0}</p><p className="text-xs text-slate-500">Turned In</p></div>
            <div><p className="text-xl font-bold text-violet-700">{stats.graded || 0}</p><p className="text-xs text-slate-500">Graded</p></div>
            <div><p className="text-xl font-bold text-rose-700">{stats.missing || 0}</p><p className="text-xs text-slate-500">Missing</p></div>
          </div>
        </header>

        <div className="flex gap-2 border-b border-slate-200">
          {[['instructions', 'Instructions'], ['work', 'Student Work']].map(([value, label]) => (
            <button key={value} onClick={() => setActiveDetailTab(value)} className={`border-b-2 px-4 py-3 text-sm font-semibold ${activeDetailTab === value ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>{label}</button>
          ))}
        </div>

        {activeDetailTab === 'instructions' ? (
          <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
            <div><h2 className="font-semibold text-slate-900">Instructions</h2><p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700">{detail.instructions || detail.description || 'No instructions provided.'}</p>{detail.description && detail.instructions && <p className="mt-3 whitespace-pre-wrap text-sm text-slate-600">{detail.description}</p>}</div>
            {detail.attachments?.length > 0 && <div className="border-t border-slate-100 pt-4"><h3 className="mb-3 text-sm font-semibold text-slate-800">Teacher attachments</h3><div className="flex flex-wrap gap-2">{detail.attachments.map(file => <a key={file._id || file.filename} href={attachmentUrl(file.path)} target="_blank" rel="noreferrer" download={file.originalName || file.filename} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-indigo-700 hover:bg-indigo-50"><Paperclip className="h-4 w-4" />{file.originalName || file.filename}<ArrowDownToLine className="h-4 w-4" /></a>)}</div></div>}
          </section>
        ) : (
          <section className="space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap gap-2">{WORK_FILTERS.map(item => <button key={item.value} onClick={() => setWorkFilter(item.value)} className={`rounded-full px-3 py-1.5 text-xs font-semibold ${workFilter === item.value ? 'bg-indigo-600 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50'}`}>{item.label}</button>)}</div>
              <label className="relative"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input value={workSearch} onChange={event => setWorkSearch(event.target.value)} placeholder="Find student" className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm sm:w-56" /></label>
            </div>
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              {visibleSubmissions.length === 0 ? <p className="p-8 text-center text-sm text-slate-500">No students match this filter.</p> : visibleSubmissions.map(row => {
                const work = row.submission || row;
                const student = row.student || {};
                const status = row.status || 'assigned';
                const rowId = String(row._id);
                const isOpen = expandedRow === rowId;
                const answerPreview = work.content || work.answers?.map(answer => answer.answer).filter(Boolean).join(' · ') || '';
                return (
                  <article key={rowId} className="border-b border-slate-100 last:border-0">
                    <div className="grid gap-3 p-4 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto] md:items-center">
                      <div className="min-w-0"><p className="truncate font-semibold text-slate-900">{student.name || 'Student'}</p><p className="truncate text-xs text-slate-500">{student.email || '—'}</p></div>
                      <div className="min-w-0"><StatusBadge status={status} /><p className="mt-1 truncate text-xs text-slate-500">{row.submittedAt ? formatDate(row.submittedAt) : '—'}{answerPreview ? ` · ${answerPreview.slice(0, 72)}` : status !== 'submitted' && status !== 'graded' ? ' · No final submission' : ''}</p>{work.attachments?.length > 0 && <p className="mt-1 text-xs text-indigo-700">{work.attachments.length} attachment(s)</p>}</div>
                      <div className="flex items-center justify-between gap-3 md:justify-end"><span className="whitespace-nowrap text-sm font-semibold text-slate-700">{status === 'graded' ? `${row.score ?? work.score} / ${totalPoints}` : '—'}</span><button disabled={!row.submission} onClick={() => openWork(row)} className="whitespace-nowrap rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 enabled:hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50">{isOpen ? 'Close' : status === 'graded' ? 'View Answer' : row.submission ? 'Grade / View Answer' : 'No final work'}</button></div>
                    </div>
                    {isOpen && row.submission && (
                      <div className="space-y-4 border-t border-slate-100 bg-slate-50 p-4">
                        {work.content && <div className="rounded-lg border border-slate-200 bg-white p-4"><h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-800"><MessageSquareText className="h-4 w-4" />Text answer</h3><p className="whitespace-pre-wrap text-sm leading-6 text-slate-700">{work.content}</p></div>}
                        {work.answers?.map((answer, index) => <div key={`${answer.questionIndex}-${index}`} className="rounded-lg border border-slate-200 bg-white p-4"><p className="text-xs font-semibold uppercase text-slate-500">Question {(answer.questionIndex ?? index) + 1}</p><p className="mt-2 whitespace-pre-wrap text-sm text-slate-800">{answer.answer || 'No answer provided'}</p></div>)}
                        {work.attachments?.length > 0 && <div><h3 className="mb-2 text-sm font-semibold text-slate-800">Submitted files</h3><div className="flex flex-wrap gap-2">{work.attachments.map(file => <a key={file._id || file.filename} href={attachmentUrl(file.path, 'submissions')} target="_blank" rel="noreferrer" download={file.originalName || file.filename} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-indigo-700 hover:bg-indigo-50"><Paperclip className="h-4 w-4" />{file.originalName || file.filename}<ArrowDownToLine className="h-4 w-4" /></a>)}</div></div>}
                        <div className="grid gap-3 rounded-lg border border-slate-200 bg-white p-4 md:grid-cols-[160px_1fr_auto] md:items-end">
                          <label className="text-xs font-semibold text-slate-600">Score / {totalPoints}<input type="number" min="0" max={totalPoints} step="0.5" value={gradeDraft.score} onChange={event => setGradeDraft(current => ({ ...current, score: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" /></label>
                          <label className="text-xs font-semibold text-slate-600">Feedback<textarea value={gradeDraft.feedback} onChange={event => setGradeDraft(current => ({ ...current, feedback: event.target.value }))} rows="2" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" /></label>
                          <button disabled={grading} onClick={() => returnGrade(row)} className="inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"><Send className="h-4 w-4" />{grading ? 'Returning…' : status === 'graded' ? 'Update Grade' : 'Return Grade'}</button>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </section>
        )}
      </div>
    );
  };

  return (
    <div className="mx-auto max-w-7xl space-y-4 p-4 md:p-6">
      {notice && <div className="flex items-center justify-between rounded-lg border border-indigo-100 bg-indigo-50 px-4 py-3 text-sm text-indigo-800"><span>{notice}</span><button onClick={() => setNotice('')} aria-label="Dismiss message"><X className="h-4 w-4" /></button></div>}
      {detail ? renderDetail() : renderAssignmentList()}

      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4">
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 p-5"><div><h2 className="text-lg font-bold text-slate-900">{editing ? 'Edit assignment' : 'Create assignment'}</h2><p className="mt-1 text-xs text-slate-500">{classId ? 'This assignment is bound to the current class.' : 'Choose the class that owns this assignment.'}</p></div><button onClick={() => setShowForm(false)} aria-label="Close dialog" className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"><X className="h-5 w-5" /></button></div>
            <form onSubmit={saveAssignment} className="space-y-4 p-5">
              {!classId && <label className="block text-sm font-medium text-slate-700">Class<select required disabled={Boolean(editing)} value={form.classId} onChange={event => setForm(current => ({ ...current, classId: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 disabled:bg-slate-100"><option value="">Select a class</option>{classes.map(item => <option key={item._id} value={item._id}>{item.name} · {item.subject}</option>)}</select>{editing && <span className="mt-1 block text-xs font-normal text-slate-500">The owning class cannot be changed after creation.</span>}</label>}
              {modalError && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"><p className="font-semibold">{modalError}</p>{formErrors.length > 0 && <ul className="mt-2 list-disc space-y-1 pl-5">{formErrors.map((item, index) => <li key={`${item.field || item.path || 'error'}-${index}`}>{item.field || item.path || item.param ? <><strong>{item.field || item.path || item.param}:</strong> </> : null}{item.msg || item.message || String(item)}</li>)}</ul>}</div>}
              <div className="grid gap-4 sm:grid-cols-2"><label className="block text-sm font-medium text-slate-700">Title<input required maxLength="200" value={form.title} onChange={event => setForm(current => ({ ...current, title: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" /></label><label className="block text-sm font-medium text-slate-700">Topic <span className="font-normal text-slate-400">optional</span><input maxLength="120" value={form.topic} onChange={event => setForm(current => ({ ...current, topic: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" /></label></div>
              <label className="block text-sm font-medium text-slate-700">Description<textarea required minLength="10" maxLength="1000" rows="3" value={form.description} onChange={event => setForm(current => ({ ...current, description: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" /></label>
              <label className="block text-sm font-medium text-slate-700">Instructions<textarea maxLength="2000" rows="3" value={form.instructions} onChange={event => setForm(current => ({ ...current, instructions: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" /></label>
              <div className="grid gap-4 sm:grid-cols-3"><label className="block text-sm font-medium text-slate-700">Due date<input required type="datetime-local" value={form.dueDate} onChange={event => setForm(current => ({ ...current, dueDate: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" /></label><label className="block text-sm font-medium text-slate-700">Total points<input required type="number" min="0" max="1000" value={form.totalPoints} onChange={event => setForm(current => ({ ...current, totalPoints: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" /></label><label className="block text-sm font-medium text-slate-700">Status<select value={form.status} onChange={event => setForm(current => ({ ...current, status: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"><option value="draft">Draft</option><option value="published">Published</option><option value="closed">Closed</option></select></label></div>
              <label className="block text-sm font-medium text-slate-700">Teacher attachments<input type="file" multiple onChange={event => setSelectedFiles(Array.from(event.target.files || []))} className="mt-1 block w-full rounded-lg border border-slate-300 p-2 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-indigo-50 file:px-3 file:py-1.5 file:font-semibold file:text-indigo-700" /></label>
              {editing?.attachments?.length > 0 && <p className="text-xs text-slate-500">{editing.attachments.length} existing attachment(s) will be retained.</p>}
              <div className="flex justify-end gap-3 border-t border-slate-100 pt-4"><button type="button" onClick={() => setShowForm(false)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700">Cancel</button><button disabled={saving} className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}{saving ? 'Saving…' : editing ? 'Save changes' : 'Save assignment'}</button></div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default AssignmentWorkspace;
