import { requireAuth } from '../auth.js';
import { onLanguageChange, t } from '../i18n.js';
import {
  renderAlert,
  renderConfigWarningBanner,
  renderEmptyState,
  renderLoadingState,
  renderShell,
} from '../ui.js';
import { escapeHtml, formatDateTime } from '../utils.js';

const BASE_PATH = '../..';

let viewState = null;

function renderDashboardView() {
  const alertEl = document.getElementById('page-alert');
  const contentEl = document.getElementById('dashboard-content');
  if (!viewState) return;

  if (viewState.notConfigured) {
    renderConfigWarningBanner(alertEl);
    contentEl.innerHTML = renderEmptyState(
      t('common.configRequiredTitle'),
      t('teacher.dashboard.configDesc')
    );
    return;
  }

  const { students, activeStudents, courses, publishedCourses, attempts } = viewState;

  contentEl.innerHTML = `
    <div class="grid-3" style="margin-bottom: 1.5rem;">
      <div class="card stat-card">
        <div class="stat-label">${escapeHtml(t('teacher.dashboard.activeStudents'))}</div>
        <div class="stat-value">${activeStudents}</div>
        <div class="text-xs text-muted">${escapeHtml(t('teacher.dashboard.totalRegistered', { count: students.length }))}</div>
      </div>
      <div class="card stat-card">
        <div class="stat-label">${escapeHtml(t('teacher.dashboard.availableCourses'))}</div>
        <div class="stat-value">${courses.length}</div>
        <div class="text-xs text-muted">${escapeHtml(t('teacher.dashboard.publishedCount', { count: publishedCourses }))}</div>
      </div>
      <div class="card stat-card">
        <div class="stat-label">${escapeHtml(t('teacher.dashboard.recentQuizActivity'))}</div>
        <div class="stat-value">${attempts.length}</div>
        <div class="text-xs text-muted">${escapeHtml(t('teacher.dashboard.recentQuizSubmissions'))}</div>
      </div>
    </div>

    <div class="card">
      <div class="card-header">
        <h2>${escapeHtml(t('teacher.dashboard.recentResultsTitle'))}</h2>
        <a href="./progress.html" class="btn btn-secondary btn-sm">${escapeHtml(t('teacher.dashboard.viewAllProgress'))}</a>
      </div>
      ${
        attempts.length === 0
          ? renderEmptyState(
              t('teacher.dashboard.emptyAttemptsTitle'),
              t('teacher.dashboard.emptyAttemptsDesc')
            )
          : `
        <div class="table-wrap" style="border: 0;">
          <table class="table">
            <thead>
              <tr>
                <th>${escapeHtml(t('teacher.dashboard.colStudent'))}</th>
                <th>${escapeHtml(t('teacher.dashboard.colQuiz'))}</th>
                <th>${escapeHtml(t('teacher.dashboard.colScore'))}</th>
                <th>${escapeHtml(t('teacher.dashboard.colStatus'))}</th>
                <th>${escapeHtml(t('teacher.dashboard.colTime'))}</th>
              </tr>
            </thead>
            <tbody>
              ${attempts
                .map((att) => {
                  const student = Array.isArray(att.profiles) ? att.profiles[0] : att.profiles;
                  const quiz = Array.isArray(att.quizzes) ? att.quizzes[0] : att.quizzes;
                  return `
                    <tr>
                      <td>
                        <div><strong>${escapeHtml(student?.full_name || '-')}</strong></div>
                        <div class="text-xs text-muted font-mono">${escapeHtml(student?.username || '')}</div>
                      </td>
                      <td>${escapeHtml(quiz?.title || '-')}</td>
                      <td><strong>${att.score}</strong></td>
                      <td>
                        ${
                          att.passed
                            ? `<span class="badge badge-success">${escapeHtml(t('common.passed'))}</span>`
                            : `<span class="badge badge-warning">${escapeHtml(t('common.notPassed'))}</span>`
                        }
                      </td>
                      <td class="text-secondary text-sm">${escapeHtml(formatDateTime(att.submitted_at))}</td>
                    </tr>
                  `;
                })
                .join('')}
            </tbody>
          </table>
        </div>
      `
      }
    </div>
  `;
}

async function init() {
  const auth = await requireAuth({ role: 'teacher', basePath: BASE_PATH });
  if (!auth) return;

  renderShell({
    basePath: BASE_PATH,
    role: 'teacher',
    activeNav: 'dashboard',
    profile: auth.profile,
  });

  onLanguageChange(() => {
    renderDashboardView();
  });

  const alertEl = document.getElementById('page-alert');
  const contentEl = document.getElementById('dashboard-content');

  if (auth.notConfigured) {
    viewState = { notConfigured: true };
    renderDashboardView();
    return;
  }

  contentEl.innerHTML = renderLoadingState(t('teacher.dashboard.loading'));

  try {
    const { supabase } = auth;
    const [studentsRes, coursesRes, attemptsRes] = await Promise.all([
      supabase
        .from('profiles')
        .select('id, is_active')
        .eq('role', 'student'),
      supabase
        .from('courses')
        .select('id, is_published'),
      supabase
        .from('quiz_attempts')
        .select(`
          id,
          score,
          passed,
          submitted_at,
          profiles ( username, full_name ),
          quizzes ( title )
        `)
        .order('submitted_at', { ascending: false })
        .limit(8),
    ]);

    if (studentsRes.error) throw studentsRes.error;
    if (coursesRes.error) throw coursesRes.error;
    if (attemptsRes.error) throw attemptsRes.error;

    const students = studentsRes.data ?? [];
    const activeStudents = students.filter((s) => s.is_active).length;
    const courses = coursesRes.data ?? [];
    const publishedCourses = courses.filter((c) => c.is_published).length;
    const attempts = attemptsRes.data ?? [];

    viewState = { students, activeStudents, courses, publishedCourses, attempts };
    renderDashboardView();
  } catch (err) {
    alertEl.innerHTML = renderAlert(err?.message || t('teacher.dashboard.loadError'), 'error');
    contentEl.innerHTML = '';
  }
}

init();
