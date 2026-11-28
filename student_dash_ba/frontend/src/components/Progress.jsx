import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AcademicCapIcon,
  ArrowDownIcon,
  ArrowUpIcon,
  BookOpenIcon,
  ChatBubbleLeftRightIcon,
  CheckCircleIcon,
  FireIcon,
  LightBulbIcon,
  SparklesIcon,
  TrophyIcon
} from '@heroicons/react/24/outline';
import apiService from '../services/api';

const EMPTY_PROGRESS = {
  kpis: {
    overallScore: null,
    scoreDelta: null,
    assignmentsCompleted: 0,
    assignmentsTotal: 0,
    assignmentsMissing: 0,
    quizzesTaken: 0,
    doubtsResolved: 0,
    studyStreak: 0
  },
  focusInsight: '',
  weakTopics: [],
  performanceTrend: [],
  subjectMastery: [],
  activityHeatmap: [],
  milestones: []
};

const TIMEFRAMES = [
  { value: '7d', label: '7D' },
  { value: '30d', label: '30D' },
  { value: 'all', label: 'All' }
];

const formatScore = value => value === null || value === undefined ? '—' : `${Math.round(value)}%`;

const heatmapColor = count => {
  if (!count) return 'bg-slate-100';
  if (count === 1) return 'bg-indigo-100';
  if (count <= 3) return 'bg-indigo-300';
  if (count <= 6) return 'bg-indigo-500';
  return 'bg-indigo-700';
};

const PerformanceChart = ({ points }) => {
  if (!points.length) {
    return (
      <div className="flex h-64 items-center justify-center rounded-xl bg-slate-50 text-center text-sm text-slate-500">
        Graded assignments and completed quizzes will appear here.
      </div>
    );
  }

  const left = 52;
  const right = 700;
  const top = 24;
  const bottom = 220;
  const chartPoints = points.map((point, index) => {
    const x = points.length === 1
      ? (left + right) / 2
      : left + (index / (points.length - 1)) * (right - left);
    const y = bottom - (Math.max(0, Math.min(100, point.score)) / 100) * (bottom - top);
    return { ...point, x, y };
  });
  const line = chartPoints.map(point => `${point.x},${point.y}`).join(' ');
  const area = `${left},${bottom} ${line} ${right},${bottom}`;
  const labelIndexes = new Set([
    0,
    chartPoints.length - 1,
    Math.floor((chartPoints.length - 1) / 2)
  ]);

  return (
    <div className="h-64 w-full">
      <svg viewBox="0 0 720 270" className="h-full w-full" role="img" aria-label="Score progression over time">
        <defs>
          <linearGradient id="progress-area-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#6366f1" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#6366f1" stopOpacity="0.01" />
          </linearGradient>
        </defs>
        {[0, 25, 50, 75, 100].map(score => {
          const y = bottom - (score / 100) * (bottom - top);
          return (
            <g key={score}>
              <line x1={left} x2={right} y1={y} y2={y} stroke="#e2e8f0" strokeDasharray="3 5" />
              <text x="4" y={y + 4} fill="#94a3b8" fontSize="11">{score}%</text>
            </g>
          );
        })}
        <polygon points={area} fill="url(#progress-area-fill)" />
        {chartPoints.length > 1 && <polyline points={line} fill="none" stroke="#4f46e5" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />}
        {chartPoints.map((point, index) => (
          <circle key={`${point.label}-${index}`} cx={point.x} cy={point.y} r="4" fill="#4f46e5" stroke="white" strokeWidth="2">
            <title>{`${point.label}: ${point.score}% (${point.type})`}</title>
          </circle>
        ))}
        {chartPoints.map((point, index) => labelIndexes.has(index) && (
          <text key={`label-${index}`} x={point.x} y="250" textAnchor="middle" fill="#64748b" fontSize="11">
            {point.label}
          </text>
        ))}
      </svg>
    </div>
  );
};

