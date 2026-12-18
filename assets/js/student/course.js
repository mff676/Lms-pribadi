import { requireAuth } from '../auth.js';
import { onLanguageChange, t } from '../i18n.js';
import { openMeetingReportModal } from '../meeting-report-modal.js';
import {
  ICONS,
  renderAlert,
  renderConfigWarningBanner,
  renderEmptyState,
  renderLoadingState,
  renderShell,
} from '../ui.js';
import { computeLearningProgress, escapeHtml } from '../utils.js';

const BASE_PATH = '../..';

let viewState = null;

function renderCourseView() {
  const alertEl = document.getElementById('page-alert');
  const rootEl = document.getElementById('course-meetings-root');
  const bcEl = document.getElementById('course-breadcrumb');
  if (!viewState) return;

  if (viewState.notConfigured) {
    renderConfigWarningBanner(alertEl);
    rootEl.innerHTML = renderEmptyState(
      t('common.configRequiredTitle'),
      t('student.course.configDesc')
    );
    return;
  }

  if (viewState.missingCourseId) {
    rootEl.innerHTML = renderEmptyState(
      t('student.course.missingTitle'),
      t('student.course.missingDesc'),
      `<a class="btn btn-primary" href="./dashboard.html">${escapeHtml(t('student.course.backToCourses'))}</a>`
    );
    return;
  }

  if (!viewState.course) {
    rootEl.innerHTML = renderEmptyState(
      t('student.course.notFoundTitle'),
      t('student.course.notFoundDesc'),
      `<a class="btn btn-primary" href="./dashboard.html">${escapeHtml(t('student.course.backToMyCourses'))}</a>`
    );
    return;
  }

  const { course, meetingList, topics, quizzes, attempts, completedTopicIds } = viewState;

  bcEl.innerHTML = `
    <nav class="breadcrumb-bar" aria-label="Breadcrumb">
      <a href="./dashboard.html">${escapeHtml(t('nav.student.dashboard'))}</a>
      <span>»</span>
      <span class="breadcrumb-current">${escapeHtml(course.title)}</span>
    </nav>
  `;

  const overallProgress = computeLearningProgress({
    topics,
    quizzes,
    attempts,
    completedTopicIds,
  });

  rootEl.innerHTML = `
    <section class="card animate-slide-up" style="margin-bottom: 1.5rem;">
      <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 1rem; flex-wrap: wrap;">
        <div style="flex: 1; min-width: 260px;">
          <span class="badge badge-primary" style="margin-bottom: 0.45rem;">${escapeHtml(course.level || 'Beginner')}</span>
          <h1 style="margin-bottom: 0.35rem;">${escapeHtml(course.title)}</h1>
          <p class="text-secondary" style="margin-bottom: 0;">
            ${escapeHtml(course.description || t('student.course.defaultDesc'))}
          </p>
        </div>
        <div style="min-width: 240px; width: 100%; max-width: 300px; background: var(--bg-subtle); padding: 0.9rem 1rem; border-radius: var(--radius-md);">
          <div style="display: flex; justify-content: space-between; font-size: 0.84375rem; margin-bottom: 0.4rem;">
            <span class="text-secondary">${escapeHtml(t('student.course.overallProgress'))}</span>
            <strong>${overallProgress.percentage}%</strong>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="width: ${overallProgress.percentage}%;"></div>
          </div>
          <div class="text-xs text-muted" style="margin-top: 0.4rem;">
            ${escapeHtml(
              t('student.course.progressBreakdown', {
                completed: overallProgress.completedItems,
                total: overallProgress.totalItems,
              })
            )}
          </div>
        </div>
      </div>
    </section>

    <h2 style="margin-bottom: 1rem;">${escapeHtml(t('student.course.meetingsHeading', { count: meetingList.length }))}</h2>

    ${
      meetingList.length === 0
        ? renderEmptyState(
            t('student.course.emptyMeetingsTitle'),
            t('student.course.emptyMeetingsDesc')
          )
        : `
      <div class="grid-2 animate-slide-up">
        ${meetingList
          .map((meeting, idx) => {
            const isLocked = meeting.is_locked === true;
            const mTopics = topics.filter((tItem) => tItem.meeting_id === meeting.id);
            const mTopicIds = new Set(mTopics.map((tItem) => tItem.id));
            const mQuizzes = quizzes.filter((q) => mTopicIds.has(q.topic_id));
            const mProgress = computeLearningProgress({
              topics: mTopics,
              quizzes: mQuizzes,
              attempts,
              completedTopicIds,
            });

            if (isLocked) {
              return `
                <article class="card meeting-card-locked" style="display: flex; flex-direction: column; gap: 0.75rem;">
                  <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 0.5rem;">
                    <span class="badge badge-neutral">${escapeHtml(t('student.course.meetingBadge', { num: idx + 1 }))}</span>
                    <span class="badge badge-warning" style="display: inline-flex; align-items: center; gap: 0.3rem;">
                      <span style="width: 13px; height: 13px; display: inline-flex;">${ICONS.lock}</span>
                      ${escapeHtml(t('common.locked'))}
                    </span>
                  </div>
                  <h3>${escapeHtml(meeting.title)}</h3>
                  <p class="text-sm text-muted" style="flex: 1;">
                    ${escapeHtml(meeting.description || t('student.course.lockedDesc'))}
                  </p>
                  <div class="text-xs text-muted">
                    ${escapeHtml(t('student.course.lockedShort'))}
                  </div>
                  <button type="button" class="btn btn-secondary btn-block" disabled>
                    ${escapeHtml(t('common.locked'))}
                  </button>
                </article>
              `;
            }

            return `
              <article class="card" style="display: flex; flex-direction: column; gap: 0.75rem;">
                <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 0.5rem;">
                  <span class="badge badge-primary">${escapeHtml(t('student.course.meetingBadge', { num: idx + 1 }))}</span>
                  ${
                    mProgress.totalItems > 0 && mProgress.percentage === 100
                      ? `<span class="badge badge-success">${escapeHtml(t('common.done'))}</span>`
                      : ''
                  }
                </div>
                <h3>${escapeHtml(meeting.title)}</h3>
                <p class="text-sm text-secondary" style="flex: 1;">
                  ${escapeHtml(meeting.description || t('student.course.defaultMeetingDesc'))}
                </p>
                <div>
                  <div style="display: flex; justify-content: space-between; font-size: 0.8125rem; margin-bottom: 0.35rem;">
                    <span class="text-secondary">${escapeHtml(t('student.course.topicQuizCount', { topics: mTopics.length, quizzes: mQuizzes.length }))}</span>
                    <strong>${mProgress.percentage}%</strong>
                  </div>
                  <div class="progress-track">
                    <div class="progress-fill" style="width: ${mProgress.percentage}%;"></div>
                  </div>
                </div>
                <div style="display: flex; flex-direction: column; gap: 0.45rem;">
                  <a
                    class="btn btn-primary btn-block"
                    href="./meeting.html?courseId=${encodeURIComponent(course.id)}&meetingId=${encodeURIComponent(meeting.id)}"
                  >
                    ${escapeHtml(t('student.course.openMeeting'))}
                  </a>
                  ${
                    mProgress.totalItems > 0 && mProgress.percentage === 100
                      ? `<button type="button" class="btn btn-secondary btn-block btn-sm" data-open-meeting-report="${meeting.id}">${escapeHtml(t('report.openReportBtn'))}</button>`
                      : ''
                  }
                </div>
              </article>
            `;
          })
          .join('')}
      </div>
    `
    }
  `;

  rootEl.querySelectorAll('[data-open-meeting-report]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const m = meetingList.find((item) => item.id === btn.dataset.openMeetingReport);
      if (!m || !viewState.ctx) return;
      const mTopics = topics.filter((tItem) => tItem.meeting_id === m.id);
      const mTopicIds = new Set(mTopics.map((tItem) => tItem.id));
      const mQuizzes = quizzes.filter((q) => mTopicIds.has(q.topic_id));
      openMeetingReportModal({
        supabase: viewState.ctx.supabase,
        student: viewState.ctx.profile,
        course,
        meeting: m,
        topics: mTopics,
        quizzes: mQuizzes,
        attempts,
        completedTopicIds,
        viewerRole: 'student',
      });
    });
  });
}

