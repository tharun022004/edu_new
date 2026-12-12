# EduPlatform: Full Project and Connectivity Report

**Reviewed:** 2026-11-30
**Purpose:** Explain what is in the repository, how its applications and data connect, and where future changes are most likely to belong.

> This is the architecture and code review. The services were subsequently started and smoke-tested; exact runtime checks and their limits are recorded separately in [PROJECT_LIVE_END_TO_END_VERIFICATION.md](./PROJECT_LIVE_END_TO_END_VERIFICATION.md). Local `.env` files were checked without reproducing secrets.

## 1. Executive summary

EduPlatform is a learning platform made of three independently started applications:

1. A **student React application** and its **Express/Mongoose API**.
2. A **teacher React application** and its **Express/Mongoose API**.
3. A **FastAPI AI service** used for AI chat, course-content search, doubt answering, and quiz generation.

The two Node APIs are configured locally to connect to the same MongoDB database, `education_portal`. That is a shared database server/database name, but it does **not** make the applications one backend: each has its own process, routes, controllers, model files, auth middleware, and API contract. In addition, the teacher backend still has a separate `Student` collection/model; student login identities are stored in the `User` collection on the student side. The two sides commonly associate a student to a teacher class using the student's **email**, not a shared MongoDB user ID.

The student UI primarily calls its own API on port `5000`; its API proxies or requests data from the teacher API on port `5001` for classes, class content, assignments, schedules, and attendance. Assignment list/detail/submission/file operations now go through the authenticated student `/api/assessments` proxy; some non-assignment student screens still call the teacher API directly. Both UIs and the teacher API also call the AI API on port `8000` directly or through teacher API content-sync methods. The Teacher Class Reports tab is an exception: its metrics use the teacher reports API, and its AI plan action is disabled without calling port `8000`.

The repository contains useful implementation material, but multiple setup and architecture documents refer to old, non-existent `project` subfolders or to the earlier two-database design. The code and the current local configuration should be treated as the source of truth.

## 2. System map

```text
Student browser (Vite; default port 5173)
  ├─ Student UI ───────────────> Student Express API (default port 5000)
  │                                ├─ MongoDB: education_portal
  │                                ├─ HTTP requests ──> Teacher Express API (default port 5001)
  │                                └─ proxies student activity / course data
  ├─ some screens ─────────────> Teacher Express API (port 5001)
  └─ AI chat / AI doubt / quiz > FastAPI AI service (default port 8000)
                                   ├─ MongoDB: education_portal.ai_chat_history
                                   ├─ local FAISS index: ai_service/data/faiss_index
                                   └─ Groq-hosted language model (GROQ_API_KEY)

Teacher browser (Vite; currently no explicit port configured)
  ├─ Teacher UI ───────────────> Teacher Express API (default port 5001)
  └─ AI knowledge features ───> FastAPI AI service (port 8000)

Teacher Express API
  ├─ MongoDB: education_portal
  ├─ local uploads directory for uploaded files/submissions
  ├─ HTTP ────────────────────> AI service for content indexing/removal
  └─ Socket.IO server for real-time events
```

### Default endpoints and ports

| Component | Entry point | Default address | Main purpose |
|---|---|---:|---|
| Student frontend | `student_dash_ba/frontend` | `http://localhost:5173` | Student learning UI |
| Student backend | `student_dash_ba/backend/server.js` | `http://localhost:5000` | Student auth, learning, and proxy API |
| Teacher frontend | `teacher_dash_ba/frontend` | `http://localhost:5174` in the verified local run; Vite default is `5173` unless overridden | Teacher class and teaching UI |
| Teacher backend | `teacher_dash_ba/backend/server.js` | `http://localhost:5001` | Teacher API, student-facing adapters, Socket.IO |
| AI service | `ai_service/main.py` | `http://localhost:8000` | AI chat, retrieval, and generated quiz |
| MongoDB | configured by each Node `.env` | usually local MongoDB `27017` | Shared application persistence |

Both frontends use Vite. The teacher Vite config does not set a port, and Vite's normal default is also `5173`; the setup docs' statement that the teacher UI runs on `3000` is therefore not guaranteed by the current code. When both dev servers start, one may select another port automatically. Set explicit, distinct frontend ports and keep backend CORS origins aligned before relying on the documented URLs.

## 3. Repository layout

### `student_dash_ba/`

- `frontend/`: React/Vite student SPA. Main app and pages are in `src/`; API access is centralized mostly in `src/services/api.js`.
- `backend/`: Express API organized into `controllers/`, `models/`, `routes/`, `middleware/`, and `utils/`.
- Student features include login/profile, dashboard/activity, courses and progress, assessments and quizzes, doubts, notes/video notes, collections, goals, schedule, attendance, class enrollment, and teacher-provided materials/assignments.
- There are extra root-level frontend starter files such as `main.js`, `counter.js`, and `style.css` beside the actual `src/` application; check whether they are still needed before treating them as live entry points.

