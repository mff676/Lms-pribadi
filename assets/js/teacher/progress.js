import { requireAuth } from '../auth.js';
import { onLanguageChange, t } from '../i18n.js';
import { openMeetingReportModal } from '../meeting-report-modal.js';
import {
  closeModal,
  openModal,
  renderAlert,
  renderConfigWarningBanner,
  renderEmptyState,
  renderLoadingState,
  renderShell,
} from '../ui.js';
import { computeCourseProgress, computeLearningProgress, escapeHtml, formatDateTime } from '../utils.js';

const BASE_PATH = '../..';

let ctx = null;
let state = {
  courses: [],
  students: [],
  enrollments: [],
  meetings: [],
  topics: [],
  quizzes: [],
  attempts: [],
  topicCompletions: [],
  filterCourse: 'all',
  filterStudent: 'all',
};

async function loadData() {
  const container = document.getElementById('progress-container');
  const alertEl = document.getElementById('page-alert');
  alertEl.innerHTML = '';
  container.innerHTML = renderLoadingState(t('teacher.progress.loading'));

  try {
    const { supabase } = ctx;
    const [coursesRes, studentsRes, enrollRes, meetingsRes, topicsRes, quizzesRes, attemptsRes, completionsRes] =
      await Promise.all([
        supabase.from('courses').select('id, title, level, is_published').order('title'),
        supabase.from('profiles').select('id, username, full_name, is_active').eq('role', 'student').order('username'),
        supabase.from('enrollments').select('id, course_id, student_id'),
        supabase.from('meetings').select('id, course_id, title, description, order_index').order('order_index'),
        supabase.from('topics').select('id, meeting_id, title, description, order_index').order('order_index'),
        supabase.from('quizzes').select('id, topic_id, title, passing_score, is_published, order_index').order('order_index'),
        supabase
          .from('quiz_attempts')
          .select('id, quiz_id, student_id, score, correct_count, total_questions, passed, submitted_at')
          .order('submitted_at', { ascending: false }),
        supabase.from('topic_completions').select('student_id, topic_id'),
      ]);

    const firstError =
      coursesRes.error ||
      studentsRes.error ||
      enrollRes.error ||
      meetingsRes.error ||
      topicsRes.error ||
      quizzesRes.error ||
      attemptsRes.error ||
      completionsRes.error;
    if (firstError) throw firstError;

    state.courses = coursesRes.data ?? [];
    state.students = studentsRes.data ?? [];
    state.enrollments = enrollRes.data ?? [];
    state.meetings = meetingsRes.data ?? [];
    state.topics = topicsRes.data ?? [];
    state.quizzes = quizzesRes.data ?? [];
    state.attempts = attemptsRes.data ?? [];
    state.topicCompletions = completionsRes.data ?? [];

    populateFilters();
    renderProgressTable();
  } catch (err) {
    alertEl.innerHTML = renderAlert(err?.message || t('teacher.progress.loadError'), 'error');
    container.innerHTML = '';
  }
}

function populateFilters() {
  const courseSelect = document.getElementById('filter-course');
  const studentSelect = document.getElementById('filter-student');

  courseSelect.innerHTML = `
    <option value="all">${escapeHtml(t('teacher.progress.allCourses'))}</option>
    ${state.courses.map((c) => `<option value="${c.id}">${escapeHtml(c.title)}</option>`).join('')}
  `;
  courseSelect.value = state.filterCourse;
  studentSelect.innerHTML = `
    <option value="all">${escapeHtml(t('teacher.progress.allStudents'))}</option>
    ${state.students
      .map((s) => `<option value="${s.id}">${escapeHtml(s.username)} — ${escapeHtml(s.full_name)}</option>`)
      .join('')}
  `;
  studentSelect.value = state.filterStudent;
}

function getCourseQuizzes(courseId) {
  const meetingIds = new Set(state.meetings.filter((m) => m.course_id === courseId).map((m) => m.id));
  const topicIds = new Set(state.topics.filter((t) => meetingIds.has(t.meeting_id)).map((t) => t.id));
  return state.quizzes.filter((q) => topicIds.has(q.topic_id) && q.is_published);
}