const ActivityHeatmap = ({ values }) => {
  const cells = useMemo(() => {
    if (!values.length) return [];
    const first = new Date(`${values[0].date}T00:00:00.000Z`);
    const leadingBlanks = first.getUTCDay();
    return [...Array(leadingBlanks).fill(null), ...values];
  }, [values]);
  const totalActivity = values.reduce((sum, item) => sum + item.count, 0);

  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium text-slate-700">Daily learning activity</p>
        <span className="text-xs text-slate-500">{totalActivity} recorded actions</span>
      </div>
      <div className="mt-3 overflow-x-auto pb-2">
        <div
          className="grid w-max gap-1"
          style={{
            gridAutoFlow: 'column',
            gridTemplateRows: 'repeat(7, 0.8rem)',
            gridAutoColumns: '0.8rem'
          }}
          aria-label="Daily activity heatmap"
        >
          {cells.map((item, index) => item ? (
            <span
              key={item.date}
              title={`${item.date}: ${item.count} ${item.count === 1 ? 'activity' : 'activities'}`}
              className={`rounded-[3px] ${heatmapColor(item.count)}`}
            />
          ) : <span key={`blank-${index}`} aria-hidden="true" />)}
        </div>
      </div>
      <div className="mt-1 flex items-center justify-end gap-1.5 text-[10px] text-slate-500">
        <span>Less</span>
        {['bg-slate-100', 'bg-indigo-100', 'bg-indigo-300', 'bg-indigo-500', 'bg-indigo-700'].map(color => (
          <span key={color} className={`h-3 w-3 rounded-[3px] ${color}`} />
        ))}
        <span>More</span>
      </div>
    </div>
  );
};