### `teacher_dash_ba/`

- `frontend/`: React/Vite teacher SPA, with pages and class-specific components under `src/`.
- `backend/`: Express API, Mongoose models, controllers, routes, utilities, static upload serving, and Socket.IO.
- Teacher features include dashboard/task management, classes and class codes, student rosters, assignments and grading, class content, doubts, attendance, schedules, teacher notes, and quiz/AI tools.
- `README_COMPLETE.md` and `CLASSES_AND_STUDENTS_INTEGRATION.md` describe the teacher side, but portions of the README do not match the current route registration and should not be used as the sole API reference.

### `ai_service/`

- `main.py`: FastAPI application and router registration.
- `routes/`: `chat`, `content`, `doubt`, and `quiz` HTTP endpoints.
- `services/`: Groq LLM prompts plus local FAISS embedding/index operations.
- `db/student_db.py`: MongoDB chat-history storage in the shared `education_portal` database.
- `data/`: local FAISS runtime storage.

### `project_setup/`

Contains onboarding/setup scripts, database helpers, API tests, and multiple evolving design/fix documents. Some are useful historical context, but their paths and architecture descriptions are inconsistent with the present layout and server code.

## 4. How the main components connect

### 4.1 Student sign-in and identity

1. The student logs in through the student UI.
2. The UI calls `POST /api/auth/login` on the student backend.
3. The student backend loads the student `User` record from MongoDB, verifies its password, and issues a JWT.
4. The frontend stores the token/user data in browser `localStorage`; its API helper adds `Authorization: Bearer ...` for student API calls.
5. Student backend protected routes use the JWT middleware and role checks.

The teacher backend also has a `User` model with the same unified-looking schema, and teacher login uses the teacher API. The model file is duplicated rather than imported from a shared package. Both local `.env` files currently name the same MongoDB database, so the `users` collection is in a shared database; the APIs still have separate authentication entry points and middleware. Verify the intended account/role policies before adding cross-role features.

### 4.2 Class creation and student joining

```text
Teacher UI
  -> Teacher API: create class
  -> Teacher API: generate class code
  -> Teacher MongoDB models: Class + Student

Student UI
  -> Student API: POST /api/classes/join (JWT required)
  -> Student API forwards classCode + signed-in student's email/name
  -> Teacher API: POST /api/classes/join
  -> Teacher backend validates code, creates/updates Student record,
     stores enrollment in Student.classes and Class.students
  -> Student UI later requests GET /api/classes
  -> Student API asks Teacher API for enrollment by email (then ID fallback)
```

The teacher-side `Class.students` array references the teacher-side `Student` model, not the student portal's `User` object. `Student.classes` stores class references as the inverse enrollment record. Utilities attempt to reconcile these two teacher-side enrollment representations. Email, normalized to lowercase, is the practical bridge between the student's portal login and the teacher's student roster.

The class code is six alphanumeric characters and is assigned a 30-day expiry by the `Class` model. Teacher routes include class CRUD, student list/add/remove, code generation/retrieval, stats, and a student-enrollment lookup endpoint.

### 4.3 Teacher content to student learning materials

```text
Teacher UI
  -> Teacher API: create/update/publish class content
  -> Teacher MongoDB: Content documents scoped to Class

Student UI
  -> Student API: GET /api/content (JWT required)
  -> Student API asks Teacher API for the student's enrolled classes
  -> Student API requests published teacher content and filters by class
  -> Student UI renders chapters/subtopics/materials
```

The student backend also has a local `Course` model and endpoints. These are a separate learning-course representation from teacher `Content`; the student-facing content proxy is what connects teacher-authored class content to the student UI. The repository has historical course/content synchronization docs, but there is no one shared model package that guarantees the two schemas stay aligned.

The teacher backend can also send selected uploaded/extracted content to the AI service using its existing shared MongoDB connection. AI indexing records scope, subject/class/teacher IDs, chapter, topic, verification status, source type, text hash, and chunk metadata in a local FAISS index. Teacher and subject uploads default to pending; an approved chapter is persisted to the FAISS index before students can retrieve it.

### 4.4 Assignments and student submissions

**Canonical source of truth:** teacher-side `Assignment` documents, each linked to a teacher-owned class by `classId` and to its teacher by `teacherId`. Canonical fields include `title`, `description`, optional `topic`, ISO/UTC `dueDate`, `totalPoints`, teacher attachments, and status `draft`, `published`, or `closed`. The model still reads/writes legacy `class` and `totalMarks` fields for existing records and clients during transition. The student-side `Assessment` model remains in the repository, but the student `/api/assessments` controller now proxies the canonical teacher assignments instead of merging those local records into the assignment list.

