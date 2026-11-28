import React, { useState, useEffect } from 'react';
import { 
  Search, 
  Filter, 
  Download, 
  Calendar, 
  TrendingUp, 
  TrendingDown, 
  Minus,
  Mail,
  MessageSquare,
  FileText,
  Brain,
  AlertTriangle,
  CheckCircle,
  Clock,
  Target,
  Award,
  BookOpen,
  HelpCircle,
  Plus,
  Eye,
  Share2,
  X,
  Send,
  Loader,
  AlertCircle
} from 'lucide-react';
import apiService from '../services/api';

const ClassReports = ({ classId }) => {
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [students, setStudents] = useState([]);
  const [classData, setClassData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [actionNotice, setActionNotice] = useState('');
  const [showMessageModal, setShowMessageModal] = useState(false);
  const [showAddNoteModal, setShowAddNoteModal] = useState(false);
  const [messageText, setMessageText] = useState('');
  const [noteText, setNoteText] = useState('');
  const [noteType, setNoteType] = useState('positive');

  useEffect(() => {
    if (classId) {
      fetchData();
    }
  }, [classId]);

  const fetchData = async () => {
    try {
      setLoading(true);
      setError(null);
      
      const response = await apiService.getClassReports(classId);
      const reportData = response.data || {};
      const reportStudents = reportData.students || [];
      setClassData(reportData.class || null);
      setStudents(reportStudents);
      setSelectedStudent(current =>
        reportStudents.some(student => student._id === current)
          ? current
          : reportStudents[0]?._id || null
      );
    } catch (err) {
      console.error('Error fetching report data:', err);
      setError(err.message || 'Failed to load report data');
    } finally {
      setLoading(false);
    }
  };

  const calculateStudentMetrics = (studentId) => {
    return students.find(student => student._id === studentId)?.metrics || null;
  };

  const handleSendMessage = () => {
    if (messageText.trim()) {
      alert(`Message sent to ${selectedStudentData?.name}: "${messageText}"`);
      setMessageText('');
      setShowMessageModal(false);
    }
  };

  const handleAddNote = () => {
    if (noteText.trim() && selectedStudent) {
      // In a real app, this would save to backend
      alert(`Note added for ${selectedStudentData?.name}`);
      setNoteText('');
      setShowAddNoteModal(false);
    }
  };

  const handleDownloadReport = () => {
    if (!selectedStudentData || !studentMetrics) return;
    const report = {
      class: classData,
      student: {
        id: selectedStudentData._id,
        name: selectedStudentData.name,
        email: selectedStudentData.email
      },
      metrics: {
        averageScore: studentMetrics.avgScore,
        gradedItems: studentMetrics.gradedItems,
        doubtsAsked: studentMetrics.doubtsAsked,
        assignments: {
          completed: studentMetrics.completedAssignments,
          total: studentMetrics.totalAssignments
        },
        attendance: {
          percentage: studentMetrics.attendance,
          recordedSessions: studentMetrics.attendanceSessions
        },
        completedQuizzes: studentMetrics.completedQuizzes
      },
      generatedAt: new Date().toISOString()
    };
    const file = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    const safeName = (selectedStudentData.name || 'student').replace(/[^a-z0-9]+/gi, '-').toLowerCase();
    link.href = url;
    link.download = `${safeName}-class-report.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
    setActionNotice(`Report downloaded for ${selectedStudentData.name || 'student'}.`);
  };

  const handleShareWithParent = async () => {
    if (!selectedStudentData || !studentMetrics) return;
    const attendanceLabel = studentMetrics.attendance === null ? 'N/A' : `${studentMetrics.attendance}%`;
    const scoreLabel = studentMetrics.avgScore === null ? 'No graded work yet' : `${studentMetrics.avgScore}%`;
    const summary = [
      `Class report for ${selectedStudentData.name}`,
      `Class: ${classData?.name || 'Class'}`,
      `Average score: ${scoreLabel}`,
      `Assignments: ${studentMetrics.completedAssignments}/${studentMetrics.totalAssignments}`,
      `Doubts asked: ${studentMetrics.doubtsAsked}`,
      `Attendance: ${attendanceLabel}`
    ].join('\n');

    try {
      if (navigator.share) {
        await navigator.share({ title: `${selectedStudentData.name} — class report`, text: summary });
        setActionNotice('Report shared.');
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(summary);
        setActionNotice('Report summary copied. You can paste it into a message to the parent.');
      } else {
        setActionNotice('Sharing is unavailable in this browser. Download the report instead.');
      }
    } catch (shareError) {
      if (shareError.name !== 'AbortError') {
        console.error('Could not share class report:', shareError);
        setActionNotice('Could not share the report. Try downloading it instead.');
      }
    }
  };

  const filteredStudents = students.filter(student => 
    student.name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
    student.email?.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const selectedStudentData = students.find(s => s._id === selectedStudent);
  const studentMetrics = selectedStudentData ? calculateStudentMetrics(selectedStudentData._id) : null;

  const getTrendIcon = (trend, value) => {
    const baseClasses = "w-4 h-4";
    if (trend === 'up') return <TrendingUp className={`${baseClasses} text-green-600`} />;
    if (trend === 'down') return <TrendingDown className={`${baseClasses} text-red-600`} />;
    return <Minus className={`${baseClasses} text-gray-600`} />;
  };

  const getScoreColor = (score) => {
    if (score === null || score === undefined) return 'text-gray-600 bg-gray-100';
    if (score >= 90) return 'text-green-600 bg-green-50';
    if (score >= 80) return 'text-blue-600 bg-blue-50';
    if (score >= 70) return 'text-yellow-600 bg-yellow-50';
    return 'text-red-600 bg-red-50';
  };

  const getNoteTypeColor = (type) => {
    switch (type) {
      case 'positive':
        return 'bg-green-50 border-green-200 text-green-800';
      case 'improvement':
        return 'bg-blue-50 border-blue-200 text-blue-800';
      default:
        return 'bg-gray-50 border-gray-200 text-gray-800';
    }
  };

  const getInitials = (name) => {
    if (!name) return 'ST';
    return name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="text-center">
          <Loader className="w-12 h-12 text-indigo-600 animate-spin mx-auto mb-4" />
          <p className="text-gray-600">Loading report data...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="text-center bg-white rounded-2xl p-8 max-w-md shadow-xl">
          <AlertCircle className="w-16 h-16 text-red-500 mx-auto mb-4" />
          <h2 className="text-2xl font-bold text-gray-900 mb-2">Error Loading Report</h2>
          <p className="text-gray-600 mb-6">{error}</p>
          <button
            onClick={fetchData}
            className="bg-indigo-600 text-white px-6 py-3 rounded-xl font-semibold hover:bg-indigo-700 transition-all duration-200"
          >
            Try Again
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full space-x-6">
      {/* Left Panel - Student List */}
      <div className="w-1/3 bg-white rounded-2xl shadow-sm border border-gray-200 p-6">
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-xl font-bold text-gray-900">Students</h2>
          <div className="flex items-center space-x-2">
            <button
              type="button"
              disabled
              title="Search is available; no additional roster filters are configured."
              aria-label="Additional roster filters unavailable"
              className="p-2 text-gray-300 cursor-not-allowed"
            >
              <Filter className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleDownloadReport}
              disabled={!studentMetrics}
              title="Download the selected student's report"
              aria-label="Download selected student report"
              className="p-2 text-gray-400 hover:text-gray-600 disabled:cursor-not-allowed disabled:opacity-40 transition-colors"
            >
              <Download className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Search */}
        <div className="relative mb-6">
          <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-4 h-4" />
          <input
            type="text"
            placeholder="Search students..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-10 pr-4 py-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all duration-200"
          />
        </div>

        {/* Student List */}
        <div className="space-y-3 max-h-[600px] overflow-y-auto">
          {filteredStudents.length === 0 ? (
            <div className="text-center py-8 text-gray-500">
              <BookOpen className="w-12 h-12 mx-auto mb-2 opacity-50" />
              <p className="text-sm">No students found</p>
            </div>
          ) : (
            filteredStudents.map((student) => {
              const metrics = calculateStudentMetrics(student._id);
              return (
                <div
                  key={student._id}
                  onClick={() => setSelectedStudent(student._id)}
                  className={`p-4 rounded-xl cursor-pointer transition-all duration-200 hover:shadow-md ${
                    selectedStudent === student._id
                      ? 'bg-blue-50 border-2 border-blue-200 shadow-md'
                      : 'bg-gray-50 border border-gray-200 hover:bg-gray-100'
                  }`}
                >
                  <div className="flex items-center space-x-3">
                    <div className="w-10 h-10 bg-gradient-to-r from-blue-500 to-purple-600 rounded-full flex items-center justify-center">
                      <span className="text-sm font-bold text-white">{getInitials(student.name)}</span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between">
                        <h3 className="font-semibold text-gray-900 truncate">{student.name || 'Student'}</h3>
                        <div className="flex items-center space-x-1">
                          {getTrendIcon(metrics.trend, metrics.trendValue)}
                          <span className={`text-xs font-medium px-2 py-1 rounded-full ${getScoreColor(metrics.avgScore)}`}>
                            {metrics.avgScore === null ? 'N/A' : `${metrics.avgScore}%`}
                          </span>
                        </div>
                      </div>
                      <p className="text-sm text-gray-600 truncate">{student.email || ''}</p>
                      <div className="flex items-center justify-between mt-2">
                        <span className="text-xs text-gray-500">
                          {metrics.completedAssignments}/{metrics.totalAssignments} assignments
                        </span>
                        <span className="text-xs text-gray-500">
                          {metrics.attendance === null ? 'N/A attendance' : `${metrics.attendance}% attendance`}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Right Panel - Student Details */}
      <div className="flex-1 space-y-6">
        {selectedStudentData && studentMetrics ? (
          <>
            {/* Student Header */}
            <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-6">
              <div className="flex items-center justify-between">
                <div className="flex items-center space-x-4">
                  <div className="w-16 h-16 bg-gradient-to-r from-blue-500 to-purple-600 rounded-full flex items-center justify-center">
                    <span className="text-xl font-bold text-white">{getInitials(selectedStudentData.name)}</span>
                  </div>
                  <div>
                    <h1 className="text-2xl font-bold text-gray-900">{selectedStudentData.name || 'Student'}</h1>
                    <p className="text-gray-600">{selectedStudentData.email || ''}</p>
                  </div>
                </div>
                <div className="flex items-center space-x-3">
                  <button 
                    onClick={() => setShowMessageModal(true)}
                    className="flex items-center space-x-2 px-4 py-2 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors"
                  >
                    <Mail className="w-4 h-4" />
                    <span>Message</span>
                  </button>
                  <button 
                    onClick={handleDownloadReport}
                    className="flex items-center space-x-2 px-4 py-2 border border-gray-300 rounded-xl hover:bg-gray-50 transition-colors"
                  >
                    <FileText className="w-4 h-4" />
                    <span>Full Report</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Performance Snapshot */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
              <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-6">
                <div className="flex items-center justify-between mb-2">
                  <Award className="w-8 h-8 text-blue-600" />
                  <div className="flex items-center space-x-1">
                    {getTrendIcon(studentMetrics.trend, studentMetrics.trendValue)}
                    <span className={`text-xs font-medium ${
                      studentMetrics.trend === 'up' ? 'text-green-600' :
                      studentMetrics.trend === 'down' ? 'text-red-600' : 'text-gray-600'
                    }`}>
                      {studentMetrics.trendValue === null
                        ? 'Insufficient data'
                        : `${studentMetrics.trendValue > 0 ? '+' : ''}${studentMetrics.trendValue}%`}
                    </span>
                  </div>
                </div>
                <p className="text-3xl font-bold text-gray-900">
                  {studentMetrics.avgScore === null ? 'N/A' : `${studentMetrics.avgScore}%`}
                </p>
                <p className="text-sm text-gray-600">Average Score</p>
              </div>

              <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-6">
                <div className="flex items-center justify-between mb-2">
                  <HelpCircle className="w-8 h-8 text-purple-600" />
                </div>
                <p className="text-3xl font-bold text-gray-900">{studentMetrics.doubtsAsked}</p>
                <p className="text-sm text-gray-600">Doubts Asked</p>
              </div>

              <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-6">
                <div className="flex items-center justify-between mb-2">
                  <BookOpen className="w-8 h-8 text-emerald-600" />
                  <div className="text-right">
                    <div className="w-full bg-gray-200 rounded-full h-2">
                      <div 
                        className="bg-emerald-600 h-2 rounded-full"
                        style={{ width: `${studentMetrics.totalAssignments ? ((studentMetrics.completedAssignments / studentMetrics.totalAssignments) * 100) : 0}%` }}
                      ></div>
                    </div>
                  </div>
                </div>
                <p className="text-3xl font-bold text-gray-900">
                  {studentMetrics.completedAssignments}/{studentMetrics.totalAssignments}
                </p>
                <p className="text-sm text-gray-600">Assignments</p>
              </div>

              <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-6">
                <div className="flex items-center justify-between mb-2">
                  <Calendar className="w-8 h-8 text-amber-600" />
                  <span className={`px-2 py-1 rounded-full text-xs font-medium ${
                    studentMetrics.attendance === null ? 'bg-gray-100 text-gray-600' :
                    studentMetrics.attendance >= 95 ? 'bg-green-100 text-green-800' :
                    studentMetrics.attendance >= 85 ? 'bg-yellow-100 text-yellow-800' : 'bg-red-100 text-red-800'
                  }`}>
                    {studentMetrics.attendance === null ? 'Not recorded' :
                     studentMetrics.attendance >= 95 ? 'Excellent' :
                     studentMetrics.attendance >= 85 ? 'Good' : 'Needs Attention'}
                  </span>
                </div>
                <p className="text-3xl font-bold text-gray-900">
                  {studentMetrics.attendance === null ? 'N/A' : `${studentMetrics.attendance}%`}
                </p>
                <p className="text-sm text-gray-600">Attendance</p>
              </div>
            </div>

            {/* AI Insights */}
            <div className="bg-gradient-to-r from-violet-50 to-purple-50 rounded-2xl p-6 border border-violet-200">
              <div className="flex items-center space-x-3 mb-4">
                <Brain className="w-6 h-6 text-violet-600" />
                <h3 className="text-lg font-semibold text-gray-900">AI Insights</h3>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="bg-white rounded-xl p-4 border border-violet-200">
                  <div className="flex items-center space-x-2 mb-2">
                    <TrendingUp className="w-4 h-4 text-green-600" />
                    <span className="font-medium text-gray-900">Performance Trend</span>
                  </div>
                  <p className="text-sm text-gray-600">
                    {studentMetrics.trend === null
                      ? 'Not enough graded work to calculate a trend'
                      : `Score trend: ${studentMetrics.trend === 'up' ? 'Improving' : studentMetrics.trend === 'down' ? 'Declining' : 'Stable'} (${studentMetrics.trendValue > 0 ? '+' : ''}${studentMetrics.trendValue}%)`}
                  </p>
                </div>
                <div className="bg-white rounded-xl p-4 border border-violet-200">
                  <div className="flex items-center space-x-2 mb-2">
                    <Target className="w-4 h-4 text-amber-600" />
                    <span className="font-medium text-gray-900">Engagement</span>
                  </div>
                  <p className="text-sm text-gray-600">
                    {studentMetrics.doubtsAsked === 0
                      ? 'No doubts asked yet'
                      : `Asked ${studentMetrics.doubtsAsked} question${studentMetrics.doubtsAsked === 1 ? '' : 's'} in the doubt forum`}
                  </p>
                </div>
                <div className="bg-white rounded-xl p-4 border border-violet-200">
                  <div className="flex items-center space-x-2 mb-2">
                    <MessageSquare className="w-4 h-4 text-blue-600" />
                    <span className="font-medium text-gray-900">Completion Rate</span>
                  </div>
                  <p className="text-sm text-gray-600">
                    {studentMetrics.totalAssignments > 0 
                      ? Math.round((studentMetrics.completedAssignments / studentMetrics.totalAssignments) * 100)
                      : 'N/A'}{studentMetrics.totalAssignments > 0 ? '% of assignments completed' : ' - no assignments assigned'}
                  </p>
                </div>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-6">
              <h3 className="text-lg font-semibold text-gray-900 mb-4">Quick Actions</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <button 
                  onClick={handleDownloadReport}
                  className="flex items-center space-x-2 p-3 bg-emerald-50 text-emerald-700 rounded-xl hover:bg-emerald-100 transition-colors"
                >
                  <FileText className="w-4 h-4" />
                  <span>Download Report</span>
                </button>
                <button 
                  onClick={handleShareWithParent}
                  className="flex items-center space-x-2 p-3 bg-purple-50 text-purple-700 rounded-xl hover:bg-purple-100 transition-colors"
                >
                  <Share2 className="w-4 h-4" />
                  <span>Share with Parent</span>
                </button>
                <button 
                  type="button"
                  disabled
                  title="AI learning plans will be connected in a later step."
                  className="flex cursor-not-allowed items-center space-x-2 p-3 bg-violet-50 text-violet-500 rounded-xl opacity-60"
                >
                  <Brain className="w-4 h-4" />
                  <span>Generate Plan</span>
                </button>
              </div>
              {actionNotice && <p role="status" className="mt-4 text-sm text-gray-600">{actionNotice}</p>}
            </div>
          </>
        ) : (
          <div className="bg-white rounded-2xl shadow-sm border border-gray-200 p-12 text-center">
            <div className="w-16 h-16 bg-gray-100 rounded-full flex items-center justify-center mx-auto mb-4">
              <BookOpen className="w-8 h-8 text-gray-400" />
            </div>
            <h3 className="text-lg font-medium text-gray-900 mb-2">Select a Student</h3>
            <p className="text-gray-600">Choose a student from the list to view their detailed performance report</p>
          </div>
        )}
      </div>

      {/* Message Student Modal */}
      {showMessageModal && selectedStudentData && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-3xl p-8 w-full max-w-md mx-4">
            <div className="flex items-center justify-between mb-6">
              <h3 className="text-2xl font-bold text-gray-900">Message Student</h3>
              <button 
                onClick={() => setShowMessageModal(false)}
                className="text-gray-400 hover:text-gray-600 p-2 hover:bg-gray-100 rounded-xl transition-all duration-200"
              >
                <X className="w-6 h-6" />
              </button>
            </div>
            
            <div className="space-y-4">
              <div className="bg-gray-50 rounded-xl p-4">
                <div className="flex items-center space-x-3">
                  <div className="w-10 h-10 bg-gradient-to-r from-blue-500 to-purple-600 rounded-full flex items-center justify-center">
                    <span className="text-sm font-bold text-white">{getInitials(selectedStudentData.name)}</span>
                  </div>
                  <div>
                    <p className="font-semibold text-gray-900">{selectedStudentData.name}</p>
                    <p className="text-sm text-gray-600">{selectedStudentData.email}</p>
                  </div>
                </div>
              </div>
              
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Message</label>
                <textarea
                  value={messageText}
                  onChange={(e) => setMessageText(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  rows={4}
                  placeholder="Type your message..."
                />
              </div>
              
              <div className="flex space-x-3 mt-6">
                <button
                  onClick={() => setShowMessageModal(false)}
                  className="flex-1 px-4 py-2 text-gray-600 hover:text-gray-800 transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={handleSendMessage}
                  className="flex-1 bg-blue-600 text-white px-4 py-2 rounded-xl font-medium hover:bg-blue-700 transition-colors flex items-center justify-center space-x-2"
                >
                  <Send className="w-4 h-4" />
                  <span>Send</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Add Note Modal */}
      {showAddNoteModal && selectedStudentData && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-3xl p-8 w-full max-w-md mx-4">
            <div className="flex items-center justify-between mb-6">
              <h3 className="text-2xl font-bold text-gray-900">Add Teacher Note</h3>
              <button 
                onClick={() => setShowAddNoteModal(false)}
                className="text-gray-400 hover:text-gray-600 p-2 hover:bg-gray-100 rounded-xl transition-all duration-200"
              >
                <X className="w-6 h-6" />
              </button>
            </div>
            
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Note Type</label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setNoteType('positive')}
                    className={`p-3 rounded-xl border-2 transition-all duration-200 ${
                      noteType === 'positive' 
                        ? 'border-green-500 bg-green-50 text-green-700' 
                        : 'border-gray-200 hover:border-gray-300'
                    }`}
                  >
                    <CheckCircle className="w-5 h-5 mx-auto mb-1" />
                    <div className="text-sm font-medium">Positive</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setNoteType('improvement')}
                    className={`p-3 rounded-xl border-2 transition-all duration-200 ${
                      noteType === 'improvement' 
                        ? 'border-blue-500 bg-blue-50 text-blue-700' 
                        : 'border-gray-200 hover:border-gray-300'
                    }`}
                  >
                    <Target className="w-5 h-5 mx-auto mb-1" />
                    <div className="text-sm font-medium">Improvement</div>
                  </button>
                </div>
              </div>
              
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Note</label>
                <textarea
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  rows={4}
                  placeholder="Add your note about the student..."
                />
              </div>
              
              <div className="flex space-x-3 mt-6">
                <button
                  onClick={() => setShowAddNoteModal(false)}
                  className="flex-1 px-4 py-2 text-gray-600 hover:text-gray-800 transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={handleAddNote}
                  className="flex-1 bg-blue-600 text-white px-4 py-2 rounded-xl font-medium hover:bg-blue-700 transition-colors"
                >
                  Add Note
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ClassReports;
