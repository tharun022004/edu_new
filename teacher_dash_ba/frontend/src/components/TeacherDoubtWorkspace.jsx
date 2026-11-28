import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCheck,
  CheckCircle,
  FileText,
  ExternalLink,
  Image,
  MessageCircle,
  MoreHorizontal,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Sparkles,
  Trash2,
  UserRound
} from 'lucide-react';
import apiService from '../services/api';

const FILTERS = [
  { value: 'needs-reply', label: 'Needs Reply' },
  { value: 'all', label: 'All' },
  { value: 'answered', label: 'Answered' },
  { value: 'resolved', label: 'Resolved' }
];

const statusDetails = status => {
  if (status === 'escalated') {
    return { label: 'Escalated', className: 'bg-amber-50 text-amber-800 ring-amber-200' };
  }
  if (status === 'answered') {
    return { label: 'Answered', className: 'bg-emerald-50 text-emerald-800 ring-emerald-200' };
  }
  if (status === 'resolved' || status === 'closed') {
    return { label: 'Resolved', className: 'bg-slate-100 text-slate-700 ring-slate-200' };
  }
  return { label: 'Needs Reply', className: 'bg-rose-50 text-rose-700 ring-rose-200' };
};

const getLatestMessage = doubt => {
  const latest = doubt.responses?.[doubt.responses.length - 1];
  if (!latest) return doubt.question || '';
  const prefix = latest.authorType === 'ai'
    ? 'AI Tutor: '
    : latest.authorType === 'teacher'
      ? 'Teacher: '
      : 'Student: ';
  return `${prefix}${latest.message || ''}`;
};

const formatTimestamp = value => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
};

const formatRelativeTime = value => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const minutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60000));
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h ago`;
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
};

const classNameFor = doubt => doubt.class?.name || doubt.subject || 'Class';

const AttachmentList = ({ attachments = [] }) => {
  const files = Array.isArray(attachments) ? attachments : [];
  if (!files.length) return null;

  return (
    <div className="mt-3 flex flex-wrap gap-2">
      {files.map((file, index) => {
        const url = apiService.getDoubtAttachmentUrl(file);
        if (!url) return null;
        const name = file.originalName || file.filename || `Attachment ${index + 1}`;
        const isImage = /^image\//i.test(file.mimetype || '') || /\.(png|jpe?g|gif|webp)$/i.test(name);
        const Icon = isImage ? Image : FileText;
        return isImage ? (
          <a key={`${name}-${index}`} href={url} target="_blank" rel="noreferrer" className="block">
            <img src={url} alt={name} className="max-h-56 max-w-full rounded-xl border border-slate-200 object-contain" />
          </a>
        ) : (
          <a
            key={`${name}-${index}`}
            href={url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex max-w-full items-center gap-2 rounded-lg border border-slate-200 bg-white/80 px-3 py-2 text-xs font-medium text-indigo-700 hover:bg-white"
          >
            <Icon className="h-4 w-4 shrink-0" />
            <span className="max-w-56 truncate">{name}</span>
            <ExternalLink className="h-3.5 w-3.5 shrink-0" />
          </a>
        );
      })}
    </div>
  );
};

const ChatMessage = ({ message, authorType, author, createdAt, attachments }) => {
  const isTeacher = authorType === 'teacher';
  const isAi = authorType === 'ai';
  const label = isTeacher ? 'Teacher ✓' : isAi ? 'AI Tutor ✨' : 'Student';
  const bubbleClass = isTeacher
    ? 'border-emerald-100 bg-emerald-50 text-slate-800'
    : isAi
      ? 'border-violet-100 bg-violet-50 text-slate-800'
      : 'border-slate-200 bg-white text-slate-800';

  return (
    <div className={`flex ${isTeacher ? 'justify-end' : 'justify-start'}`}>
      <div className={`flex max-w-[88%] gap-3 ${isTeacher ? 'flex-row-reverse' : ''}`}>
        <div className={`mt-5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
          isTeacher ? 'bg-emerald-100 text-emerald-700' : isAi ? 'bg-violet-100 text-violet-700' : 'bg-slate-200 text-slate-600'
        }`}>
          {isTeacher ? <Check className="h-4 w-4" /> : isAi ? <Sparkles className="h-4 w-4" /> : <UserRound className="h-4 w-4" />}
        </div>
        <div className={`flex min-w-0 flex-col ${isTeacher ? 'items-end' : 'items-start'}`}>
          <div className={`mb-1 flex flex-wrap items-center gap-2 ${isTeacher ? 'justify-end' : ''}`}>
            <span className="text-xs font-semibold text-slate-700">{isAi ? 'AI Tutor' : author || (isTeacher ? 'Teacher' : 'Student')}</span>
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
              isTeacher ? 'bg-emerald-100 text-emerald-800' : isAi ? 'bg-violet-100 text-violet-800' : 'bg-slate-200 text-slate-700'
            }`}>{label}</span>
            <time className="text-[10px] text-slate-400">{formatTimestamp(createdAt)}</time>
          </div>
          <div className={`max-w-full whitespace-pre-wrap break-words rounded-2xl border px-4 py-3 text-sm leading-relaxed ${bubbleClass}`}>
            {message}
            <AttachmentList attachments={attachments} />
          </div>
        </div>
      </div>
    </div>
  );
};

