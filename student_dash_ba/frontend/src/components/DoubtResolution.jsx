import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ArrowLeftIcon,
  CheckCircleIcon,
  ChatBubbleLeftRightIcon,
  EllipsisHorizontalIcon,
  ExclamationTriangleIcon,
  MagnifyingGlassIcon,
  PaperAirplaneIcon,
  PlusCircleIcon,
  SparklesIcon,
  XMarkIcon
} from '@heroicons/react/24/outline';
import apiService from '../services/api';

const EMPTY_FORM = { classId: '', topic: '', question: '' };
const FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'pending', label: 'Pending' },
  { value: 'answered', label: 'Answered' },
  { value: 'resolved', label: 'Resolved' }
];

const readStudent = () => {
  try {
    return JSON.parse(localStorage.getItem('user') || '{}');
  } catch {
    return {};
  }
};

const getDoubtStatus = doubt => {
  if (doubt.status === 'resolved' || doubt.status === 'closed') return 'resolved';
  if (doubt.status === 'escalated') return 'pending';
  return doubt.status === 'answered' ? 'answered' : 'pending';
};

const hasAiAnswer = doubt => (doubt.responses || []).some(response => response.authorType === 'ai');
const hasTeacherAnswer = doubt => (doubt.responses || []).some(response => response.authorType === 'teacher');

const getStatusLabel = doubt => {
  if (doubt.status === 'escalated') return 'Sent to Teacher';
  const status = getDoubtStatus(doubt);
  if (status === 'resolved') return 'Resolved';
  if (status === 'pending') return 'Pending';
  return hasAiAnswer(doubt) && !hasTeacherAnswer(doubt) ? 'AI Answered' : 'Answered';
};

const getStatusClass = doubt => {
  if (doubt.status === 'escalated') return 'bg-amber-50 text-amber-800 ring-amber-200';
  const status = getDoubtStatus(doubt);
  if (status === 'resolved') return 'bg-emerald-50 text-emerald-700 ring-emerald-200';
  if (status === 'pending') return 'bg-amber-50 text-amber-700 ring-amber-200';
  if (hasAiAnswer(doubt) && !hasTeacherAnswer(doubt)) return 'bg-violet-50 text-violet-700 ring-violet-200';
  return 'bg-blue-50 text-blue-700 ring-blue-200';
};

const getLatestMessage = doubt => {
  const responses = doubt.responses || [];
  const latest = responses[responses.length - 1];
  if (!latest) return doubt.question || '';
  const prefix = latest.authorType === 'teacher' ? 'Teacher: '
    : latest.authorType === 'ai' ? 'AI Tutor: '
      : 'You: ';
  return `${prefix}${latest.message || ''}`;
};