**Submission lifecycle:** no record means `not_submitted`; student work can be `draft`, `submitted`, or `graded`. Draft content is excluded from teacher work lists and grading data. Teacher roster rows without final work are derived as `assigned` before the due date and `missing` after it. Student assignment status and list statistics are derived using server time; student statistics include total assigned, pending, turned in, missing, and average graded percentage.

**Deadline enforcement:** the teacher backend rejects submit, draft/unsubmit, upload, and file-removal changes after `now > dueDate` with HTTP 403 and the exact message `Deadline has passed. Submissions and changes are locked.` Graded work is locked. Assignment reads are limited to published assignments in the authenticated student's enrolled, active classes. Teacher work rows include roster placeholders, but only `submitted` and `graded` records include student content.

**API flow:**

```text
Teacher UI -> Teacher API /api/assignments (teacher JWT)
Student UI -> Student API /api/assessments (student JWT)
Student API -> Teacher API /api/assignments/student/... (forwarded student JWT)
```

- Teacher routes: `GET /api/assignments?classId=&status=`, `POST /api/assignments`, `GET|PUT|DELETE /api/assignments/:id`, `PUT /api/assignments/:id/publish`, `GET /api/assignments/:id/submissions`, `GET /api/assignments/:id/stats`, and `PUT /api/assignments/:id/submissions/:submissionId/grade`. The list returns `data` as an array; each assignment includes `rosterStats`.
- Student proxy routes: `GET /api/assessments` returns `data.assignments` plus `data.stats`; `GET /api/assessments/:id` returns detail; `POST /api/assessments/:id/submit` saves a draft or turns in work; multipart `POST /api/assessments/:id/upload` uploads a file; and `DELETE /api/assessments/:id/files/:fileId` removes a file before the deadline.
- The teacher's student adapter routes verify a student bearer JWT and enrollment. Configure teacher-backend `STUDENT_JWT_SECRET` to the student backend's `JWT_SECRET` if they differ; otherwise the teacher backend falls back to its own `JWT_SECRET`.

**Implementation status:** the canonical backend model, routes, deadline/state rules, authenticated student proxy, teacher final-work filtering, roster statistics, and focused Jest tests are implemented. The teacher main Assignments page and class-detail Assignments tab share `AssignmentWorkspace`; the main view supports class/status filters, while the class view is fixed to its `classId`. The student assignment list and detail pages use the student `/api/assessments` proxy for list, stats, detail, upload, file removal, turn-in, and unsubmit (`POST /:id/submit` with `status: "draft"`). Assignment attachments resolve against the teacher API origin and bypass optional AI indexing. The assignment workflow was also exercised against the local MongoDB during later live testing, with temporary test records cleaned up. The earlier smoke report at [PROJECT_LIVE_END_TO_END_VERIFICATION.md](./PROJECT_LIVE_END_TO_END_VERIFICATION.md) predates that workflow test and documents read-path checks only; repeatable write-path integration coverage remains a useful follow-up.

### 4.5 Doubt/question flows

There are two different implementations:

- The **student backend doubt system** stores student-platform doubts and answers in its own `Doubt` model/collection and exposes the student-protected `/api/doubts` routes.
- The **teacher class doubt system** stores doubts in the teacher backend, linked to a teacher `Class`, teacher and a student email/name snapshot. The student UI's doubt page currently calls teacher backend `/api/student-doubts` endpoints directly for listing, creating, replying, resolving, and deleting.
- The teacher UI uses teacher-protected doubt routes to view/answer/resolve doubts and can request an AI suggestion.
- The AI doubt button calls the AI service's `/ask-doubt` endpoint directly. It supplies subject/chapter/topic and class ID; the service searches the FAISS index and prompts the LLM using retrieved content.

These are not yet one unified doubt record or one unified authentication path. When changing doubt functionality, first decide whether the intended source of truth is the student backend doubt model or the teacher class doubt model.

**Current UI implementation:** the student Doubt Resolution page uses a split-pane chat workspace and compact ask modal while retaining its existing API integrations. Student AI handoff can escalate a doubt to the teacher inbox. The teacher uses a shared `TeacherDoubtWorkspace` in both the all-classes Doubt Resolution page and the class-scoped Doubts tab, with `escalated` status support and no duplicate class-tab polling. The teacher AI suggestion endpoint remains a mock; do not treat it as a connected AI-service integration.

### 4.6 Schedules, attendance, teacher notes

- Teacher routes manage class schedules and attendance.
- Teacher backend has student-facing schedule and attendance lookup endpoints.
- Student backend has schedule and attendance routes/controllers that call the teacher backend using the student email/class enrollment.
- Teacher notes can be associated with linked classes; the student UI fetches published notes by class ID from the teacher API.

These features similarly bridge systems through HTTP and class/student identity fields rather than a shared controller/service.

