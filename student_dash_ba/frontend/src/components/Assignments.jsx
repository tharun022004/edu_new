import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BookOpenIcon,
  ChevronDownIcon,
  ClockIcon,
  DocumentTextIcon,
  MagnifyingGlassIcon
} from '@heroicons/react/24/outline';
import apiService from '../services/api';

const STATUS_FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'pending', label: 'Pending' },
  { value: 'submitted', label: 'Turned In' },
  { value: 'graded', label: 'Graded' },
  { value: 'missing', label: 'Missing' }
];

const statusClass = {
  pending: 'bg-amber-50 text-amber-700',
  submitted: 'bg-blue-50 text-blue-700',
  graded: 'bg-violet-50 text-violet-700',
  missing: 'bg-rose-50 text-rose-700'
};

const classIdOf = assignment => String(assignment.classId?._id || assignment.classId || assignment.class?._id || assignment.class || '');
const classNameOf = assignment => assignment.classId?.name || assignment.class?.name || 'Class';
const dueDateText = value => value
  ? new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
  : 'No due date';

const Assignments = () => {
  const navigate = useNavigate();
  const [assignments, setAssignments] = useState([]);
  const [classes, setClasses] = useState([]);
  const [stats, setStats] = useState({ totalAssigned: 0, pending: 0, turnedIn: 0, missing: 0, averageScore: 0 });
  const [classFilter, setClassFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      setError('');
      try {
        const [assignmentResponse, classResponse] = await Promise.all([
          apiService.getAssessments(),
          apiService.getStudentClasses()
        ]);
        if (!active) return;
        const data = assignmentResponse.data || {};
        setAssignments(Array.isArray(data.assignments) ? data.assignments : []);
        setStats(data.stats || { totalAssigned: 0, pending: 0, turnedIn: 0, missing: 0, averageScore: 0 });
        const classData = classResponse.data;
        setClasses(Array.isArray(classData) ? classData : Array.isArray(classData?.classes) ? classData.classes : []);
      } catch (loadError) {
        if (active) setError(loadError.message || 'Could not load assignments.');
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => { active = false; };
  }, []);

  const filteredAssignments = useMemo(() => assignments.filter(assignment => {
    const matchesClass = classFilter === 'all' || classIdOf(assignment) === classFilter;
    const status = assignment.studentStatus || 'pending';
    const matchesStatus = statusFilter === 'all' || status === statusFilter;
    const matchesSearch = `${assignment.title || ''} ${assignment.topic || ''} ${classNameOf(assignment)}`.toLowerCase().includes(search.toLowerCase());
    return matchesClass && matchesStatus && matchesSearch;
  }), [assignments, classFilter, search, statusFilter]);

  const cards = [
    { label: 'Total Assigned', value: stats.totalAssigned ?? assignments.length, color: 'text-slate-900' },
    { label: 'Pending', value: stats.pending ?? 0, color: 'text-amber-700' },
    { label: 'Turned In', value: stats.turnedIn ?? 0, color: 'text-blue-700' },
    { label: 'Missing', value: stats.missing ?? 0, color: 'text-rose-700' },
    { label: 'Average Score', value: `${stats.averageScore ?? 0}%`, color: 'text-violet-700' }
  ];

  return (
    <main className="mx-auto max-w-7xl space-y-6 p-4 md:p-6">
      <header>
        <h1 className="text-2xl font-bold text-slate-900">Assignments</h1>
        <p className="mt-1 text-sm text-slate-600">View classwork, check due dates, and turn in your work.</p>
      </header>

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {cards.map(card => <div key={card.label} className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-xs font-medium text-slate-500">{card.label}</p><p className={`mt-2 text-2xl font-bold ${card.color}`}>{card.value}</p></div>)}
      </section>

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-slate-200 p-4 lg:flex-row lg:items-center">
          <label className="relative min-w-48 flex-1"><MagnifyingGlassIcon className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search assignments" className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-indigo-500 focus:outline-none" /></label>
          <label className="relative"><select value={classFilter} onChange={event => setClassFilter(event.target.value)} className="min-w-44 appearance-none rounded-lg border border-slate-300 bg-white px-3 py-2 pr-9 text-sm"><option value="all">All Classes</option>{classes.map(item => <option key={item._id} value={item._id}>{item.name}</option>)}</select><ChevronDownIcon className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /></label>
          <label className="relative"><select value={statusFilter} onChange={event => setStatusFilter(event.target.value)} className="min-w-40 appearance-none rounded-lg border border-slate-300 bg-white px-3 py-2 pr-9 text-sm">{STATUS_FILTERS.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}</select><ChevronDownIcon className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /></label>
        </div>

        {error ? <p className="p-8 text-center text-sm text-rose-700">{error}</p> : loading ? <p className="p-10 text-center text-sm text-slate-500">Loading assignments…</p> : filteredAssignments.length === 0 ? (
          <div className="p-12 text-center"><BookOpenIcon className="mx-auto h-10 w-10 text-slate-300" /><p className="mt-3 font-semibold text-slate-700">No assignments found</p><p className="mt-1 text-sm text-slate-500">Try another class or status filter.</p></div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredAssignments.map(assignment => {
              const status = assignment.studentStatus || 'pending';
              const points = assignment.totalPoints ?? assignment.totalMarks ?? 0;
              return (
                <article key={assignment._id} className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2"><h2 className="font-semibold text-slate-900">{assignment.title}</h2><span className="rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700">{classNameOf(assignment)}</span>{assignment.topic && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-600">{assignment.topic}</span>}<span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${statusClass[status] || statusClass.pending}`}>{status === 'submitted' ? 'Turned In' : status.charAt(0).toUpperCase() + status.slice(1)}</span></div>
                    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500"><span className="inline-flex items-center gap-1"><ClockIcon className="h-3.5 w-3.5" />Due {dueDateText(assignment.dueDate)}</span><span>{points} points</span>{assignment.studentSubmission?.status === 'graded' && <span className="font-semibold text-violet-700">Score {assignment.studentSubmission.score} / {points}</span>}</div>
                  </div>
                  <button onClick={() => navigate(`/assignment/${assignment._id}`)} className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"><DocumentTextIcon className="h-4 w-4" />View</button>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </main>
  );
};

export default Assignments;