const formatTime = value => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const minutes = Math.floor((Date.now() - date.getTime()) / 60000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h ago`;
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
};

const formatMessageTime = value => {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
};

const DoubtResolution = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const autoAskHandled = useRef(false);
  const student = readStudent();
  const studentEmail = student.email || '';
  const studentName = student.name || student.fullName || studentEmail.split('@')[0] || 'Student';
  const [doubts, setDoubts] = useState([]);
  const [selectedDoubt, setSelectedDoubt] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [filterStatus, setFilterStatus] = useState('all');
  const [mobileShowThread, setMobileShowThread] = useState(false);
  const [showAskModal, setShowAskModal] = useState(false);
  const [enrolledClasses, setEnrolledClasses] = useState([]);
  const [classesLoading, setClassesLoading] = useState(false);
  const [classesError, setClassesError] = useState('');
  const [form, setForm] = useState(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [replying, setReplying] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [systemNotice, setSystemNotice] = useState('');
  const [toast, setToast] = useState(null);
  const threadEndRef = useRef(null);
  const toastTimer = useRef(null);

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3500);
  };

  const refreshDoubts = useCallback(async selectedId => {
    if (!studentEmail) {
      setLoading(false);
      setError('Please log in to access doubt resolution.');
      return [];
    }

    setLoading(true);
    setError('');
    try {
      const response = await apiService.getStudentDoubts(studentEmail);
      const items = Array.isArray(response.data) ? response.data : [];
      setDoubts(items);
      setSelectedDoubt(current =>
        items.find(item => item._id === selectedId) ||
        items.find(item => item._id === current?._id) ||
        items[0] ||
        null
      );
      if (items.length === 0) setMobileShowThread(false);
      return items;
    } catch (loadError) {
      setError(loadError.message || 'Could not load your doubts.');
      return [];
    } finally {
      setLoading(false);
    }
  }, [studentEmail]);

  useEffect(() => {
    refreshDoubts();
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, [refreshDoubts]);

  useEffect(() => {
    if (selectedDoubt) {
      threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [selectedDoubt]);

  const updateDoubt = updated => {
    setSelectedDoubt(updated);
    setDoubts(current => current.map(doubt => doubt._id === updated._id ? updated : doubt));
  };

  const selectDoubt = async doubt => {
    setSelectedDoubt(doubt);
    setMobileShowThread(true);
    setSystemNotice('');
    setReplyText('');
    try {
      const response = await apiService.getStudentDoubt(studentEmail, doubt._id);
      if (response.data) updateDoubt(response.data);
    } catch (loadError) {
      showToast(loadError.message || 'Could not open this doubt.', 'error');
    }
  };

  const openAskModal = useCallback(async (prefill = {}) => {
    setForm({
      ...EMPTY_FORM,
      classId: prefill.classId || enrolledClasses[0]?._id || '',
      topic: prefill.topic || ''
    });
    setClassesError('');
    setShowAskModal(true);
    setClassesLoading(true);
    try {
      const response = await apiService.getStudentClasses();
      const classes = (response.data || [])
        .map(entry => entry.class || entry)
        .filter(classItem => classItem?._id);
      setEnrolledClasses(classes);
      setForm(current => ({
        ...current,
        classId: classes.some(classItem => classItem._id === current.classId)
          ? current.classId
          : classes.find(classItem => classItem._id === prefill.classId)?._id || classes[0]?._id || '',
        topic: current.topic || prefill.topic || ''
      }));
    } catch (loadError) {
      setClassesError(loadError.message || 'Could not load your classes.');
    } finally {
      setClassesLoading(false);
    }
  }, [enrolledClasses]);

  useEffect(() => {
    if (searchParams.get('ask') !== '1' || autoAskHandled.current) return;
    autoAskHandled.current = true;
    void openAskModal({
      classId: searchParams.get('classId') || '',
      topic: searchParams.get('topic') || ''
    });
    setSearchParams({}, { replace: true });
  }, [openAskModal, searchParams, setSearchParams]);

  const submitDoubt = async mode => {
    const question = form.question.trim();
    if (!form.classId || !question) {
      showToast('Choose a class and enter your question.', 'error');
      return;
    }

    const selectedClass = enrolledClasses.find(classItem => classItem._id === form.classId);
    if (!selectedClass) {
      showToast('Select one of your enrolled classes.', 'error');
      return;
    }

    const subject = selectedClass.subject || selectedClass.name || 'General';
    const title = question.length > 60 ? `${question.slice(0, 57).trimEnd()}...` : question;
    setSubmitting(true);
    let aiAnswer = '';
    let aiError = '';

    try {
      if (mode === 'ai') {
        setAiLoading(true);
        try {
          aiAnswer = await apiService.askDoubtTutor({
            question,
            subject,
            topic: form.topic.trim(),
            classId: form.classId,
            studentEmail
          });
        } catch (requestError) {
          aiError = requestError.message || 'AI Tutor could not respond right now.';
        } finally {
          setAiLoading(false);
        }
      }

      const response = await apiService.createStudentDoubt({
        studentEmail,
        studentName,
        title,
        question,
        subject,
        topic: form.topic.trim(),
        classId: form.classId,
        category: 'general',
        priority: 'medium',
        initialAiAnswer: aiAnswer
      });

      const created = response.data;
      if (!created?._id) throw new Error('The doubt was not returned by the server.');
      setShowAskModal(false);
      setForm(EMPTY_FORM);
      setSelectedDoubt(created);
      setDoubts(current => [created, ...current.filter(item => item._id !== created._id)]);
      setMobileShowThread(true);
      setSystemNotice(aiError);
      showToast(
        aiError ? 'Your doubt was sent to your teacher. AI Tutor is unavailable.' : 'Your doubt has been created.',
        aiError ? 'error' : 'success'
      );
      void refreshDoubts(created._id);
    } catch (submitError) {
      showToast(submitError.message || 'Could not create your doubt.', 'error');
    } finally {
      setSubmitting(false);
      setAiLoading(false);
    }
  };

  const sendReply = async event => {
    event.preventDefault();
    if (!replyText.trim() || !selectedDoubt || getDoubtStatus(selectedDoubt) === 'resolved') return;

    setReplying(true);
    try {
      const response = await apiService.replyToStudentDoubt(
        studentEmail,
        selectedDoubt._id,
        replyText.trim()
      );
      updateDoubt(response.data);
      setReplyText('');
    } catch (replyError) {
      showToast(replyError.message || 'Could not send your message.', 'error');
    } finally {
      setReplying(false);
    }
  };

  const markResolved = async () => {
    if (!selectedDoubt) return;
    try {
      const response = await apiService.resolveStudentDoubt(studentEmail, selectedDoubt._id);
      updateDoubt(response.data);
      setSystemNotice('');
      showToast('Doubt marked as resolved.');
    } catch (statusError) {
      showToast(statusError.message || 'Could not resolve this doubt.', 'error');
    }
  };

  const updateStatus = async (status, notice) => {
    if (!selectedDoubt) return;
    try {
      const response = await apiService.updateStudentDoubtStatus(
        studentEmail,
        selectedDoubt._id,
        status
      );
      updateDoubt(response.data);
      setSystemNotice(notice);
      showToast(notice);
    } catch (statusError) {
      showToast(statusError.message || 'Could not update this doubt.', 'error');
    }
  };

  const deleteDoubt = async () => {
    if (!selectedDoubt || !window.confirm('Delete this doubt? This cannot be undone.')) return;
    try {
      await apiService.deleteStudentDoubt(studentEmail, selectedDoubt._id);
      const remaining = doubts.filter(doubt => doubt._id !== selectedDoubt._id);
      setDoubts(remaining);
      setSelectedDoubt(remaining[0] || null);
      setMobileShowThread(remaining.length > 0);
      setSystemNotice('');
      showToast('Doubt deleted.');
    } catch (deleteError) {
      showToast(deleteError.message || 'Could not delete this doubt.', 'error');
    }
  };

  const counts = useMemo(() => ({
    all: doubts.length,
    pending: doubts.filter(doubt => getDoubtStatus(doubt) === 'pending').length,
    answered: doubts.filter(doubt => getDoubtStatus(doubt) === 'answered').length,
    resolved: doubts.filter(doubt => getDoubtStatus(doubt) === 'resolved').length
  }), [doubts]);

  const filteredDoubts = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return doubts.filter(doubt => {
      const status = getDoubtStatus(doubt);
      const matchesStatus = filterStatus === 'all' || status === filterStatus;
      const searchable = [
        doubt.title,
        doubt.subject,
        doubt.topic,
        doubt.class?.name,
        doubt.question,
        getLatestMessage(doubt)
      ].filter(Boolean).join(' ').toLowerCase();
      return matchesStatus && (!query || searchable.includes(query));
    });
  }, [doubts, filterStatus, searchTerm]);

  const selectedIsResolved = selectedDoubt && getDoubtStatus(selectedDoubt) === 'resolved';
  const selectedHasAi = selectedDoubt && hasAiAnswer(selectedDoubt);
  const selectedHasTeacher = selectedDoubt && hasTeacherAnswer(selectedDoubt);
  const showHandoff = selectedDoubt &&
    getDoubtStatus(selectedDoubt) === 'answered' &&
    selectedDoubt.status !== 'escalated' &&
    selectedHasAi &&
    !selectedHasTeacher;

  const renderAttachments = files => (files || []).map((file, index) => {
    const url = apiService.getStudentDoubtAttachmentUrl(file);
    if (!url) return null;
    const name = file.originalName || file.filename || `Attachment ${index + 1}`;
    const isImage = /^image\//i.test(file.mimetype || '') || /\.(png|jpe?g|gif|webp)$/i.test(name);
    return isImage ? (
      <a key={`${name}-${index}`} href={url} target="_blank" rel="noreferrer" className="mt-2 block">
        <img src={url} alt={name} className="max-h-56 max-w-full rounded-xl border border-slate-200 object-contain" />
      </a>
    ) : (
      <a key={`${name}-${index}`} href={url} target="_blank" rel="noreferrer" className="mt-2 inline-flex max-w-full items-center gap-2 rounded-lg border border-slate-200 bg-white/70 px-3 py-2 text-xs font-medium text-indigo-700 hover:bg-white">
        <span className="truncate">{name}</span>
      </a>
    );
  });

  const isAiHandoffReply = response => {
    const responses = selectedDoubt?.responses || [];
    const lastAiResponse = [...responses].reverse().find(item => item.authorType === 'ai');
    return showHandoff && response === lastAiResponse;
  };

  const renderMessage = (message, authorType, createdAt, key, attachments = []) => {
    const isStudent = authorType === 'student';
    const isTeacher = authorType === 'teacher';
    const name = isStudent ? 'You' : isTeacher ? 'Teacher' : 'AI Tutor';
    const bubbleClass = isStudent
      ? 'rounded-br-sm bg-indigo-600 text-white'
      : isTeacher
        ? 'rounded-bl-sm border border-emerald-100 bg-emerald-50 text-slate-800'
        : 'rounded-bl-sm border border-violet-100 bg-violet-50 text-slate-800';
    const badgeClass = isTeacher
      ? 'bg-emerald-100 text-emerald-800'
      : isStudent
        ? 'bg-indigo-100 text-indigo-800'
        : 'bg-violet-100 text-violet-800';

    return (
      <div key={key} className={`flex ${isStudent ? 'justify-end' : 'justify-start'}`}>
        <div className={`flex max-w-[88%] gap-3 ${isStudent ? 'flex-row-reverse' : ''}`}>
          <div className={`mt-5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold ${isTeacher ? 'bg-emerald-100 text-emerald-700' : isStudent ? 'bg-indigo-100 text-indigo-700' : 'bg-violet-100 text-violet-700'}`}>
            {isTeacher ? 'T' : isStudent ? studentName.charAt(0).toUpperCase() : <SparklesIcon className="h-4 w-4" />}
          </div>
          <div className={`flex min-w-0 flex-col ${isStudent ? 'items-end' : 'items-start'}`}>
            <div className={`mb-1 flex flex-wrap items-center gap-2 ${isStudent ? 'justify-end' : ''}`}>
              <span className="text-xs font-semibold text-slate-700">{name}</span>
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${badgeClass}`}>
                {isTeacher ? 'Teacher ✓' : isStudent ? 'You' : 'AI Tutor ✨'}
              </span>
              <time className="text-[10px] text-slate-400">{formatMessageTime(createdAt)}</time>
            </div>
            <div className={`max-w-full whitespace-pre-wrap break-words rounded-2xl px-4 py-3 text-sm leading-relaxed ${bubbleClass}`}>
              {message}
              {renderAttachments(attachments)}
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="h-[calc(100vh-3.25rem)] min-h-[480px] w-full overflow-hidden bg-slate-100 lg:h-[calc(100vh-4rem)]">
      {toast && (
        <div role="status" className={`fixed right-4 top-4 z-[70] max-w-sm rounded-xl px-4 py-3 text-sm font-medium text-white shadow-lg ${toast.type === 'error' ? 'bg-rose-600' : 'bg-emerald-600'}`}>
          {toast.message}
        </div>
      )}

      <div className="flex h-full min-h-0 flex-col overflow-hidden border-y border-slate-200 bg-white lg:flex-row lg:border-x">
        <aside className={`min-h-0 w-full flex-col border-b border-slate-200 bg-white lg:w-[32%] lg:min-w-[300px] lg:border-b-0 lg:border-r ${mobileShowThread ? 'hidden lg:flex' : 'flex'}`}>
          <header className="border-b border-slate-100 px-5 pb-4 pt-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h1 className="text-xl font-bold tracking-tight text-slate-900">My Doubts</h1>
                <p className="mt-1 text-xs text-slate-500">Questions and teacher replies</p>
              </div>
              <button onClick={openAskModal} className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-indigo-600 px-3 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700">
                <PlusCircleIcon className="h-5 w-5" />
                <span>Ask a Doubt</span>
              </button>
            </div>
            <div className="relative mt-4">
              <MagnifyingGlassIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={searchTerm}
                onChange={event => setSearchTerm(event.target.value)}
                placeholder="Search doubts..."
                aria-label="Search doubts"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-3 text-sm outline-none transition focus:border-indigo-300 focus:bg-white focus:ring-2 focus:ring-indigo-100"
              />
            </div>
            <div className="mt-3 flex gap-1.5 overflow-x-auto pb-1">
              {FILTERS.map(filter => (
                <button
                  key={filter.value}
                  onClick={() => setFilterStatus(filter.value)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition ${filterStatus === filter.value ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
                >
                  {filter.label}
                  <span className={`rounded-full px-1.5 py-0.5 text-[10px] ${filterStatus === filter.value ? 'bg-white/20 text-white' : 'bg-white text-slate-500'}`}>
                    {counts[filter.value]}
                  </span>
                </button>
              ))}
            </div>
          </header>

          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            {loading ? (
              <div className="flex h-40 items-center justify-center">
                <div className="h-8 w-8 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" />
              </div>
            ) : error ? (
              <div className="rounded-xl border border-rose-100 bg-rose-50 p-4 text-sm text-rose-700">
                <p>{error}</p>
                <button onClick={() => refreshDoubts(selectedDoubt?._id)} className="mt-2 font-semibold underline">Try again</button>
              </div>
            ) : filteredDoubts.length === 0 ? (
              <div className="px-4 py-10 text-center">
                <ChatBubbleLeftRightIcon className="mx-auto h-9 w-9 text-slate-300" />
                <p className="mt-3 text-sm font-semibold text-slate-700">
                  {doubts.length ? 'No doubts match this filter.' : 'No doubts yet'}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {doubts.length ? 'Try another filter or search.' : 'Ask a question to start a conversation.'}
                </p>
              </div>
            ) : (
              <div className="space-y-1.5">
                {filteredDoubts.map(doubt => {
                  const isSelected = selectedDoubt?._id === doubt._id;
                  const className = doubt.class?.name || doubt.subject || 'Course';
                  const preview = getLatestMessage(doubt);
                  const latest = (doubt.responses || []).slice(-1)[0];
                  const timestamp = latest?.createdAt || doubt.updatedAt || doubt.createdAt;
                  return (
                    <button
                      key={doubt._id}
                      onClick={() => selectDoubt(doubt)}
                      className={`w-full rounded-xl border p-3 text-left transition ${isSelected ? 'border-indigo-200 bg-indigo-50/80 shadow-sm' : 'border-transparent hover:border-slate-200 hover:bg-slate-50'}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900">{doubt.title}</h2>
                        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${getStatusClass(doubt)}`}>
                          {getStatusLabel(doubt)}
                        </span>
                      </div>
                      <div className="mt-2 flex min-w-0 flex-wrap items-center gap-1.5">
                        <span className="max-w-full truncate rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700">{className}</span>
                        {doubt.topic && <span className="max-w-full truncate rounded-full bg-slate-100 px-2 py-0.5 text-[10px] text-slate-600">{doubt.topic}</span>}
                      </div>
                      <div className="mt-2 flex items-center justify-between gap-2">
                        <p className="min-w-0 flex-1 truncate text-xs text-slate-500">{preview}</p>
                        <time className="shrink-0 text-[10px] text-slate-400">{formatTime(timestamp)}</time>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </aside>

        <main className={`min-h-0 min-w-0 flex-1 flex-col bg-slate-50 ${mobileShowThread ? 'flex' : 'hidden lg:flex'}`}>
          {selectedDoubt ? (
            <>
              <header className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 sm:px-6">
                <div className="flex min-w-0 items-center gap-3">
                  <button
                    onClick={() => setMobileShowThread(false)}
                    aria-label="Back to doubts"
                    className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 lg:hidden"
                  >
                    <ArrowLeftIcon className="h-5 w-5" />
                  </button>
                  <div className="min-w-0">
                    <h2 className="truncate text-base font-bold text-slate-900 sm:text-lg">{selectedDoubt.title}</h2>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <span className="max-w-[180px] truncate rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700">{selectedDoubt.class?.name || selectedDoubt.subject || 'Course'}</span>
                      {selectedDoubt.topic && <span className="max-w-[180px] truncate rounded-full bg-slate-100 px-2 py-0.5 text-[10px] text-slate-600">{selectedDoubt.topic}</span>}
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${getStatusClass(selectedDoubt)}`}>{getStatusLabel(selectedDoubt)}</span>
                    </div>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {selectedIsResolved ? (
                    <button onClick={() => updateStatus('pending', 'This doubt has been reopened and sent to your teacher.')} className="rounded-lg border border-indigo-200 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 sm:text-sm">
                      Reopen
                    </button>
                  ) : (
                    <button onClick={markResolved} className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 sm:text-sm">
                      <CheckCircleIcon className="h-4 w-4" />
                      <span className="hidden sm:inline">Mark Resolved</span>
                      <span className="sm:hidden">Resolve</span>
                    </button>
                  )}
                  <details className="relative">
                    <summary aria-label="More thread actions" className="flex h-9 w-9 cursor-pointer list-none items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 [&::-webkit-details-marker]:hidden">
                      <EllipsisHorizontalIcon className="h-5 w-5" />
                    </summary>
                    <div className="absolute right-0 top-10 z-20 w-40 rounded-xl border border-slate-200 bg-white p-1 shadow-xl">
                      <button onClick={deleteDoubt} className="w-full rounded-lg px-3 py-2 text-left text-sm font-medium text-rose-600 hover:bg-rose-50">Delete doubt</button>
                    </div>
                  </details>
                </div>
              </header>

              <section className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-8">
                <div className="mx-auto max-w-3xl space-y-5">
                  {renderMessage(
                    selectedDoubt.question,
                    'student',
                    selectedDoubt.createdAt,
                    `question-${selectedDoubt._id}`,
                    selectedDoubt.attachments
                  )}
                  {(selectedDoubt.responses || []).map((response, index) => (
                    <React.Fragment key={response._id || `${response.authorType}-${index}`}>
                      {renderMessage(
                        response.message,
                        response.authorType || 'teacher',
                        response.createdAt,
                        response._id || `response-${index}`,
                        response.attachments
                      )}
                      {isAiHandoffReply(response) && (
                        <div className="ml-auto mr-11 flex max-w-[88%] flex-wrap gap-2">
                          <button onClick={markResolved} className="rounded-lg border border-emerald-200 bg-white px-3 py-2 text-xs font-semibold text-emerald-700 shadow-sm hover:bg-emerald-50">
                            ✓ Got it! Mark Resolved
                          </button>
                          <button onClick={() => updateStatus('escalated', 'Your question has been sent to your teacher.')} className="rounded-lg border border-indigo-200 bg-white px-3 py-2 text-xs font-semibold text-indigo-700 shadow-sm hover:bg-indigo-50">
                            ✋ Still confused? Ask Teacher
                          </button>
                        </div>
                      )}
                    </React.Fragment>
                  ))}
                  {aiLoading && (
                    <div className="flex items-center gap-3">
                      <div className="flex h-8 w-8 items-center justify-center rounded-full bg-violet-100 text-violet-700"><SparklesIcon className="h-4 w-4" /></div>
                      <div className="rounded-2xl rounded-bl-sm border border-violet-100 bg-violet-50 px-4 py-3 text-sm text-violet-700">AI Tutor is thinking…</div>
                    </div>
                  )}
                  {systemNotice && (
                    <div role="status" className="mx-auto max-w-xl rounded-xl border border-indigo-100 bg-indigo-50 px-4 py-3 text-center text-xs font-medium text-indigo-800">
                      {systemNotice}
                    </div>
                  )}
                  <div ref={threadEndRef} />
                </div>
              </section>

              <footer className="shrink-0 border-t border-slate-200 bg-white px-4 py-3 sm:px-6">
                {selectedIsResolved ? (
                  <div className="flex items-center justify-between gap-3 rounded-xl bg-emerald-50 px-4 py-3">
                    <p className="text-sm font-medium text-emerald-800">This doubt is resolved.</p>
                    <button onClick={() => updateStatus('pending', 'This doubt has been reopened and sent to your teacher.')} className="shrink-0 rounded-lg bg-white px-3 py-2 text-xs font-semibold text-indigo-700 shadow-sm ring-1 ring-indigo-100 hover:bg-indigo-50">
                      Reopen
                    </button>
                  </div>
                ) : (
                  <form onSubmit={sendReply} className="mx-auto flex max-w-3xl items-center gap-2">
                    <input
                      value={replyText}
                      onChange={event => setReplyText(event.target.value)}
                      placeholder="Type a follow-up message... (Enter to send)"
                      aria-label="Type a follow-up message"
                      className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm outline-none transition focus:border-indigo-300 focus:bg-white focus:ring-2 focus:ring-indigo-100"
                    />
                    <button type="submit" disabled={!replyText.trim() || replying} className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50">
                      <PaperAirplaneIcon className="h-4 w-4" />
                      <span className="hidden sm:inline">{replying ? 'Sending…' : 'Send'}</span>
                    </button>
                  </form>
                )}
              </footer>
            </>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
              {error ? (
                <>
                  <ExclamationTriangleIcon className="h-10 w-10 text-amber-500" />
                  <p className="mt-3 text-sm font-semibold text-slate-800">{error}</p>
                  <button onClick={() => refreshDoubts()} className="mt-3 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white">Try again</button>
                </>
              ) : (
                <>
                  <ChatBubbleLeftRightIcon className="h-12 w-12 text-slate-300" />
                  <h2 className="mt-4 text-lg font-bold text-slate-800">Your doubt workspace</h2>
                  <p className="mt-1 max-w-sm text-sm text-slate-500">Choose a conversation from the list or ask a new question.</p>
                  <button onClick={openAskModal} className="mt-4 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700">
                    <PlusCircleIcon className="h-4 w-4" /> Ask a Doubt
                  </button>
                </>
              )}
            </div>
          )}
        </main>
      </div>

      {showAskModal && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/45 p-4" role="presentation">
          <section role="dialog" aria-modal="true" aria-labelledby="ask-doubt-title" className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white shadow-2xl">
            <header className="flex items-start justify-between border-b border-slate-100 px-5 py-4 sm:px-6">
              <div>
                <h2 id="ask-doubt-title" className="text-lg font-bold text-slate-900">Ask a Doubt</h2>
                <p className="mt-1 text-xs text-slate-500">Choose a class and tell us what you’re stuck on.</p>
              </div>
              <button onClick={() => setShowAskModal(false)} aria-label="Close dialog" className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
                <XMarkIcon className="h-5 w-5" />
              </button>
            </header>
            <div className="space-y-4 p-5 sm:p-6">
              <label className="block text-sm font-semibold text-slate-700">
                Course / Class <span className="text-rose-500">*</span>
                <select
                  value={form.classId}
                  onChange={event => setForm(current => ({ ...current, classId: event.target.value }))}
                  disabled={classesLoading || enrolledClasses.length === 0}
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-normal outline-none focus:border-indigo-300 focus:ring-2 focus:ring-indigo-100 disabled:bg-slate-50"
                >
                  <option value="">{classesLoading ? 'Loading your classes…' : 'Select a class'}</option>
                  {enrolledClasses.map(classItem => (
                    <option key={classItem._id} value={classItem._id}>
                      {classItem.name}{classItem.subject ? ` · ${classItem.subject}` : ''}
                    </option>
                  ))}
                </select>
              </label>
              {classesError && <p role="alert" className="text-sm text-rose-600">{classesError}</p>}
              {!classesLoading && !classesError && enrolledClasses.length === 0 && (
                <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">You are not enrolled in a class yet. Join a class before asking a doubt.</p>
              )}

              <label className="block text-sm font-semibold text-slate-700">
                Topic <span className="font-normal text-slate-400">optional</span>
                <input
                  value={form.topic}
                  onChange={event => setForm(current => ({ ...current, topic: event.target.value }))}
                  maxLength={120}
                  placeholder="e.g., Chapter 4 - Quadratic Equations"
                  className="mt-1.5 w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-normal outline-none focus:border-indigo-300 focus:ring-2 focus:ring-indigo-100"
                />
              </label>

              <label className="block text-sm font-semibold text-slate-700">
                Question <span className="text-rose-500">*</span>
                <textarea
                  value={form.question}
                  onChange={event => setForm(current => ({ ...current, question: event.target.value }))}
                  maxLength={2000}
                  rows={5}
                  placeholder="Describe what you’re confused about and what you’ve tried so far…"
                  className="mt-1.5 w-full resize-y rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-normal leading-relaxed outline-none focus:border-indigo-300 focus:ring-2 focus:ring-indigo-100"
                />
              </label>

              <div className="space-y-2 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => submitDoubt('ai')}
                  disabled={submitting || classesLoading || !form.classId || !form.question.trim()}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <SparklesIcon className="h-5 w-5" />
                  {aiLoading ? 'Getting an AI response…' : submitting ? 'Creating your doubt…' : '✨ Ask AI Tutor First'}
                </button>
                <button
                  type="button"
                  onClick={() => submitDoubt('teacher')}
                  disabled={submitting || classesLoading || !form.classId || !form.question.trim()}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-indigo-200 bg-white px-4 py-3 text-sm font-semibold text-indigo-700 transition hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {submitting && !aiLoading ? 'Sending…' : 'Send Directly to Teacher'}
                </button>
                <p className="text-center text-[11px] text-slate-400">File attachments aren’t supported by the current doubt upload API.</p>
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};

export default DoubtResolution;