async function init() {
  const ctx = await requireAuth({ role: 'student', basePath: BASE_PATH });
  if (!ctx) return;

  renderShell({
    basePath: BASE_PATH,
    role: 'student',
    activeNav: 'dashboard',
    profile: ctx.profile,
  });

  onLanguageChange(() => {
    renderCourseView();
  });

  const alertEl = document.getElementById('page-alert');
  const rootEl = document.getElementById('course-meetings-root');

  if (ctx.notConfigured) {
    viewState = { notConfigured: true };
    renderCourseView();
    return;
  }

  const params = new URLSearchParams(window.location.search);
  const courseId = params.get('courseId');

  if (!courseId) {
    viewState = { missingCourseId: true };
    renderCourseView();
    return;
  }

  rootEl.innerHTML = renderLoadingState(t('student.course.loading'));

  try {
    const { supabase, profile } = ctx;

    const { data: course, error: cErr } = await supabase
      .from('courses')
      .select('id, title, description, level')
      .eq('id', courseId)
      .maybeSingle();

    if (cErr) throw cErr;
    if (!course) {
      viewState = { course: null };
      renderCourseView();
      return;
    }

    const { data: meetings, error: mErr } = await supabase
      .from('meetings')
      .select('id, course_id, title, description, order_index, is_locked')
      .eq('course_id', courseId)
      .order('order_index', { ascending: true });

    if (mErr) throw mErr;
    const meetingList = meetings ?? [];

    const meetingIds = meetingList.map((m) => m.id);
    let topics = [];
    if (meetingIds.length > 0) {
      const { data: tData, error: tErr } = await supabase
        .from('topics')
        .select('id, meeting_id, title, description, order_index')
        .in('meeting_id', meetingIds)
        .order('order_index', { ascending: true });
      if (tErr) throw tErr;
      topics = tData ?? [];
    }

    const topicIds = topics.map((tItem) => tItem.id);
    let quizzes = [];
    if (topicIds.length > 0) {
      const { data: qData, error: qErr } = await supabase
        .from('quizzes')
        .select('id, topic_id, title, passing_score, order_index')
        .in('topic_id', topicIds)
        .order('order_index', { ascending: true });
      if (qErr) throw qErr;
      quizzes = qData ?? [];
    }

    const [{ data: attempts, error: aErr }, { data: completions, error: compErr }] = await Promise.all([
      supabase
        .from('quiz_attempts')
        .select('id, quiz_id, score, correct_count, total_questions, passed, submitted_at')
        .eq('student_id', profile.id)
        .order('submitted_at', { ascending: false }),
      supabase
        .from('topic_completions')
        .select('topic_id')
        .eq('student_id', profile.id),
    ]);
    if (aErr) throw aErr;
    if (compErr) throw compErr;

    viewState = {
      ctx,
      course,
      meetingList,
      topics,
      quizzes,
      attempts: attempts ?? [],
      completedTopicIds: new Set((completions ?? []).map((c) => c.topic_id)),
    };
    renderCourseView();
  } catch (err) {
    alertEl.innerHTML = renderAlert(err?.message || t('student.course.loadError'), 'error');
    rootEl.innerHTML = '';
  }
}

init();