function renderProgressTable() {
  const container = document.getElementById('progress-container');
  const studentMap = new Map(state.students.map((s) => [s.id, s]));
  const courseMap = new Map(state.courses.map((c) => [c.id, c]));

  const rows = state.enrollments
    .filter((enr) => {
      if (state.filterCourse !== 'all' && enr.course_id !== state.filterCourse) return false;
      if (state.filterStudent !== 'all' && enr.student_id !== state.filterStudent) return false;
      return studentMap.has(enr.student_id) && courseMap.has(enr.course_id);
    })
    .map((enr) => {
      const student = studentMap.get(enr.student_id);
      const course = courseMap.get(enr.course_id);
      const quizzes = getCourseQuizzes(course.id);
      const studentAttempts = state.attempts.filter((a) => a.student_id === student.id);
      const progress = computeCourseProgress(quizzes, studentAttempts);
      return { student, course, quizzes, progress };
    });

  if (rows.length === 0) {
    container.innerHTML = renderEmptyState(
      t('teacher.progress.emptyTitle'),
      t('teacher.progress.emptyDesc')
    );
    return;
  }

  container.innerHTML = `
    <div class="table-wrap">
      <table class="table">
        <thead>
          <tr>
            <th>${escapeHtml(t('teacher.progress.colStudent'))}</th>
            <th>${escapeHtml(t('teacher.progress.colCourse'))}</th>
            <th>${escapeHtml(t('teacher.progress.colPassedQuizzes'))}</th>
            <th>${escapeHtml(t('teacher.progress.colProgress'))}</th>
            <th>${escapeHtml(t('teacher.progress.colAction'))}</th>
          </tr>
        </thead>
        <tbody>
          ${rows
            .map(
              (row, index) => `
            <tr>
              <td>
                <div><strong>${escapeHtml(row.student.full_name)}</strong></div>
                <div class="text-xs text-muted font-mono">${escapeHtml(row.student.username)}</div>
              </td>
              <td>${escapeHtml(row.course.title)}</td>
              <td>${escapeHtml(t('teacher.progress.quizCount', { passed: row.progress.passedQuizzes, total: row.progress.totalQuizzes }))}</td>
              <td style="min-width: 170px;">
                <div style="display: flex; align-items: center; gap: 0.5rem;">
                  <div class="progress-track" style="flex: 1;">
                    <div class="progress-fill" style="width: ${row.progress.percentage}%;"></div>
                  </div>
                  <strong class="text-sm">${row.progress.percentage}%</strong>
                </div>
              </td>
              <td>
                <button type="button" class="btn btn-secondary btn-sm" data-detail-idx="${index}">${escapeHtml(t('teacher.progress.detailBtn'))}</button>
              </td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
    </div>
  `;

  container.querySelectorAll('[data-detail-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const row = rows[Number(btn.dataset.detailIdx)];
      if (row) openProgressDetailModal(row);
    });
  });
}

function openProgressDetailModal({ student, course, quizzes, progress }) {
  const topicMap = new Map(state.topics.map((tItem) => [tItem.id, tItem]));
  const studentAttempts = state.attempts.filter((a) => a.student_id === student.id);
  const completedTopicIds = new Set(
    state.topicCompletions.filter((tc) => tc.student_id === student.id).map((tc) => tc.topic_id)
  );
  const courseMeetings = state.meetings.filter((m) => m.course_id === course.id);

  openModal({
    title: t('teacher.progress.detailTitle', { name: student.full_name }),
    size: 'lg',
    bodyHtml: `
      <p class="text-sm text-secondary" style="margin-bottom: 1rem;">
        ${t('teacher.progress.detailSummary', {
          course: escapeHtml(course.title),
          pct: progress.percentage,
          passed: progress.passedQuizzes,
          total: progress.totalQuizzes,
        })}
      </p>

      ${
        courseMeetings.length > 0
          ? `
        <div style="margin-bottom: 1.25rem;">
          <h3 style="font-size: 0.95rem; margin-bottom: 0.25rem;">${escapeHtml(t('report.teacherSectionTitle'))}</h3>
          <p class="text-xs text-muted" style="margin-bottom: 0.65rem;">${escapeHtml(t('report.teacherSectionHint'))}</p>
          <div style="display: flex; flex-direction: column; gap: 0.5rem;">
            ${courseMeetings
              .map((m) => {
                const mTopics = state.topics.filter((tp) => tp.meeting_id === m.id);
                const mTopicIds = new Set(mTopics.map((tp) => tp.id));
                const mQuizzes = quizzes.filter((q) => mTopicIds.has(q.topic_id));
                const mProgress = computeLearningProgress({
                  topics: mTopics,
                  quizzes: mQuizzes,
                  attempts: studentAttempts,
                  completedTopicIds,
                });
                return `
                  <div class="report-quiz-row">
                    <div style="flex: 1; min-width: 200px;">
                      <div style="font-weight: 700; font-size: 0.9rem;">${escapeHtml(m.title)}</div>
                      <div class="text-xs text-muted">
                        ${mProgress.completedItems}/${mProgress.totalItems} • ${mProgress.percentage}%
                      </div>
                    </div>
                    <button type="button" class="btn btn-primary btn-sm" data-open-meeting-report="${m.id}">
                      ${escapeHtml(t('report.openReportBtn'))}
                    </button>
                  </div>
                `;
              })
              .join('')}
          </div>
        </div>
      `
          : ''
      }

      ${
        quizzes.length === 0
          ? `<p class="text-muted">${escapeHtml(t('teacher.progress.noActiveQuizzes'))}</p>`
          : `
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th>${escapeHtml(t('teacher.progress.colTopicQuiz'))}</th>
                <th>${escapeHtml(t('teacher.progress.colPassing'))}</th>
                <th>${escapeHtml(t('teacher.progress.colBestScore'))}</th>
                <th>${escapeHtml(t('teacher.progress.colAttempts'))}</th>
                <th>${escapeHtml(t('teacher.progress.colStatus'))}</th>
              </tr>
            </thead>
            <tbody>
              ${quizzes
                .map((qz) => {
                  const detail = progress.detailsByQuizId[qz.id];
                  const topic = topicMap.get(qz.topic_id);
                  const latest = studentAttempts.find((a) => a.quiz_id === qz.id);
                  return `
                    <tr>
                      <td>
                        <div><strong>${escapeHtml(qz.title)}</strong></div>
                        <div class="text-xs text-muted">${escapeHtml(topic?.title || '')}</div>
                      </td>
                      <td>${detail.passingScore}</td>
                      <td><strong>${detail.bestScore !== null ? detail.bestScore : '-'}</strong></td>
                      <td>
                        ${detail.attemptsCount}x
                        ${latest ? `<div class="text-xs text-muted">${escapeHtml(formatDateTime(latest.submitted_at))}</div>` : ''}
                      </td>
                      <td>
                        ${
                          detail.attemptsCount === 0
                            ? `<span class="badge badge-neutral">${escapeHtml(t('teacher.progress.notAttempted'))}</span>`
                            : detail.passed
                              ? `<span class="badge badge-success">${escapeHtml(t('common.passed'))}</span>`
                              : `<span class="badge badge-warning">${escapeHtml(t('common.notPassed'))}</span>`
                        }
                      </td>
                    </tr>
                  `;
                })
                .join('')}
            </tbody>
          </table>
        </div>
      `
      }
    `,
    footerHtml: `<button type="button" class="btn btn-primary" id="close-detail-btn">${escapeHtml(t('common.close'))}</button>`,
  });

  document.getElementById('close-detail-btn')?.addEventListener('click', closeModal);
  document.querySelectorAll('[data-open-meeting-report]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const m = courseMeetings.find((item) => item.id === btn.dataset.openMeetingReport);
      if (!m) return;
      const mTopics = state.topics.filter((tp) => tp.meeting_id === m.id);
      const mTopicIds = new Set(mTopics.map((tp) => tp.id));
      const mQuizzes = quizzes.filter((q) => mTopicIds.has(q.topic_id));
      openMeetingReportModal({
        supabase: ctx.supabase,
        student,
        course,
        meeting: m,
        topics: mTopics,
        quizzes: mQuizzes,
        attempts: studentAttempts,
        completedTopicIds,
        viewerRole: 'teacher',
      });
    });
  });
}

async function init() {
  ctx = await requireAuth({ role: 'teacher', basePath: BASE_PATH });
  if (!ctx) return;

  renderShell({
    basePath: BASE_PATH,
    role: 'teacher',
    activeNav: 'progress',
    profile: ctx.profile,
  });

  const alertEl = document.getElementById('page-alert');
  const container = document.getElementById('progress-container');

  onLanguageChange(() => {
    if (ctx.notConfigured) {
      renderConfigWarningBanner(alertEl);
      container.innerHTML = renderEmptyState(
        t('common.configRequiredTitle'),
        t('teacher.progress.configDesc')
      );
      return;
    }
    populateFilters();
    renderProgressTable();
  });

  if (ctx.notConfigured) {
    renderConfigWarningBanner(alertEl);
    container.innerHTML = renderEmptyState(
      t('common.configRequiredTitle'),
      t('teacher.progress.configDesc')
    );
    return;
  }

  document.getElementById('filter-course')?.addEventListener('change', (e) => {
    state.filterCourse = e.target.value;
    renderProgressTable();
  });

  document.getElementById('filter-student')?.addEventListener('change', (e) => {
    state.filterStudent = e.target.value;
    renderProgressTable();
  });

  await loadData();
}

init();
