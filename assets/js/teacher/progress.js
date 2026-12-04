import { requireAuth } from '../auth.js';
import {
  closeModal,
  openModal,
  renderAlert,
  renderConfigWarningBanner,
  renderEmptyState,
  renderLoadingState,
  renderShell,
} from '../ui.js';
import { computeCourseProgress, escapeHtml, formatDateTime } from '../utils.js';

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
  filterCourse: 'all',
  filterStudent: 'all',
};

async function loadData() {
  const container = document.getElementById('progress-container');
  const alertEl = document.getElementById('page-alert');
  alertEl.innerHTML = '';
  container.innerHTML = renderLoadingState('Memuat data progres siswa...');

  try {
    const { supabase } = ctx;
    const [coursesRes, studentsRes, enrollRes, meetingsRes, topicsRes, quizzesRes, attemptsRes] =
      await Promise.all([
        supabase.from('courses').select('id, title, is_published').order('title'),
        supabase.from('profiles').select('id, username, full_name, is_active').eq('role', 'student').order('username'),
        supabase.from('enrollments').select('id, course_id, student_id'),
        supabase.from('meetings').select('id, course_id, title, order_index').order('order_index'),
        supabase.from('topics').select('id, meeting_id, title, order_index').order('order_index'),
        supabase.from('quizzes').select('id, topic_id, title, passing_score, is_published').order('order_index'),
        supabase
          .from('quiz_attempts')
          .select('id, quiz_id, student_id, score, correct_count, total_questions, passed, submitted_at')
          .order('submitted_at', { ascending: false }),
      ]);

    const firstError =
      coursesRes.error ||
      studentsRes.error ||
      enrollRes.error ||
      meetingsRes.error ||
      topicsRes.error ||
      quizzesRes.error ||
      attemptsRes.error;
    if (firstError) throw firstError;

    state.courses = coursesRes.data ?? [];
    state.students = studentsRes.data ?? [];
    state.enrollments = enrollRes.data ?? [];
    state.meetings = meetingsRes.data ?? [];
    state.topics = topicsRes.data ?? [];
    state.quizzes = quizzesRes.data ?? [];
    state.attempts = attemptsRes.data ?? [];

    populateFilters();
    renderProgressTable();
  } catch (err) {
    alertEl.innerHTML = renderAlert(err?.message || 'Gagal memuat progres siswa.', 'error');
    container.innerHTML = '';
  }
}

function populateFilters() {
  const courseSelect = document.getElementById('filter-course');
  const studentSelect = document.getElementById('filter-student');

  courseSelect.innerHTML = `
    <option value="all">Semua Course</option>
    ${state.courses.map((c) => `<option value="${c.id}">${escapeHtml(c.title)}</option>`).join('')}
  `;
  studentSelect.innerHTML = `
    <option value="all">Semua Siswa</option>
    ${state.students
      .map((s) => `<option value="${s.id}">${escapeHtml(s.username)} — ${escapeHtml(s.full_name)}</option>`)
      .join('')}
  `;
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
      'Belum ada data progres',
      'Pastikan siswa sudah didaftarkan ke course untuk melihat progres belajarnya.'
    );
    return;
  }

  container.innerHTML = `
    <div class="table-wrap">
      <table class="table">
        <thead>
          <tr>
            <th>Siswa</th>
            <th>Course</th>
            <th>Kuis Lulus</th>
            <th>Progres</th>
            <th>Aksi</th>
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
              <td>${row.progress.passedQuizzes} / ${row.progress.totalQuizzes} kuis</td>
              <td style="min-width: 170px;">
                <div style="display: flex; align-items: center; gap: 0.5rem;">
                  <div class="progress-track" style="flex: 1;">
                    <div class="progress-fill" style="width: ${row.progress.percentage}%;"></div>
                  </div>
                  <strong class="text-sm">${row.progress.percentage}%</strong>
                </div>
              </td>
              <td>
                <button type="button" class="btn btn-secondary btn-sm" data-detail-idx="${index}">Detail Kuis</button>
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
  const topicMap = new Map(state.topics.map((t) => [t.id, t]));
  const studentAttempts = state.attempts.filter((a) => a.student_id === student.id);

  openModal({
    title: `Detail Progres — ${student.full_name}`,
    size: 'lg',
    bodyHtml: `
      <p class="text-sm text-secondary" style="margin-bottom: 1rem;">
        Course: <strong>${escapeHtml(course.title)}</strong> • Progres: <strong>${progress.percentage}%</strong> (${progress.passedQuizzes}/${progress.totalQuizzes} kuis lulus)
      </p>
      ${
        quizzes.length === 0
          ? '<p class="text-muted">Belum ada kuis aktif di course ini.</p>'
          : `
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th>Topic & Kuis</th>
                <th>KKM</th>
                <th>Nilai Tertinggi</th>
                <th>Percobaan</th>
                <th>Status</th>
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
                            ? '<span class="badge badge-neutral">Belum dikerjakan</span>'
                            : detail.passed
                              ? '<span class="badge badge-success">Lulus</span>'
                              : '<span class="badge badge-warning">Belum Lulus</span>'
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
    footerHtml: `<button type="button" class="btn btn-primary" id="close-detail-btn">Tutup</button>`,
  });

  document.getElementById('close-detail-btn')?.addEventListener('click', closeModal);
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

  if (ctx.notConfigured) {
    renderConfigWarningBanner(alertEl);
    container.innerHTML = renderEmptyState(
      'Menunggu Konfigurasi Supabase',
      'Isi assets/js/config.js terlebih dahulu untuk melihat progres belajar siswa.'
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