### 4.7 AI service flows

| Feature | Request path | What the AI service does |
|---|---|---|
| Chat companion | Student UI `POST /chat` | Requires the logged-in student's ID; stores messages in MongoDB `education_portal.ai_chat_history`, loads recent history, calls Groq, and saves the reply |
| AI doubt answer | Student UI `POST /ask-doubt` | Searches all FAISS vectors, then keeps only verified chunks in the requested subject/class scope and optional chapter; returns `found: false` without calling Groq when none qualify |
| AI quiz generation | Student UI `POST /generate-quiz` | Uses the same verified scope/chapter/distance gate; returns `found: false` without generating a quiz when no chunks qualify |
| Teacher knowledge upload | Teacher UI or teacher API `POST /upload-content` | Cleans page-number/repeated-header noise, token-splits overlapping chunks, embeds them, and stores pending metadata in FAISS by default |
| Teacher knowledge listing | Teacher UI `GET /knowledge` | Groups FAISS metadata by scope, subject/class, chapter/topic, and verification state |
| Teacher chapter approval | Teacher UI `POST /verify-content` | Updates matching chapter metadata and immediately saves the FAISS index |
| Remove indexed knowledge | Teacher UI/API `POST /remove-content` | Rebuilds the FAISS index excluding matched metadata |

The browser and FastAPI service communicate directly for chat/doubt/quiz and teacher knowledge tools; those calls do not automatically pass through Express authentication. The student chat sends the logged-in user's ID, but the AI service does not independently validate a JWT. The teacher API also calls the AI API for content sync. The AI service uses `GROQ_API_KEY` from its local `.env`; the actual key is not included in this report.

The MongoDB chat helper stores `{ studentId, role, content, mode, timestamp }` documents in `education_portal.ai_chat_history`, with a compound `studentId`/`timestamp` index. The React chat reads the logged-in user's `_id`, `userId`, or `id` and refuses to send the request when no identity is available; there is no shared placeholder ID. Chat history is still separate from the MongoDB user document.

### 4.8 Learning progress analytics and class reports

The Student Learning Progress page now reads its dashboard from the protected student backend `GET /api/progress?classId=all|<id>&timeframe=7d|30d|all` endpoint. The endpoint aggregates shared MongoDB class enrollments, published/closed class assignments and submissions, student quiz attempts, teacher standalone-quiz submissions, and class doubts. It returns real score KPIs and trends, assignment completion/missing counts, quiz and resolved-doubt counts, activity/streak data, weak topics, per-class mastery, and milestone progress. It returns `null` for an unavailable average score rather than a fabricated percentage, and the no-activity insight is a neutral prompt. The page supports class/timeframe filters, topic actions that prefill the Quiz and Doubt pages, and the Quiz page persists completed backend quiz attempts.

The Teacher Class Reports tab now calls the teacher-protected `GET /api/classes/:id/reports` endpoint. The endpoint verifies that the class belongs to the requesting teacher and calculates per-roster-student metrics from class assignments, graded assignment submissions, completed teacher standalone quizzes, teacher-side class doubts, and attendance records. Assignment completion counts include submitted/graded work against non-draft class assignments; averages use graded assignment percentages plus completed quiz percentages. Attendance counts `present` and `late` records and returns `null` when no record exists. The response is marked `Cache-Control: no-store` so stale report shapes are not reused.

The existing Class Reports split-pane layout is retained. The roster uses the endpoint's real metrics and supports name/email search; the four KPI cards display average score, doubts, assignments, and attendance (`N/A` when unrecorded). The Full Report/Download Report actions export a JSON summary, Share with Parent uses the browser share sheet or copies a summary, duplicate Message actions were removed, and Generate Plan remains visible but disabled. This view makes no request to the AI service.

**Verification recorded on 2026-11-28:** teacher backend Jest passed (7 suites, 24 tests), student progress backend Jest passed (4 tests), and both frontend production builds passed. With the local teacher API on port `5001`, health returned HTTP 200 and an authenticated class reports request returned HTTP 200 with a live roster and all expected metric fields. The teacher API was connected to MongoDB `education_portal`. The reports browser page itself was not automated in that run because the browser CDP connection timed out; its production build passed.

## 5. Backend and frontend feature inventory

### Student frontend pages/components

- Login and authenticated application shell/navigation.
- Dashboard, profile, courses, course video/document views.
- Assignments and assignment detail, backed by the authenticated student `/api/assessments` proxy.
- Progress, doubts, notes, quiz, AI chat.
- API wrapper also supports student classes/joining, teachers, content, assessments/file operations, goals, schedule, attendance, collections, video notes, and teacher-hosted notes. Assignment list/detail/submission/file operations use the protected student backend proxy; teacher-hosted notes remain a separate legacy cross-service endpoint.