const Progress = () => {
  const navigate = useNavigate();
  const [classes, setClasses] = useState([]);
  const [classId, setClassId] = useState('all');
  const [timeframe, setTimeframe] = useState('30d');
  const [progress, setProgress] = useState(EMPTY_PROGRESS);
  const [loading, setLoading] = useState(true);
  const [classesLoading, setClassesLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    apiService.getStudentClasses()
      .then(response => {
        if (!active) return;
        const enrolled = (response.data || [])
          .map(entry => entry.class && typeof entry.class === 'object' ? entry.class : entry)
          .filter(classItem => classItem?._id);
        setClasses(enrolled);
      })
      .catch(loadError => {
        if (active) setError(loadError.message || 'Could not load your enrolled classes.');
      })
      .finally(() => {
        if (active) setClassesLoading(false);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiService.getProgress({ classId, timeframe })
      .then(response => {
        if (!active) return;
        setProgress(response.data || EMPTY_PROGRESS);
        setError('');
      })
      .catch(loadError => {
        if (active) setError(loadError.message || 'Could not load learning progress.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [classId, timeframe, reloadKey]);

  const kpis = progress.kpis || EMPTY_PROGRESS.kpis;
  const change = kpis.scoreDelta;
  const practiceQuiz = topic => {
    const params = new URLSearchParams();
    params.set('mode', 'practice');
    if (topic.subject) params.set('subject', topic.subject);
    if (topic.topic) params.set('topic', topic.topic);
    if (topic.classId) params.set('classId', topic.classId);
    navigate(`/quiz?${params.toString()}`);
  };
  const askTutor = topic => {
    const params = new URLSearchParams({ ask: '1' });
    if (topic.classId) params.set('classId', topic.classId);
    if (topic.topic) params.set('topic', topic.topic);
    navigate(`/doubts?${params.toString()}`);
  };

  if (loading && !progress.performanceTrend.length && !progress.subjectMastery.length) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <div className="flex min-h-96 items-center justify-center">
          <div className="text-center">
            <div className="mx-auto h-10 w-10 animate-spin rounded-full border-2 border-indigo-600 border-t-transparent" />
            <p className="mt-4 font-medium text-slate-700">Loading your learning progress…</p>
          </div>
        </div>
      </div>
    );
  }

  if (error && !progress.focusInsight) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <div className="rounded-2xl border border-rose-100 bg-white p-8 text-center">
          <p className="font-semibold text-slate-900">Progress is unavailable</p>
          <p className="mt-2 text-sm text-rose-700">{error}</p>
          <button onClick={() => setReloadKey(value => value + 1)} className="mt-4 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700">
            Try again
          </button>
        </div>
      </div>
    );
  }

  return (
    <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      <header className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Learning Progress</h1>
          <p className="mt-1 text-sm text-slate-500">A data-based view of your learning activity and results.</p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <label>
            <span className="sr-only">Filter by class</span>
            <select
              value={classId}
              onChange={event => setClassId(event.target.value)}
              disabled={classesLoading}
              className="w-full min-w-48 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-medium text-slate-700 outline-none focus:border-indigo-300 focus:ring-2 focus:ring-indigo-100"
            >
              <option value="all">All Classes</option>
              {classes.map(classItem => (
                <option key={classItem._id} value={classItem._id}>{classItem.name}</option>
              ))}
            </select>
          </label>
          <div className="flex rounded-xl bg-slate-100 p-1" role="group" aria-label="Select timeframe">
            {TIMEFRAMES.map(item => (
              <button
                key={item.value}
                onClick={() => setTimeframe(item.value)}
                aria-pressed={timeframe === item.value}
                className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${
                  timeframe === item.value ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </header>

      {error && <p role="status" className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">{error}</p>}

      <section aria-label="Progress summary" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <article className="rounded-2xl border border-indigo-100 bg-white p-5 shadow-sm">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-sm font-medium text-slate-500">Overall Score</p>
              <p className="mt-2 text-3xl font-bold text-indigo-700">{formatScore(kpis.overallScore)}</p>
            </div>
            <ChartIcon />
          </div>
          <div className={`mt-4 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${
            change === null ? 'bg-slate-100 text-slate-500' : change >= 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
          }`}>
            {change === null ? 'No prior period' : (
              <>
                {change >= 0 ? <ArrowUpIcon className="h-3.5 w-3.5" /> : <ArrowDownIcon className="h-3.5 w-3.5" />}
                {change > 0 ? '+' : ''}{change} pp
              </>
            )}
          </div>
        </article>

        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-sm font-medium text-slate-500">Assignments</p>
              <p className="mt-2 text-3xl font-bold text-slate-900">{kpis.assignmentsCompleted} <span className="text-lg font-medium text-slate-400">/ {kpis.assignmentsTotal}</span></p>
            </div>
            <CheckCircleIcon className="h-8 w-8 text-indigo-500" />
          </div>
          <div className="mt-4">
            {kpis.assignmentsMissing > 0
              ? <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800">{kpis.assignmentsMissing} Missing</span>
              : <span className="text-xs text-slate-500">No overdue assignments</span>}
          </div>
        </article>

        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-start justify-between">
            <p className="text-sm font-medium text-slate-500">Quizzes &amp; Doubts</p>
            <ChatBubbleLeftRightIcon className="h-8 w-8 text-violet-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-5">
            <div><p className="text-3xl font-bold text-slate-900">{kpis.quizzesTaken}</p><p className="text-xs text-slate-500">Quizzes taken</p></div>
            <div><p className="text-3xl font-bold text-slate-900">{kpis.doubtsResolved}</p><p className="text-xs text-slate-500">Doubts resolved</p></div>
          </div>
        </article>

        <article className="rounded-2xl border border-orange-100 bg-white p-5 shadow-sm">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-sm font-medium text-slate-500">Study Streak</p>
              <p className="mt-2 text-3xl font-bold text-slate-900">{kpis.studyStreak} <span className="text-lg font-medium text-slate-500">days</span></p>
            </div>
            <FireIcon className="h-8 w-8 text-orange-500" />
          </div>
          <p className="mt-4 text-xs text-slate-500">Consecutive days with recorded learning activity</p>
        </article>
      </section>

      <section className="mt-4 flex items-start gap-3 rounded-xl border border-indigo-100 bg-indigo-50/80 px-4 py-3 text-sm text-indigo-950">
        <SparklesIcon className="mt-0.5 h-5 w-5 shrink-0 text-indigo-600" />
        <p>{progress.focusInsight || 'Complete an assignment or quiz to start building your progress.'}</p>
      </section>

      <section className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-2">
        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="mb-5">
            <h2 className="text-lg font-bold text-slate-900">Weak Topics &amp; Focus Areas</h2>
            <p className="mt-1 text-sm text-slate-500">Topics surfaced by low scores or repeated/escalated doubts.</p>
          </div>
          {progress.weakTopics?.length ? (
            <div className="divide-y divide-slate-100">
              {progress.weakTopics.map((topic, index) => (
                <div key={`${topic.classId || 'general'}-${topic.topic}-${index}`} className="py-4 first:pt-0 last:pb-0">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-900">{topic.topic}</p>
                      <p className="mt-1 truncate text-xs text-slate-500">{topic.subject || topic.className || 'Learning topic'}{topic.className ? ` · ${topic.className}` : ''}</p>
                    </div>
                    <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${
                      topic.scorePercent === null ? 'bg-amber-50 text-amber-800' : 'bg-rose-50 text-rose-700'
                    }`}>
                      {topic.scorePercent === null ? `${topic.signalCount} signals` : `${Math.round(topic.scorePercent)}%`}
                    </span>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      onClick={() => practiceQuiz(topic)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                    >
                      <AcademicCapIcon className="h-4 w-4" />Practice Quiz
                    </button>
                    <button
                      onClick={() => askTutor(topic)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-violet-200 bg-violet-50 px-3 py-2 text-xs font-semibold text-violet-800 hover:bg-violet-100"
                    >
                      <ChatBubbleLeftRightIcon className="h-4 w-4" />Ask AI Tutor
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex min-h-48 flex-col items-center justify-center rounded-xl bg-slate-50 px-5 text-center">
              <LightBulbIcon className="h-9 w-9 text-indigo-300" />
              <p className="mt-3 text-sm font-semibold text-slate-800">No weak topics detected yet</p>
              <p className="mt-1 max-w-sm text-xs leading-relaxed text-slate-500">Complete a quiz or graded assignment to unlock topic insights.</p>
            </div>
          )}
        </article>

        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="mb-2 flex items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Performance Trend</h2>
              <p className="mt-1 text-sm text-slate-500">Scores from graded assignments and completed quizzes.</p>
            </div>
            <span className="rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700">0–100%</span>
          </div>
          <PerformanceChart points={progress.performanceTrend || []} />
        </article>
      </section>

      <section className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-2">
        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="mb-5 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Subject Mastery</h2>
              <p className="mt-1 text-sm text-slate-500">Select a class to filter your dashboard.</p>
            </div>
            <BookOpenIcon className="h-6 w-6 text-indigo-500" />
          </div>
          {progress.subjectMastery?.length ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {progress.subjectMastery.map(item => (
                <button
                  key={item.classId}
                  onClick={() => setClassId(current => current === item.classId ? 'all' : item.classId)}
                  aria-pressed={classId === item.classId}
                  className={`rounded-xl border p-4 text-left transition hover:border-indigo-200 hover:bg-indigo-50/40 ${
                    classId === item.classId ? 'border-indigo-300 bg-indigo-50/70 ring-1 ring-indigo-100' : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-900">{item.className}</p>
                      <p className="mt-0.5 truncate text-xs text-slate-500">{item.subject}</p>
                    </div>
                    <span className="shrink-0 text-sm font-bold text-indigo-700">{formatScore(item.avgScore)}</span>
                  </div>
                  <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100">
                    <div className="h-full rounded-full bg-indigo-600 transition-all" style={{ width: `${item.avgScore ?? 0}%` }} />
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span>{item.assignmentsDone} assignments done</span>
                    <span>{item.doubtsCount} doubts asked</span>
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <p className="rounded-xl bg-slate-50 p-8 text-center text-sm text-slate-500">No enrolled classes are available for progress tracking.</p>
          )}
        </article>

        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="mb-5 flex items-center gap-2">
            <h2 className="text-lg font-bold text-slate-900">Activity Overview &amp; Milestones</h2>
            <TrophyIcon className="h-5 w-5 text-indigo-500" />
          </div>
          <ActivityHeatmap values={progress.activityHeatmap || []} />
          <div className="mt-6 border-t border-slate-100 pt-5">
            <h3 className="mb-4 text-sm font-semibold text-slate-800">Milestones</h3>
            {progress.milestones?.length ? (
              <div className="space-y-4">
                {progress.milestones.map(milestone => {
                  const percentage = Math.min(100, milestone.target ? (milestone.current / milestone.target) * 100 : 0);
                  return (
                    <div key={milestone.id}>
                      <div className="mb-1.5 flex items-center justify-between gap-3">
                        <span className="flex items-center gap-2 text-xs font-medium text-slate-700">
                          {milestone.unlocked && <CheckCircleIcon className="h-4 w-4 text-emerald-600" />}
                          {milestone.label}
                        </span>
                        <span className="text-xs tabular-nums text-slate-500">{milestone.current} / {milestone.target}</span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                        <div className={`h-full rounded-full ${milestone.unlocked ? 'bg-emerald-500' : 'bg-indigo-500'}`} style={{ width: `${percentage}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : <p className="text-xs text-slate-500">Milestone progress will appear as you learn.</p>}
          </div>
        </article>
      </section>
    </main>
  );
};

const ChartIcon = () => (
  <svg aria-hidden="true" viewBox="0 0 24 24" className="h-8 w-8 text-indigo-500" fill="none" stroke="currentColor" strokeWidth="1.8">
    <path strokeLinecap="round" strokeLinejoin="round" d="M3 19V5m0 14h18M7 15l4-4 3 2 6-7" />
  </svg>
);

export default Progress;
