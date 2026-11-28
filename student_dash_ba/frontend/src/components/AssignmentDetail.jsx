import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowDownTrayIcon,
  ArrowLeftIcon,
  CheckCircleIcon,
  ClockIcon,
  PaperClipIcon,
  ArrowUpTrayIcon
} from '@heroicons/react/24/outline';
import apiService from '../services/api';

const apiOrigin = () => {
  const configured = import.meta.env.VITE_TEACHER_API_URL || 'http://localhost:5001';
  return configured.replace(/\/api\/?$/, '').replace(/\/$/, '');
};

function attachmentUrl(filePath, folder = 'content') {
  if (!filePath) return '';
  if (/^https?:\/\//i.test(filePath)) return filePath;
  const normalized = String(filePath).replace(/\\/g, '/');
  const uploadsIndex = normalized.toLowerCase().lastIndexOf('uploads/');
  const relativePath = uploadsIndex >= 0
    ? normalized.slice(uploadsIndex)
    : `uploads/${folder}/${normalized.split('/').pop()}`;
  return `${apiOrigin()}/${relativePath.replace(/^\/+/, '')}`;
}

const dateTime = value => value
  ? new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
  : 'No due date';

const AssignmentDetail = () => {
  const { assignmentId } = useParams();
  const [assignment, setAssignment] = useState(null);
  const [submission, setSubmission] = useState(null);
  const [content, setContent] = useState('');
  const [answers, setAnswers] = useState({});
  const [now, setNow] = useState(Date.now());
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadAssignment = useCallback(async () => {
    const response = await apiService.getAssessment(assignmentId);
    const data = response.data;
    setAssignment(data);
    const savedSubmission = data.studentSubmission || null;
    setSubmission(savedSubmission);
    setContent(savedSubmission?.content || '');
    setAnswers(Object.fromEntries((savedSubmission?.answers || []).map(answer => [answer.questionIndex, answer.answer || ''])));
  }, [assignmentId]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      setError('');
      try {
        const response = await apiService.getAssessment(assignmentId);
        if (!active) return;
        const data = response.data;
        setAssignment(data);
        const savedSubmission = data.studentSubmission || null;
        setSubmission(savedSubmission);
        setContent(savedSubmission?.content || '');
        setAnswers(Object.fromEntries((savedSubmission?.answers || []).map(answer => [answer.questionIndex, answer.answer || ''])));
      } catch (loadError) {
        if (active) setError(loadError.message || 'Could not load this assignment.');
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => { active = false; };
  }, [assignmentId]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  const deadlinePassed = useMemo(() => assignment?.dueDate && now > new Date(assignment.dueDate).getTime(), [assignment, now]);
  const graded = submission?.status === 'graded';
  const canEdit = Boolean(assignment) && !deadlinePassed && !graded;
  const totalPoints = assignment?.totalPoints ?? assignment?.totalMarks ?? 0;
  const questions = Array.isArray(assignment?.questions) ? assignment.questions : [];

  const submissionPayload = status => ({
    status,
    content,
    answers: Object.entries(answers).map(([questionIndex, answer]) => ({ questionIndex: Number(questionIndex), answer }))
  });

  const saveSubmission = async status => {
    setBusy(true);
    setNotice('');
    setError('');
    try {
      const response = await apiService.submitAssessment(assignmentId, submissionPayload(status));
      setSubmission(response.data?.submission || response.data || null);
      setNotice(status === 'submitted' ? 'Assignment turned in.' : 'Draft saved.');
      await loadAssignment();
    } catch (saveError) {
      setError(saveError.message || 'Could not save your work.');
    } finally {
      setBusy(false);
    }
  };

  const uploadFiles = async event => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (!files.length) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      for (const file of files) {
        await apiService.uploadAssessmentFile(assignmentId, file);
      }
      await loadAssignment();
      setNotice(files.length === 1 ? 'File uploaded.' : `${files.length} files uploaded.`);
    } catch (uploadError) {
      setError(uploadError.message || 'Could not upload the selected file.');
    } finally {
      setBusy(false);
    }
  };

  const removeFile = async fileId => {
    setBusy(true);
    setError('');
    try {
      await apiService.deleteAssessmentFile(assignmentId, fileId);
      await loadAssignment();
      setNotice('Attachment removed.');
    } catch (deleteError) {
      setError(deleteError.message || 'Could not remove this file.');
    } finally {
      setBusy(false);
    }
  };

  const unsubmit = async () => {
    await saveSubmission('draft');
  };

  const statusText = graded ? 'Graded'
    : submission?.status === 'submitted' ? 'Turned In'
      : deadlinePassed ? 'Missing'
        : submission?.status === 'draft' ? 'Draft' : 'Assigned';

  if (loading) return <div className="p-12 text-center text-slate-500">Loading assignment…</div>;
  if (error && !assignment) return <main className="mx-auto max-w-3xl p-6"><Link to="/assignments" className="inline-flex items-center gap-2 text-sm font-semibold text-indigo-700"><ArrowLeftIcon className="h-4 w-4" />Assignments</Link><p className="mt-6 rounded-lg bg-rose-50 p-4 text-sm text-rose-700">{error}</p></main>;
  if (!assignment) return null;

  const savedAttachments = submission?.attachments || [];
  const referenceAttachments = assignment.attachments || [];
  const className = assignment.classId?.name || assignment.class?.name || 'Class';

  return (
    <main className="mx-auto max-w-5xl space-y-5 p-4 md:p-6">
      <Link to="/assignments" className="inline-flex items-center gap-2 text-sm font-semibold text-indigo-700 hover:text-indigo-900"><ArrowLeftIcon className="h-4 w-4" />Assignments</Link>
      {error && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</div>}
      {notice && <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</div>}

      <header className="rounded-xl border border-slate-200 bg-white p-5 md:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4"><div><span className="rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700">{className}</span><h1 className="mt-3 text-2xl font-bold text-slate-900">{assignment.title}</h1>{assignment.topic && <p className="mt-1 text-sm text-slate-500">{assignment.topic}</p>}</div><span className="rounded-full bg-slate-100 px-3 py-1.5 text-sm font-semibold text-slate-700">{statusText}</span></div>
        <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2 border-t border-slate-100 pt-4 text-sm text-slate-600"><span className="inline-flex items-center gap-2"><ClockIcon className="h-4 w-4" />Due {dateTime(assignment.dueDate)}</span><span>{totalPoints} points</span>{assignment.teacherId?.name && <span>Teacher: {assignment.teacherId.name}</span>}</div>
      </header>

      {deadlinePassed && !graded && <div className="flex items-center gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm font-semibold text-rose-800"><ClockIcon className="h-5 w-5 shrink-0" />Closed — Deadline Passed. Submissions and changes are locked.</div>}

      <section className="grid gap-5 lg:grid-cols-[minmax(0,1.3fr)_minmax(300px,0.8fr)]">
        <div className="space-y-5">
          <article className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="text-lg font-semibold text-slate-900">Instructions</h2>
            <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-700">{assignment.instructions || assignment.description || 'No instructions provided.'}</p>
            {assignment.description && assignment.instructions && <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-600">{assignment.description}</p>}
            {referenceAttachments.length > 0 && <div className="mt-5 border-t border-slate-100 pt-4"><h3 className="mb-3 text-sm font-semibold text-slate-800">Teacher attachments</h3><div className="space-y-2">{referenceAttachments.map(file => <a key={file._id || file.filename} href={attachmentUrl(file.path)} target="_blank" rel="noreferrer" download={file.originalName || file.filename} className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2.5 text-sm text-indigo-700 hover:bg-indigo-50"><span className="inline-flex min-w-0 items-center gap-2"><PaperClipIcon className="h-4 w-4 shrink-0" /><span className="truncate">{file.originalName || file.filename}</span></span><ArrowDownTrayIcon className="h-4 w-4 shrink-0" /></a>)}</div></div>}
          </article>

          {graded && <article className="rounded-xl border border-violet-200 bg-violet-50 p-5"><div className="flex items-center gap-2 font-semibold text-violet-900"><CheckCircleIcon className="h-5 w-5" />Grade returned</div><p className="mt-2 text-2xl font-bold text-violet-900">{submission.score} / {totalPoints}</p>{submission.feedback && <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-violet-900">{submission.feedback}</p>}</article>}
        </div>

        <aside className="h-fit rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-lg font-semibold text-slate-900">Your work</h2>
          {submission?.submittedAt && <p className="mt-1 text-xs text-slate-500">Turned in {dateTime(submission.submittedAt)}</p>}
          {questions.length > 0 ? questions.map((question, index) => <label key={question._id || index} className="mt-4 block text-sm font-medium text-slate-700">{question.question || question.text || `Question ${index + 1}`}<textarea disabled={!canEdit} rows="3" value={answers[index] || ''} onChange={event => setAnswers(current => ({ ...current, [index]: event.target.value }))} className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-100" /></label>) : <label className="mt-4 block text-sm font-medium text-slate-700">Text answer<textarea disabled={!canEdit} rows="6" value={content} onChange={event => setContent(event.target.value)} placeholder="Write your answer here…" className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-100" /></label>}

          {savedAttachments.length > 0 && <div className="mt-5 space-y-2"><h3 className="text-sm font-semibold text-slate-800">Attachments</h3>{savedAttachments.map(file => <div key={file._id || file.filename} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2"><a href={attachmentUrl(file.path, 'submissions')} target="_blank" rel="noreferrer" download={file.originalName || file.filename} className="inline-flex min-w-0 items-center gap-2 text-sm text-indigo-700"><PaperClipIcon className="h-4 w-4 shrink-0" /><span className="truncate">{file.originalName || file.filename}</span></a>{canEdit && <button disabled={busy} onClick={() => removeFile(file._id)} className="text-xs font-semibold text-rose-600 hover:text-rose-800">Remove</button>}</div>)}</div>}

          {canEdit && <label className={`mt-4 flex cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-indigo-300 bg-indigo-50 px-3 py-3 text-sm font-semibold text-indigo-700 hover:bg-indigo-100 ${busy ? 'pointer-events-none opacity-60' : ''}`}><ArrowUpTrayIcon className="h-4 w-4" />Add files<input type="file" multiple onChange={uploadFiles} className="hidden" /></label>}
          {!graded && deadlinePassed && <p className="mt-4 rounded-lg bg-slate-100 p-3 text-xs leading-5 text-slate-600">Your work is read-only after the deadline.</p>}

          {canEdit && <div className="mt-5 grid gap-2">{submission?.status === 'submitted' ? <button disabled={busy} onClick={unsubmit} className="rounded-lg border border-indigo-300 px-4 py-2.5 text-sm font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50">Unsubmit</button> : <button disabled={busy} onClick={() => saveSubmission('draft')} className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">Save draft</button>}<button disabled={busy} onClick={() => saveSubmission('submitted')} className="rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">{busy ? 'Saving…' : submission?.status === 'submitted' ? 'Update and turn in' : 'Turn in'}</button></div>}
          {graded && <p className="mt-4 rounded-lg bg-slate-100 p-3 text-xs leading-5 text-slate-600">This work has been graded and returned. Further edits are locked.</p>}
        </aside>
      </section>
    </main>
  );
};

export default AssignmentDetail;