Main entry points: [student App](./student_dash_ba/frontend/src/App.jsx), [student API service](./student_dash_ba/frontend/src/services/api.js).

### Student backend route groups

The server mounts routes for:

- `auth`: register, login, refresh, logout, current user, password, verify.
- `users`: profile, teacher lookup, leaderboard/achievements and admin user management.
- `dashboard`: dashboard and recent activity.
- `courses`: browse, subject list, course detail, enroll, course progress.
- `quizzes`: list/detail, attempts and results.
- `assessments`: authenticated list/detail, submission, file upload/delete. These endpoints proxy the canonical class-level teacher assignments; the legacy student `Assessment` schema remains but is not merged into this assignment API.
- `doubts`, `notes`, `videos`, `collections`, `progress`, `goals`.
- `classes`: class join and enrolled class lookup.
- `content`: student class-content proxy.
- `schedule`, `attendance`.

The server applies student role protection to most student routes. Assessments and class routes apply their own middleware in route code or route handlers, so inspect their route-level middleware when adding a new endpoint.

### Teacher frontend pages/components

- Dashboard and tasks, classes/class detail, assignments, content, class AI tools, doubts, attendance, quiz, notes, settings. The main Assignments page and class-detail Assignments tab share `AssignmentWorkspace`; the class tab supplies a fixed `classId` and does not poll independently.
- Class detail supports sections for overview, assignments, content, doubts, reports, and AI tools. The Reports tab uses the class reports API described in section 4.8; the main and class Doubt pages share `TeacherDoubtWorkspace`.

Main entry points: [teacher App](./teacher_dash_ba/frontend/src/App.jsx), [teacher API service](./teacher_dash_ba/frontend/src/services/api.js).

### Teacher backend route groups

- `auth`, `users`, `dashboard`, `classes` (including per-class reports), `assignments`, `doubts`, `content`, `schedule`, `attendance`.
- Student-facing/adaptor routes: student class join/enrollment lookup, student assignments/submissions (student JWT verification and enrollment checks), student doubts, student content, student schedule, student attendance, student notes, student quizzes.
- Other teacher features: teacher notes, standalone quizzes, student assignment and quiz endpoints.
- Teacher server adds Socket.IO and exposes `/uploads` as static files.

Main entry point: [teacher backend server](./teacher_dash_ba/backend/server.js).

### AI API routes

- `GET /`: health/status.
- `GET /knowledge`, `GET /knowledge/debug`, `GET /knowledge/debug-samples`.
- `POST /upload-content`, `POST /remove-content`.
- `POST /ask-doubt`, `POST /generate-quiz`, `POST /chat`.

Main entry point: [AI FastAPI server](./ai_service/main.py).

## 6. Persistence and data relationships

### MongoDB

Both Node backend `.env` files currently select the database name `education_portal`. Each service connects separately with Mongoose. Model files live in each backend, not in a common library. Among the main model families:

- **Student backend:** User, Course, Quiz, Assessment, Attendance, Doubt, Note, Progress, Schedule, StudentGoal, Collection, VideoNote, and related assessment/quiz records.
- **Teacher backend:** User, Student, Class, Assignment, Attendance, Content, Doubt, Schedule, StandaloneQuiz/submission, Task, and TeacherNote.

The actual relationship model is mixed:

- Teacher `Class.teacher` refers to `User`.
- Teacher `Class.students` and `Student.classes` refer to teacher-side `Student`.
- Canonical teacher assignments require `classId` and `teacherId`; they also store due date, total points, lifecycle status, teacher attachments, and per-student submissions. Legacy `class` and `totalMarks` fields remain synchronized for existing assignment documents during transition.
- Assignment submissions are stored with the teacher assignment and reference the teacher-side `Student` roster record. Submission status is `draft`, `submitted`, or `graded`; missing/not-submitted is derived rather than stored as a submission record.
- Teacher Class Reports calculates metrics from `Assignment.submissions`, `StandaloneQuizSubmission`, teacher `Doubt`, and `Attendance.records`; it does not read the legacy `Student.performance` placeholders.
- Student progress analytics reads the shared collections without importing the teacher Doubt model into the student backend, avoiding its conflicting student-side Mongoose `Doubt` model name.
- Teacher content/doubts/attendance/schedule refer to class/student/teacher records.
- Student course progress and learning records refer to student-side `User` and student-side models.
- Student and teacher identities are linked for class participation mainly through email normalization.
- `Course.classId` is a string link for possible teacher class/content synchronization, not a MongoDB object-reference enforced across both applications.

The `users` collection can be shared because the database name is shared, but there are no shared source files or cross-service model contract tests to prevent schema drift.

### Other storage