const TeacherDoubtWorkspace = ({
  classId,
  showClassFilter = true,
  embedded = false,
  title
}) => {
  const [doubts, setDoubts] = useState([]);
  const [classes, setClasses] = useState([]);
  const [selectedId, setSelectedId] = useState('');
  const [selectedClass, setSelectedClass] = useState(classId || 'all');
  const [filter, setFilter] = useState('needs-reply');
  const [search, setSearch] = useState('');
  const [reply, setReply] = useState('');
  const [loading, setLoading] = useState(true);
  const [classLoading, setClassLoading] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [toast, setToast] = useState(null);
  const [mobileShowThread, setMobileShowThread] = useState(false);
  const [suggestionLoading, setSuggestionLoading] = useState(false);
  const toastTimer = useRef(null);

  const showToast = useCallback((message, type = 'success') => {
    setToast({ message, type });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3500);
  }, []);

  const fetchDoubts = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const query = classId ? `?class=${encodeURIComponent(classId)}` : '';
      const response = await apiService.getDoubts(query);
      setDoubts(Array.isArray(response.data) ? response.data : []);
    } catch (loadError) {
      setError(loadError.message || 'Could not load student doubts.');
    } finally {
      setLoading(false);
    }
  }, [classId]);

  useEffect(() => {
    void fetchDoubts();
  }, [fetchDoubts]);

  useEffect(() => {
    setSelectedClass(classId || 'all');
  }, [classId]);

  useEffect(() => {
    if (!showClassFilter) return undefined;
    let active = true;
    setClassLoading(true);
    apiService.getClasses()
      .then(response => {
        if (active) setClasses(Array.isArray(response.data) ? response.data : []);
      })
      .catch(loadError => {
        if (active) showToast(loadError.message || 'Could not load class filters.', 'error');
      })
      .finally(() => {
        if (active) setClassLoading(false);
      });
    return () => { active = false; };
  }, [showClassFilter, showToast]);

  const activeClassId = classId || (showClassFilter && selectedClass !== 'all' ? selectedClass : '');
  const classScopedDoubts = useMemo(() => doubts.filter(doubt =>
    !activeClassId || String(doubt.class?._id || doubt.class) === activeClassId
  ), [doubts, activeClassId]);

  const counts = useMemo(() => ({
    'needs-reply': classScopedDoubts.filter(doubt => ['pending', 'escalated'].includes(doubt.status)).length,
    all: classScopedDoubts.length,
    answered: classScopedDoubts.filter(doubt => doubt.status === 'answered').length,
    resolved: classScopedDoubts.filter(doubt => ['resolved', 'closed'].includes(doubt.status)).length
  }), [classScopedDoubts]);

  const filteredDoubts = useMemo(() => {
    const query = search.trim().toLowerCase();
    return classScopedDoubts.filter(doubt => {
      const matchesFilter = filter === 'all'
        || (filter === 'needs-reply' && ['pending', 'escalated'].includes(doubt.status))
        || (filter === 'answered' && doubt.status === 'answered')
        || (filter === 'resolved' && ['resolved', 'closed'].includes(doubt.status));
      const searchable = [
        doubt.student?.name,
        doubt.student?.email,
        doubt.title,
        doubt.question,
        doubt.topic,
        doubt.subject,
        doubt.class?.name,
        getLatestMessage(doubt)
      ].filter(Boolean).join(' ').toLowerCase();
      return matchesFilter && (!query || searchable.includes(query));
    });
  }, [classScopedDoubts, filter, search]);

  useEffect(() => {
    setSelectedId(current => filteredDoubts.some(doubt => doubt._id === current)
      ? current
      : filteredDoubts[0]?._id || '');
    if (!filteredDoubts.length) setMobileShowThread(false);
  }, [filteredDoubts]);

  useEffect(() => () => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
  }, []);

  const selectedDoubt = filteredDoubts.find(doubt => doubt._id === selectedId) || null;
  const isResolved = selectedDoubt && ['resolved', 'closed'].includes(selectedDoubt.status);

  const replaceDoubt = updated => {
    setDoubts(current => current.map(doubt => doubt._id === updated._id ? updated : doubt));
  };

  const selectDoubt = doubt => {
    setSelectedId(doubt._id);
    setMobileShowThread(true);
    setReply('');
  };

  const updateStatus = async status => {
    if (!selectedDoubt) return;
    setBusy('status');
    try {
      const response = await apiService.updateDoubtStatus(selectedDoubt._id, status);
      replaceDoubt(response.data);
      showToast(status === 'resolved' ? 'Doubt marked as resolved.' : 'Doubt reopened.');
    } catch (statusError) {
      showToast(statusError.message || 'Could not update this doubt.', 'error');
    } finally {
      setBusy('');
    }
  };

  const draftReply = async () => {
    if (!selectedDoubt) return;
    setSuggestionLoading(true);
    try {
      const response = await apiService.getDoubtAISuggestion(selectedDoubt._id);
      const suggestion = response.data?.suggestion;
      if (!suggestion?.trim()) throw new Error('The AI service returned an empty draft.');
      setReply(suggestion.trim());
      showToast('AI draft added. Review it before sending.');
    } catch (draftError) {
      showToast(draftError.message || 'AI reply drafting is unavailable. You can still write a reply.', 'error');
    } finally {
      setSuggestionLoading(false);
    }
  };

  const sendReply = async event => {
    event.preventDefault();
    if (!selectedDoubt || !reply.trim() || isResolved) return;
    setBusy('reply');
    try {
      const response = await apiService.respondToDoubt(selectedDoubt._id, { message: reply.trim() });
      replaceDoubt(response.data);
      setReply('');
      if (filter === 'needs-reply') setFilter('all');
      showToast('Reply sent to the student.');
    } catch (sendError) {
      showToast(sendError.message || 'Could not send your reply.', 'error');
    } finally {
      setBusy('');
    }
  };

  const deleteDoubt = async () => {
    if (!selectedDoubt || isResolved !== true) return;
    if (!window.confirm('Delete this resolved doubt? This cannot be undone.')) return;
    setBusy('delete');
    try {
      await apiService.deleteDoubt(selectedDoubt._id);
      setDoubts(current => current.filter(doubt => doubt._id !== selectedDoubt._id));
      setSelectedId('');
      setMobileShowThread(false);
      showToast('Doubt deleted.');
    } catch (deleteError) {
      showToast(deleteError.message || 'Could not delete this doubt.', 'error');
    } finally {
      setBusy('');
    }
  };

  const paneHeight = embedded
    ? 'h-[calc(100vh-23rem)] min-h-[440px]'
    : 'h-[calc(100vh-7rem)] min-h-[520px]';

  return (
    <section className={`relative flex w-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm ${paneHeight}`}>
      {toast && (
        <div role="status" className={`fixed right-4 top-4 z-[70] max-w-sm rounded-xl px-4 py-3 text-sm font-medium text-white shadow-lg ${
          toast.type === 'error' ? 'bg-rose-600' : 'bg-emerald-600'
        }`}>{toast.message}</div>
      )}
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 sm:px-6">
        <div>
          <h1 className="text-lg font-bold text-slate-900">{title || (embedded ? 'Class Doubts' : 'Doubt Resolution')}</h1>
          <p className="mt-0.5 text-xs text-slate-500">Review the conversation and reply to students.</p>
        </div>
        <button
          type="button"
          onClick={() => void fetchDoubts()}
          disabled={loading}
          aria-label="Refresh doubts"
          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          <span className="hidden sm:inline">Refresh</span>
        </button>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(300px,32%)_minmax(0,1fr)]">
        <aside className={`min-h-0 flex-col border-r border-slate-200 bg-white ${mobileShowThread ? 'hidden lg:flex' : 'flex'}`}>
          <div className="shrink-0 space-y-3 border-b border-slate-100 p-3 sm:p-4">
            {showClassFilter && (
              <label className="block">
                <span className="sr-only">Class filter</span>
                <select
                  value={selectedClass}
                  onChange={event => setSelectedClass(event.target.value)}
                  disabled={classLoading}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-700 outline-none focus:border-indigo-300 focus:ring-2 focus:ring-indigo-100"
                >
                  <option value="all">All Classes</option>
                  {classes.map(classItem => (
                    <option key={classItem._id} value={classItem._id}>{classItem.name}</option>
                  ))}
                </select>
              </label>
            )}
            <label className="relative block">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={event => setSearch(event.target.value)}
                placeholder="Search by student or question..."
                className="w-full rounded-xl border border-slate-200 py-2.5 pl-9 pr-3 text-sm outline-none placeholder:text-slate-400 focus:border-indigo-300 focus:ring-2 focus:ring-indigo-100"
              />
            </label>
            <nav aria-label="Doubt filters" className="flex gap-1 overflow-x-auto">
              {FILTERS.map(tab => (
                <button
                  key={tab.value}
                  type="button"
                  onClick={() => setFilter(tab.value)}
                  className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                    filter === tab.value
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {tab.label}<span className="ml-1 opacity-75">{counts[tab.value]}</span>
                </button>
              ))}
            </nav>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-2">
            {loading ? (
              <div className="flex h-40 items-center justify-center">
                <div className="h-8 w-8 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" />
              </div>
            ) : error ? (
              <div className="m-2 rounded-xl border border-rose-100 bg-rose-50 p-4 text-sm text-rose-700">
                <p>{error}</p>
                <button type="button" onClick={() => void fetchDoubts()} className="mt-2 font-semibold underline">Try again</button>
              </div>
            ) : filteredDoubts.length === 0 ? (
              <div className="px-4 py-12 text-center">
                <MessageCircle className="mx-auto h-9 w-9 text-slate-300" />
                <p className="mt-3 text-sm font-semibold text-slate-700">No doubts in this view</p>
                <p className="mt-1 text-xs text-slate-500">Try another filter or search.</p>
              </div>
            ) : filteredDoubts.map(doubt => {
              const latest = doubt.responses?.[doubt.responses.length - 1];
              const status = statusDetails(doubt.status);
              return (
                <button
                  key={doubt._id}
                  type="button"
                  onClick={() => selectDoubt(doubt)}
                  className={`mb-1.5 w-full rounded-xl border p-3 text-left transition ${
                    selectedId === doubt._id
                      ? 'border-indigo-200 bg-indigo-50/80 shadow-sm'
                      : 'border-transparent hover:border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="min-w-0 truncate text-sm font-semibold text-slate-900">{doubt.student?.name || 'Student'}</span>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${status.className}`}>
                      {status.label}
                    </span>
                  </div>
                  <p className="mt-1 truncate text-sm text-slate-700">{doubt.title || doubt.question}</p>
                  <div className="mt-2 flex min-w-0 flex-wrap items-center gap-1.5">
                    <span className="max-w-full truncate rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700">{classNameFor(doubt)}</span>
                    {doubt.topic && <span className="max-w-full truncate rounded-full bg-slate-100 px-2 py-0.5 text-[10px] text-slate-600">{doubt.topic}</span>}
                  </div>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <p className="min-w-0 flex-1 truncate text-xs text-slate-500">{getLatestMessage(doubt)}</p>
                    <time className="shrink-0 text-[10px] text-slate-400">{formatRelativeTime(latest?.createdAt || doubt.updatedAt || doubt.createdAt)}</time>
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        <main className={`min-h-0 min-w-0 flex-col bg-slate-50 ${mobileShowThread ? 'flex' : 'hidden lg:flex'}`}>
          {selectedDoubt ? (
            <>
              <header className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-3 py-3 sm:px-5">
                <div className="flex min-w-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setMobileShowThread(false)}
                    aria-label="Back to doubts"
                    className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 lg:hidden"
                  >
                    <ArrowLeft className="h-5 w-5" />
                  </button>
                  <div className="min-w-0">
                    <h2 className="truncate text-base font-bold text-slate-900">{selectedDoubt.title || selectedDoubt.question}</h2>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-medium text-slate-600">{selectedDoubt.student?.name || 'Student'}</span>
                      {selectedDoubt.student?.email && <span className="hidden text-[10px] text-slate-400 sm:inline">{selectedDoubt.student.email}</span>}
                      <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700">{classNameFor(selectedDoubt)}</span>
                      {selectedDoubt.topic && <span className="max-w-40 truncate rounded-full bg-slate-100 px-2 py-0.5 text-[10px] text-slate-600">{selectedDoubt.topic}</span>}
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${statusDetails(selectedDoubt.status).className}`}>
                        {statusDetails(selectedDoubt.status).label}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {isResolved ? (
                    <button
                      type="button"
                      onClick={() => void updateStatus('pending')}
                      disabled={busy === 'status'}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 px-2.5 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50 sm:px-3 sm:text-sm"
                    >
                      <RotateCcw className="h-4 w-4" /><span>Reopen</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void updateStatus('resolved')}
                      disabled={busy === 'status'}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 px-2.5 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 disabled:opacity-50 sm:px-3 sm:text-sm"
                    >
                      <CheckCircle className="h-4 w-4" /><span className="hidden sm:inline">Mark Resolved</span><span className="sm:hidden">Resolve</span>
                    </button>
                  )}
                  <details className="relative">
                    <summary aria-label="More thread actions" className="flex h-9 w-9 cursor-pointer list-none items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 [&::-webkit-details-marker]:hidden">
                      <MoreHorizontal className="h-5 w-5" />
                    </summary>
                    <div className="absolute right-0 top-10 z-20 w-56 rounded-xl border border-slate-200 bg-white p-2 shadow-xl">
                      <button
                        type="button"
                        onClick={() => void deleteDoubt()}
                        disabled={!isResolved || busy === 'delete'}
                        title={!isResolved ? 'A doubt can be deleted after it is resolved.' : undefined}
                        className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-medium text-rose-600 hover:bg-rose-50 disabled:cursor-not-allowed disabled:text-slate-400 disabled:hover:bg-white"
                      >
                        <Trash2 className="h-4 w-4" />Delete{!isResolved && <span className="ml-auto text-[10px] text-slate-400">Resolved only</span>}
                      </button>
                    </div>
                  </details>
                </div>
              </header>

              <section className="min-h-0 flex-1 overflow-y-auto px-3 py-5 sm:px-6">
                <div className="mx-auto max-w-3xl space-y-5">
                  <ChatMessage
                    message={selectedDoubt.question}
                    authorType="student"
                    author={selectedDoubt.student?.name || 'Student'}
                    createdAt={selectedDoubt.createdAt}
                    attachments={selectedDoubt.attachments}
                  />
                  {(selectedDoubt.responses || []).map((response, index) => (
                    <ChatMessage
                      key={response._id || `${response.authorType}-${index}`}
                      message={response.message}
                      authorType={response.authorType || 'teacher'}
                      author={response.author}
                      createdAt={response.createdAt}
                      attachments={response.attachments}
                    />
                  ))}
                </div>
              </section>

              <footer className="shrink-0 border-t border-slate-200 bg-white px-3 py-3 sm:px-5">
                {isResolved ? (
                  <div className="flex items-center justify-between gap-3 rounded-xl bg-emerald-50 px-4 py-3">
                    <p className="flex items-center gap-2 text-sm font-medium text-emerald-800">
                      <CheckCheck className="h-4 w-4" />This doubt is resolved.
                    </p>
                    <button type="button" onClick={() => void updateStatus('pending')} className="shrink-0 rounded-lg bg-white px-3 py-2 text-xs font-semibold text-indigo-700 shadow-sm ring-1 ring-indigo-100 hover:bg-indigo-50">
                      Reopen
                    </button>
                  </div>
                ) : (
                  <div className="mx-auto max-w-3xl">
                    <button
                      type="button"
                      onClick={() => void draftReply()}
                      disabled={suggestionLoading || !selectedDoubt}
                      className="mb-2 inline-flex items-center gap-2 rounded-lg border border-violet-200 bg-violet-50 px-3 py-2 text-xs font-semibold text-violet-800 hover:bg-violet-100 disabled:cursor-wait disabled:opacity-60"
                    >
                      <Sparkles className="h-4 w-4" />{suggestionLoading ? 'Drafting...' : 'Draft AI Reply'}
                    </button>
                    <form onSubmit={sendReply} className="flex items-end gap-2">
                      <label className="min-w-0 flex-1">
                        <span className="sr-only">Write a reply</span>
                        <textarea
                          value={reply}
                          onChange={event => setReply(event.target.value)}
                          placeholder={`Write your reply to ${selectedDoubt.student?.name || 'the student'}...`}
                          rows={2}
                          className="max-h-36 min-h-12 w-full resize-y rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 text-sm outline-none placeholder:text-slate-400 focus:border-indigo-300 focus:bg-white focus:ring-2 focus:ring-indigo-100"
                        />
                      </label>
                      <button
                        type="submit"
                        disabled={!reply.trim() || busy === 'reply'}
                        className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Send className="h-4 w-4" /><span className="hidden sm:inline">{busy === 'reply' ? 'Sending...' : 'Send Reply'}</span>
                      </button>
                    </form>
                  </div>
                )}
              </footer>
            </>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
              {error ? (
                <>
                  <MessageCircle className="h-10 w-10 text-rose-300" />
                  <p className="mt-3 text-sm font-semibold text-slate-800">{error}</p>
                  <button type="button" onClick={() => void fetchDoubts()} className="mt-3 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white">Try again</button>
                </>
              ) : (
                <>
                  <MessageCircle className="h-10 w-10 text-slate-300" />
                  <p className="mt-3 text-sm font-semibold text-slate-700">Select a doubt to open the conversation</p>
                  <p className="mt-1 text-xs text-slate-500">New and escalated questions appear in Needs Reply.</p>
                </>
              )}
            </div>
          )}
        </main>
      </div>
    </section>
  );
};

export default TeacherDoubtWorkspace;
