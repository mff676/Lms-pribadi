import { requireAuth } from '../auth.js';
import { onLanguageChange, t } from '../i18n.js';
import {
  renderAlert,
  renderConfigWarningBanner,
  renderEmptyState,
  renderLoadingState,
  renderShell,
} from '../ui.js';
import { computeLearningProgress, escapeHtml } from '../utils.js';

const BASE_PATH = '../..';

let viewState = null;

function renderDashboardView() {
  const alertEl = document.getElementById('page-alert');
  const container = document.getElementById('student-courses-container');
  if (!viewState) return;

  if (viewState.notConfigured) {
    renderConfigWarningBanner(alertEl);
    container.innerHTML = renderEmptyState(
      t('common.configRequiredTitle'),
      t('student.dashboard.configDesc')
    );
    return;
  }

  const { courses, meetings, topics, quizzes, attempts, completedTopicIds } = viewState;

  if (!courses || courses.length === 0) {
    container.innerHTML = renderEmptyState(
      t('student.dashboard.emptyTitle'),
      t('student.dashboard.emptyDesc')
    );
    return;
  }

  container.innerHTML = `
    <div class="grid-2">
      ${courses
        .map((course) => {
          const cMeetings = meetings.filter((m) => m.course_id === course.id);
          const cMeetingIds = new Set(cMeetings.map((m) => m.id));
          const cTopics = topics.filter((tItem) => cMeetingIds.has(tItem.meeting_id));
          const cTopicIds = new Set(cTopics.map((tItem) => tItem.id));
          const cQuizzes = quizzes.filter((q) => cTopicIds.has(q.topic_id));
          const progress = computeLearningProgress({
            topics: cTopics,
            quizzes: cQuizzes,
            attempts,
            completedTopicIds,
          });

          return `
            <article class="card" style="display: flex; flex-direction: column; gap: 0.75rem;">
              <div>
                <span class="badge badge-primary" style="margin-bottom: 0.45rem;">${escapeHtml(course.level || 'Beginner')}</span>
                <h2>${escapeHtml(course.title)}</h2>
              </div>
              <p class="text-sm text-secondary" style="flex: 1;">
                ${escapeHtml(course.description || t('student.dashboard.defaultDesc'))}
              </p>
              <div>
                <div style="display: flex; justify-content: space-between; font-size: 0.8125rem; margin-bottom: 0.35rem;">
                  <span class="text-secondary">
                    ${escapeHtml(
                      t('student.dashboard.progressMeta', {
                        meetings: cMeetings.length,
                        completed: progress.completedItems,
                        total: progress.totalItems,
                      })
                    )}
                  </span>
                  <strong>${progress.percentage}%</strong>
                </div>
                <div class="progress-track">
                  <div class="progress-fill" style="width: ${progress.percentage}%;"></div>
                </div>
              </div>
              <div style="margin-top: 0.25rem;">
                <a class="btn btn-primary btn-block" href="./course.html?courseId=${encodeURIComponent(course.id)}">
                  ${escapeHtml(progress.percentage > 0 ? t('student.dashboard.continueBtn') : t('student.dashboard.startBtn'))}
                </a>
              </div>
            </article>
          `;
        })
        .join('')}
    </div>
  `;
}

async function init() {
  const auth = await requireAuth({ role: 'student', basePath: BASE_PATH });
  if (!auth) return;

  renderShell({
    basePath: BASE_PATH,
    role: 'student',
    activeNav: 'dashboard',
    profile: auth.profile,
  });

  onLanguageChange(() => {
    renderDashboardView();
  });

  const alertEl = document.getElementById('page-alert');
  const container = document.getElementById('student-courses-container');

  if (auth.notConfigured) {
    viewState = { notConfigured: true };
    renderDashboardView();
    return;
  }

  container.innerHTML = renderLoadingState(t('student.dashboard.loading'));

  try {
    const { supabase, profile } = auth;

    const { data: courses, error: cErr } = await supabase
      .from('courses')
      .select('id, title, description, level')
      .order('created_at', { ascending: false });

    if (cErr) throw cErr;

    if (!courses || courses.length === 0) {
      viewState = {
        courses: [],
        meetings: [],
        topics: [],
        quizzes: [],
        attempts: [],
        completedTopicIds: new Set(),
      };
      renderDashboardView();
      return;
    }

    const courseIds = courses.map((c) => c.id);
    const { data: meetings, error: mErr } = await supabase
      .from('meetings')
      .select('id, course_id, is_locked')
      .in('course_id', courseIds);
    if (mErr) throw mErr;

    const meetingIds = (meetings ?? []).map((m) => m.id);
    let topics = [];
    if (meetingIds.length > 0) {
      const { data: tData, error: tErr } = await supabase
        .from('topics')
        .select('id, meeting_id')
        .in('meeting_id', meetingIds);
      if (tErr) throw tErr;
      topics = tData ?? [];
    }

    const topicIds = topics.map((tItem) => tItem.id);
    let quizzes = [];
    if (topicIds.length > 0) {
      const { data: qData, error: qErr } = await supabase
        .from('quizzes')
        .select('id, topic_id, passing_score')
        .in('topic_id', topicIds);
      if (qErr) throw qErr;
      quizzes = qData ?? [];
    }

    const [{ data: attempts, error: aErr }, { data: completions, error: compErr }] = await Promise.all([
      supabase
        .from('quiz_attempts')
        .select('quiz_id, score')
        .eq('student_id', profile.id),
      supabase
        .from('topic_completions')
        .select('topic_id')
        .eq('student_id', profile.id),
    ]);
    if (aErr) throw aErr;
    if (compErr) throw compErr;

    viewState = {
      courses,
      meetings: meetings ?? [],
      topics,
      quizzes,
      attempts: attempts ?? [],
      completedTopicIds: new Set((completions ?? []).map((c) => c.topic_id)),
    };
    renderDashboardView();
  } catch (err) {
    alertEl.innerHTML = renderAlert(err?.message || t('student.dashboard.loadError'), 'error');
    container.innerHTML = '';
  }
}

init();