- **FAISS:** local vector index beneath `ai_service/data/faiss_index`; document store/index files are loaded from disk.
- **AI chat history:** MongoDB `education_portal.ai_chat_history`; MongoDB is shared by the two Node applications and the AI chat service.
- **Uploads:** teacher API serves its `uploads` directory and student assignment uploads are written under `uploads/submissions`. Confirm deployment persistence and backups for this directory.
- **Local vector store:** FAISS remains filesystem-backed under `ai_service/data/faiss_index`; persist and back it up in deployments. The root and AI-service SQLite student databases have been removed, and `*.db` is ignored.

## 7. Authentication, authorization, and real-time behavior

### Authentication currently present

- Student and teacher logins each issue JWTs and hash passwords through bcrypt.
- Student API protected endpoints use bearer tokens and student role middleware.
- Teacher API teacher routes use bearer tokens and teacher role middleware.
- Student assignment proxy routes in the teacher API now verify the forwarded student JWT, confirm the student account, and check active class enrollment. Configure teacher-backend `STUDENT_JWT_SECRET` to match the student backend's `JWT_SECRET` if the secrets differ.
- Other student-facing teacher routes (for example, doubts, notes, schedule/attendance) still use their existing identity contracts and need separate review. Assignment list/detail/submission/file operations now use the authenticated student `/api/assessments` proxy; do not generalize that protection to unrelated routes without checking their contracts.
- The AI service exposes its API independently; the React calls shown do not attach the student JWT.

Consequently, user authentication in the student SPA does not automatically authenticate direct requests to the teacher or AI service. Treat each API boundary as a separate authorization boundary.

### Socket.IO

The teacher API creates a Socket.IO server and listens for `authenticate`, `class_update`, `doubt_submitted`, and `student_joined` events. It emits class-student notifications from class controller methods when `req.io` is present.

There is a likely wiring issue: the middleware assigning `req.io = io` is registered **after** the API route handlers in `server.js`. Normal matched API requests pass through the earlier route handlers before reaching that middleware, so those controller methods will generally see no `req.io`. Also confirm that the relevant clients actually join the rooms that the broadcast handlers target. The written teacher README's real-time claims should therefore be validated against a running server before being relied on.

## 8. Configuration and running the project

### Actual layout versus setup instructions

The current folders are:

```text
student_dash_ba/frontend
student_dash_ba/backend
teacher_dash_ba/frontend
teacher_dash_ba/backend
ai_service
```

Several `project_setup` scripts and docs use paths such as `student_dash_ba/project/backend` and `teacher_dash_ba/project/backend`; those paths do not exist in this checkout. `start_all.bat` and `setup_and_start.bat` therefore need path correction before they can be considered a dependable launch method. The latter also attempts to execute `create_env_files.js` as if it were a command, rather than explicitly invoking Node.

### Configuration to verify before launch

- MongoDB must be running and both backend URIs should keep pointing to the intended shared database.
- Student API expects variables such as `MONGODB_URI`, `JWT_SECRET`, `JWT_REFRESH_SECRET`, `TEACHER_API_URL`, and rate-limit settings.
- Teacher API expects `MONGODB_URI`, `JWT_SECRET`, `STUDENT_JWT_SECRET` (for student assignment JWT verification when different from `JWT_SECRET`), `AI_SERVICE_URL` (default `http://localhost:8000`), and related service settings.
- The teacher environment also has a `STUDENT_API_URL` key, but it is not referenced by the teacher backend source found in this review; the active cross-dashboard HTTP direction is primarily student API -> teacher API.
- AI service requires `GROQ_API_KEY`.
- Browser frontends use hard-coded local fallbacks for some API URLs. The teacher frontend also accepts `VITE_API_URL`; AI integrations accept `VITE_AI_API_URL` in some components. Other student screens hard-code local addresses directly.
- CORS lists must match the actual frontend ports. The AI service currently allows all origins.
- `.env` files exist locally for both Node backends and the AI service; they are not checked into Git. Do not copy secret values into reports, issues, or commits.

### Package/test setup

There is no root `package.json` coordinating the whole system. Each frontend/backend has its own package manifest; the AI service has `requirements.txt`. Backend manifests declare Jest test scripts, while the repository also contains separately named `test_*.js` scripts and `project_setup/test_*.js` scripts. Check the actual test discovery/commands before treating `npm test` as a comprehensive suite.

## 9. Important discrepancies and risks to address

These are review findings, not feature requests or edits made as part of this report.

### High priority: trust boundaries and student data

1. **Student assignment adapter routes now require a verified student JWT and enrollment check.** Other teacher student-facing routes (including doubts, notes, and schedule/attendance) still use older identity contracts and may trust a supplied email. Review and secure those routes independently. The assignment frontend also still has direct teacher API calls that must be migrated to the authenticated student proxy.
2. **AI endpoints are independently reachable.** The AI service uses wildcard CORS and the shown React calls do not send user authentication. Add authentication/authorization at the service or proxy it through a trusted API; scope knowledge reads/writes by teacher/class and avoid cross-class fallback.
3. **AI retrieval now scans the full FAISS index before applying strict metadata filters.** It requires `verified == true` and an exact subject-scope or class-scope match, optionally requires an exact chapter, and rejects squared-L2 distances above `1.0`. A missing match returns `found: false` without an LLM call. Continue validating threshold calibration against representative content and ensure the identity/scope supplied by direct callers is authorized.
4. **SQLite chat storage has been removed.** Chat history now uses the shared MongoDB database and messages are keyed by the logged-in user ID; retention/deletion policy and server-side authentication of direct AI requests remain follow-up work.

### High priority: correctness and integration

5. **Frontend port setup is not explicit.** Both Vite apps default to 5173; teacher docs advertise 3000, but its Vite config does not set that port. Choose fixed distinct ports and update launch scripts, CORS allowlists, and env examples.
6. **Launch scripts point at obsolete paths.** They do not match the present `student_dash_ba/frontend|backend` and `teacher_dash_ba/frontend|backend` directories.
7. **Socket request middleware is ordered too late.** Move `req.io` attachment before route registration (or inject the socket instance another reliable way) and verify events/room membership with integration tests.
8. **There are multiple doubt/quiz/course representations.** Student-platform doubts/quizzes/courses and teacher-side class doubts/assignments/standalone quizzes are distinct models and endpoints. Before extending these features, explicitly choose which record/API is authoritative and document the synchronization boundary.
9. **Shared MongoDB is not equivalent to a unified domain model.** `User` source is duplicated; teacher `Student` records remain separate; class membership is mirrored in two teacher-side fields; `Course.classId` is a string. Add shared contracts or explicit integration tests around these links.
10. **Some admin/role descriptions may not reflect route guards.** The teacher API mounts user and most teacher routes with `authorize('teacher')`, whereas the unified User schema permits `admin`. Verify whether admins should be allowed and make authorization consistent.

### Medium priority: maintainability and operations

11. **Documentation is stale and contradictory.** `project_setup/DATABASE_SCHEMA.md`, `BACKEND_SETUP_GUIDE.md`, `README.md`, and older reports describe separate MongoDB database names and old folder paths; both current `.env` files use `education_portal`. The teacher README's endpoint/feature list should also be checked against server-mounted routes.
12. **Local-service URLs are repeated in UI code.** Some endpoints use env-configurable values, while others hard-code `localhost:5001` or `localhost:8000`. Centralize API bases so a deployment/environment change does not require editing many components.
13. **AI chat history still needs a lifecycle and server-side identity validation.** Messages use the logged-in user ID and MongoDB, and only recent history is loaded. Define retention/deletion and authenticate the direct AI endpoint before relying on client-supplied IDs.
14. **Uploads and AI index are local filesystem state.** Production deployment must persist, back up, and secure uploaded files and FAISS data; multiple service instances will not automatically share these local directories.
15. **Tests are distributed and appear mostly script-based.** Add end-to-end integration coverage for login -> class join -> published materials -> assignment submit/grade and for AI content upload -> class-scoped retrieval. First establish which existing scripts are safe and runnable in a local test environment.
16. **Keep live write-path checks repeatable.** Assignment lifecycle checks and Class Reports were exercised against local MongoDB, but the earlier smoke report is read-path-only and the Class Reports browser flow was not automated. Convert the high-value assignment and report workflows into repeatable integration tests and verify student JWT secret alignment in each deployment.

## 10. Where future changes usually belong

| Change requested | Likely starting point |
|---|---|
| Student screen/layout/navigation | `student_dash_ba/frontend/src/App.jsx`, `src/components/`, `src/services/api.js` |
| Teacher screen/layout/navigation | `teacher_dash_ba/frontend/src/App.jsx`, `src/pages/`, `src/components/`, `src/services/api.js` |
| Student endpoint behavior | `student_dash_ba/backend/server.js` route mounts, then corresponding `routes/`, `controllers/`, `models/` |
| Teacher endpoint behavior | `teacher_dash_ba/backend/server.js` route mounts, then corresponding `routes/`, `controllers/`, `models/` |
| Student joins a class / roster linkage | Student `routes/classes.js`, teacher `routes/studentClasses.js`, teacher `controllers/classes.js`, `utils/studentEnrollment.js`, both sides' auth/identity contracts |
| Teacher materials visible to students | Teacher `controllers/content.js` + student `controllers/content.js` proxy + both content UIs |
| Assignment submission/grade workflow | Teacher `models/Assignment.js`, `controllers/assignments.js`, assignment/student-assignment routes and auth middleware; student `controllers/assessments.js` proxy; then unify the teacher main/class assignment UI and student list/detail UI |
| Student/teacher class doubts | Teacher `routes/studentDoubts.js`, teacher doubt controller/model, student `DoubtResolution.jsx`; separately inspect student backend `Doubt` routes/model |
| Student learning progress | Student `controllers/progressAnalytics.js`, `routes/progress.js`, `Progress.jsx`, and quiz-attempt persistence; verify collection mappings against shared MongoDB |
| Teacher per-class reports | Teacher `controllers/classReports.js`, `routes/classes.js`, `ClassReports.jsx`, attendance and assignment/quiz/doubt models |
| AI content upload/retrieval/quiz | `ai_service/routes/`, `services/faiss_db.py`, `services/llm.py`, teacher AI tools, student AI components |
| Database field/relationship | Relevant Mongoose model(s), every controller using it, seed/setup scripts, then integration tests |
| Local run/deployment | Corrected setup docs/scripts, Vite port config, API URL envs, CORS, MongoDB and filesystem persistence |

For cross-system work, change the producer, consumer, and connecting contract together; a UI-only change may appear to work while the API proxy or second dashboard still returns the old shape.

## 11. Suggested next steps

1. Start with a clean local setup using the **actual directories**, verify all five services' health/startup output, and note the ports Vite selected.
2. Correct the quick-start docs and launch scripts to the actual directory structure and explicit ports.
3. Keep both Node APIs and AI chat on `education_portal`; document the shared database configuration and remaining separate Student/User models.
4. Decide and secure student-facing teacher routes and AI-service access before putting real student data in the system.
5. Fix/test Socket.IO request injection and class-room event delivery.
6. Add a small end-to-end test for the key class/content/assignment flows, then choose a canonical model/API for duplicate course, doubt, and quiz concepts.
7. Review local upload/index storage for privacy, retention, and deployment backup requirements; define MongoDB chat-history retention.
8. Keep Mongo-backed assignment lifecycle and class-report integration tests repeatable; verify `STUDENT_JWT_SECRET` configuration in both service deployments.

## 12. Source files to keep close while exploring

- [Project setup README](./project_setup/README.md) — useful overview, but contains outdated paths and database examples.
- [Existing connectivity report](./project_setup/PROJECT_CONNECTIVITY_REPORT.md) — historical analysis; several findings are contradicted by current code.
- [Student backend server](./student_dash_ba/backend/server.js) and [teacher backend server](./teacher_dash_ba/backend/server.js) — definitive route mounts, ports, middleware, and connections.
- [Student class proxy](./student_dash_ba/backend/routes/classes.js), [teacher student class routes](./teacher_dash_ba/backend/routes/studentClasses.js), and [teacher class controller](./teacher_dash_ba/backend/controllers/classes.js) — class join/enrollment path.
- [Student API service](./student_dash_ba/frontend/src/services/api.js) and [teacher API service](./teacher_dash_ba/frontend/src/services/api.js) — frontend-to-backend request contracts.
- [Shared teacher assignment workspace](./teacher_dash_ba/frontend/src/components/AssignmentWorkspace.jsx), [student assignment list](./student_dash_ba/frontend/src/components/Assignments.jsx), and [student assignment detail](./student_dash_ba/frontend/src/components/AssignmentDetail.jsx) — unified assignment UI and API integration.
- [Teacher assignment model](./teacher_dash_ba/backend/models/Assignment.js), [teacher assignment controller](./teacher_dash_ba/backend/controllers/assignments.js), [student assignment routes](./teacher_dash_ba/backend/routes/studentAssignments.js), [student assignment JWT middleware](./teacher_dash_ba/backend/middleware/studentAssignmentAuth.js), and [student assessment proxy](./student_dash_ba/backend/controllers/assessments.js) — current canonical assignment backend contract.
- [Student progress analytics controller](./student_dash_ba/backend/controllers/progressAnalytics.js), [progress route](./student_dash_ba/backend/routes/progress.js), and [Progress page](./student_dash_ba/frontend/src/components/Progress.jsx) — real-data learning analytics.
- [Teacher class reports controller](./teacher_dash_ba/backend/controllers/classReports.js), [class routes](./teacher_dash_ba/backend/routes/classes.js), and [Class Reports component](./teacher_dash_ba/frontend/src/components/ClassReports.jsx) — roster metrics and report export.
- [Teacher doubt workspace](./teacher_dash_ba/frontend/src/components/TeacherDoubtWorkspace.jsx) and [student Doubt Resolution page](./student_dash_ba/frontend/src/components/DoubtResolution.jsx) — split-pane doubt workflows.
- [AI service entry point](./ai_service/main.py), [FAISS service](./ai_service/services/faiss_db.py), and [LLM service](./ai_service/services/llm.py) — AI runtime and indexing behavior.
- [Teacher complete guide](./teacher_dash_ba/backend/README_COMPLETE.md) — broad teacher feature guide; validate claims against current route/controller code.
