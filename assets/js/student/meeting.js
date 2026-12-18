import { requireAuth } from '../auth.js';
import { bindAntiCopyGuards, renderRichContent } from '../content-renderer.js';
import { onLanguageChange, t } from '../i18n.js';
import { bindLightbox } from '../lightbox.js';
import { openMeetingReportModal } from '../meeting-report-modal.js';
import { createSignedMaterialUrl } from '../supabase-client.js';
import {
  ICONS,
  renderAlert,
  renderConfigWarningBanner,
  renderEmptyState,
  renderLoadingState,
  renderShell,
  showToast,
} from '../ui.js';
import {
  buildCourseSequence,
  computeLearningProgress,
  escapeHtml,
  parseVideoEmbed,
} from '../utils.js';
import { renderQuizRunner, renderReviewScreen } from './quiz-runner.js';

const BASE_PATH = '../..';

let ctx = null;
let courseId = null;
let meetingId = null;
let state = {
  course: null,
  meeting: null,
  topics: [],
  blocks: [],
  quizzes: [],
  attempts: [],
  completedTopicIds: new Set(),
  selectedTopicId: null,
  activeQuizId: null,
};

function isRenderableStudentBlock(block) {
  if (block.block_type === 'text') return true;
  if (block.block_type === 'image' || block.block_type === 'pdf') {
    return Boolean(block.storage_path);
  }
  if (block.block_type === 'image_compare') {
    return Boolean(block.storage_path) && Boolean(block.secondary_storage_path);
  }
  if (block.block_type === 'video') {
    return Boolean(block.external_url) || Boolean(block.storage_path);
  }
  return false;
}

async function loadMeetingData(preserveSelection = false) {
  const rootEl = document.getElementById('meeting-workspace-root');
  const alertEl = document.getElementById('page-alert');
  alertEl.innerHTML = '';

  if (!preserveSelection) {
    rootEl.innerHTML = renderLoadingState(t('student.meeting.loading'));
  }

  try {
    const { supabase, profile } = ctx;

    const [{ data: course, error: cErr }, { data: meeting, error: mErr }] = await Promise.all([
      supabase
        .from('courses')
        .select('id, title, description, level')
        .eq('id', courseId)
        .maybeSingle(),
      supabase
        .from('meetings')
        .select('id, course_id, title, description, order_index, is_locked')
        .eq('id', meetingId)
        .eq('course_id', courseId)
        .maybeSingle(),
    ]);

    if (cErr) throw cErr;
    if (mErr) throw mErr;

    if (!course || !meeting) {
      state.course = null;
      state.meeting = null;
      renderNotFoundState();
      return;
    }

    state.course = course;
    state.meeting = meeting;
    renderBreadcrumb();

    if (meeting.is_locked) {
      renderLockedState();
      return;
    }

    const { data: topics, error: tErr } = await supabase
      .from('topics')
      .select('*')
      .eq('meeting_id', meetingId)
      .order('order_index', { ascending: true });
    if (tErr) throw tErr;
    state.topics = topics ?? [];

    const topicIds = state.topics.map((t) => t.id);
    if (topicIds.length > 0) {
      const [blocksRes, quizzesRes, completionsRes] = await Promise.all([
        supabase
          .from('content_blocks')
          .select('*')
          .in('topic_id', topicIds)
          .order('order_index', { ascending: true }),
        supabase
          .from('quizzes')
          .select('*')
          .in('topic_id', topicIds)
          .order('order_index', { ascending: true }),
        supabase
          .from('topic_completions')
          .select('topic_id')
          .eq('student_id', profile.id)
          .in('topic_id', topicIds),
      ]);
      if (blocksRes.error) throw blocksRes.error;
      if (quizzesRes.error) throw quizzesRes.error;
      if (completionsRes.error) throw completionsRes.error;

      state.blocks = blocksRes.data ?? [];
      state.quizzes = quizzesRes.data ?? [];
      state.completedTopicIds = new Set((completionsRes.data ?? []).map((c) => c.topic_id));
    } else {
      state.blocks = [];
      state.quizzes = [];
      state.completedTopicIds = new Set();
    }

    const quizIds = state.quizzes.map((q) => q.id);
    if (quizIds.length > 0) {
      const { data: attempts, error: aErr } = await supabase
        .from('quiz_attempts')
        .select('id, quiz_id, score, correct_count, total_questions, passed, submitted_at')
        .eq('student_id', profile.id)
        .in('quiz_id', quizIds)
        .order('submitted_at', { ascending: false });
      if (aErr) throw aErr;
      state.attempts = attempts ?? [];
    } else {
      state.attempts = [];
    }

    if (!state.selectedTopicId || !state.topics.some((t) => t.id === state.selectedTopicId)) {
      state.selectedTopicId = state.topics[0]?.id ?? null;
    }

    if (!preserveSelection) {
      renderWorkspace();
    } else {
      renderLeftStepper();
    }
  } catch (err) {
    alertEl.innerHTML = renderAlert(err?.message || t('student.meeting.loadError'), 'error');
    if (!preserveSelection) rootEl.innerHTML = '';
  }
}

function getCurrentMeetingProgress() {
  return computeLearningProgress({
    topics: state.topics,
    quizzes: state.quizzes,
    attempts: state.attempts,
    completedTopicIds: state.completedTopicIds,
  });
}

function isCurrentMeetingComplete() {
  const p = getCurrentMeetingProgress();
  return p.totalItems > 0 && p.percentage === 100;
}

async function openCurrentMeetingReport() {
  if (!ctx?.supabase || !state.course || !state.meeting) return;
  await openMeetingReportModal({
    supabase: ctx.supabase,
    student: ctx.profile,
    course: state.course,
    meeting: state.meeting,
    topics: state.topics,
    quizzes: state.quizzes,
    attempts: state.attempts,
    completedTopicIds: state.completedTopicIds,
    viewerRole: 'student',
  });
}

function renderNotFoundState() {
  const rootEl = document.getElementById('meeting-workspace-root');
  if (!rootEl) return;
  rootEl.innerHTML = renderEmptyState(
    t('student.meeting.notFoundTitle'),
    t('student.meeting.notFoundDesc'),
    `<a class="btn btn-primary" href="./dashboard.html">${escapeHtml(t('student.course.backToMyCourses'))}</a>`
  );
}

function renderLockedState() {
  const rootEl = document.getElementById('meeting-workspace-root');
  if (!rootEl || !state.course || !state.meeting) return;
  rootEl.innerHTML = `
    <div class="card animate-slide-up" style="max-width: 560px; margin: 2rem auto; text-align: center; padding: 2rem;">
      <div style="width: 48px; height: 48px; margin: 0 auto 1rem; border-radius: 50%; background: var(--color-warning-bg); color: var(--color-warning); display: flex; align-items: center; justify-content: center;">
        <span style="width: 24px; height: 24px; display: inline-flex;">${ICONS.lock}</span>
      </div>
      <h2 style="margin-bottom: 0.4rem;">${escapeHtml(t('student.meeting.lockedTitle'))}</h2>
      <p class="text-secondary" style="margin-bottom: 1.25rem;">
        ${t('student.meeting.lockedDesc', { title: escapeHtml(state.meeting.title) })}
      </p>
      <a class="btn btn-primary" href="./course.html?courseId=${encodeURIComponent(state.course.id)}">
        ${escapeHtml(t('student.meeting.backToList'))}
      </a>
    </div>
  `;
}

function renderBreadcrumb() {
  const bcEl = document.getElementById('meeting-breadcrumb');
  if (!bcEl || !state.course || !state.meeting) return;

  bcEl.innerHTML = `
    <nav class="breadcrumb-bar" aria-label="Breadcrumb">
      <a href="./dashboard.html">${escapeHtml(t('nav.student.dashboard'))}</a>
      <span>»</span>
      <a href="./course.html?courseId=${encodeURIComponent(state.course.id)}">${escapeHtml(state.course.title)}</a>
      <span>»</span>
      <span class="breadcrumb-current">${escapeHtml(state.meeting.title)}</span>
    </nav>
  `;
}

function renderWorkspace() {
  const rootEl = document.getElementById('meeting-workspace-root');

  if (state.topics.length === 0) {
    rootEl.innerHTML = renderEmptyState(
      t('student.meeting.emptyTopicsTitle'),
      t('student.meeting.emptyTopicsDesc'),
      `<a class="btn btn-primary" href="./course.html?courseId=${encodeURIComponent(state.course.id)}">${escapeHtml(t('student.meeting.backToList'))}</a>`
    );
    return;
  }

  rootEl.innerHTML = `
    <div class="course-workspace">
      <aside class="course-sidebar-col" id="meeting-stepper-col"></aside>
      <section class="reader-panel-framed" id="meeting-reader-framed"></section>
    </div>
  `;

  renderLeftStepper();
  renderReader();
}

function renderLeftStepper() {
  const col = document.getElementById('meeting-stepper-col');
  if (!col) return;

  const progress = computeLearningProgress({
    topics: state.topics,
    quizzes: state.quizzes,
    attempts: state.attempts,
    completedTopicIds: state.completedTopicIds,
  });

  col.innerHTML = `
    <div class="lesson-info-card">
      <div class="lesson-info-icon">${ICONS.book}</div>
      <div style="min-width: 0; flex: 1;">
        <div style="font-weight: 700; font-size: 0.95rem; line-height: 1.3;">
          ${escapeHtml(state.meeting.title)}
        </div>
        <div class="text-xs text-muted" style="margin-top: 0.2rem;">
          ${escapeHtml(state.course.title)} • ${escapeHtml(
            t('student.meeting.stepperDone', {
              completed: progress.completedItems,
              total: progress.totalItems,
            })
          )}
        </div>
        <div class="progress-track" style="margin-top: 0.45rem; height: 7px;">
          <div class="progress-fill" style="width: ${progress.percentage}%;"></div>
        </div>
      </div>
    </div>

    <div class="curriculum-panel">
      <div class="curriculum-header">
        <strong class="text-sm">${escapeHtml(t('student.meeting.topicContent'))}</strong>
      </div>
      <div class="stepper-list">
        ${state.topics
          .map((topic) => {
            const tQuizzes = state.quizzes.filter((q) => q.topic_id === topic.id);
            const isTopicDone = state.completedTopicIds.has(topic.id);
            const isTopicSelected = topic.id === state.selectedTopicId && !state.activeQuizId;

            return `
              <button
                type="button"
                class="stepper-item ${isTopicSelected ? 'active' : ''}"
                data-open-topic="${topic.id}"
              >
                <span class="stepper-node ${isTopicDone ? 'done' : isTopicSelected ? 'current' : ''}">
                  ${isTopicDone ? ICONS.check : ''}
                </span>
                <span class="stepper-label">${escapeHtml(topic.title)}</span>
              </button>
              ${tQuizzes
                .map((qz) => {
                  const qDetail = progress.detailsByQuizId[qz.id];
                  const isQDone = Boolean(qDetail?.passed);
                  const isQActive = state.activeQuizId === qz.id;
                  return `
                    <button
                      type="button"
                      class="stepper-item stepper-subitem ${isQActive ? 'active' : ''}"
                      data-open-quiz="${qz.id}"
                      data-topic-id="${topic.id}"
                    >
                      <span class="stepper-node ${isQDone ? 'done' : isQActive ? 'current' : ''}">
                        ${isQDone ? ICONS.check : ''}
                      </span>
                      <span class="stepper-label">${escapeHtml(t('common.quizPrefix'))}: ${escapeHtml(qz.title)}</span>
                    </button>
                  `;
                })
                .join('')}
            `;
          })
          .join('')}
      </div>
    </div>

    ${
      progress.totalItems > 0 && progress.percentage === 100
        ? `
      <div class="report-stepper-cta animate-slide-up">
        <div style="font-weight: 700; font-size: 0.9rem; color: var(--color-primary-active);">
          🎉 ${escapeHtml(t('report.stepperReadyTitle'))}
        </div>
        <div class="text-xs text-secondary">
          ${escapeHtml(t('report.stepperReadyDesc'))}
        </div>
        <button type="button" class="btn btn-primary btn-sm btn-block" id="stepper-open-report-btn">
          ${escapeHtml(t('report.openReportBtn'))}
        </button>
      </div>
    `
        : ''
    }
  `;

  document.getElementById('stepper-open-report-btn')?.addEventListener('click', () => {
    openCurrentMeetingReport();
  });

  col.querySelectorAll('[data-open-topic]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedTopicId = btn.dataset.openTopic;
      state.activeQuizId = null;
      renderLeftStepper();
      renderReader();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });

  col.querySelectorAll('[data-open-quiz]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedTopicId = btn.dataset.topicId;
      state.activeQuizId = btn.dataset.openQuiz;
      renderLeftStepper();
      renderReader();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });
}

async function renderReader() {
  const framedEl = document.getElementById('meeting-reader-framed');
  if (!framedEl) return;

  const sequence = buildCourseSequence([state.meeting], state.topics, state.quizzes);
  const currentStepIdx = sequence.findIndex((item) =>
    state.activeQuizId
      ? item.kind === 'quiz' && item.quizId === state.activeQuizId
      : item.kind === 'topic' && item.topicId === state.selectedTopicId
  );
  const prevStep = currentStepIdx > 0 ? sequence[currentStepIdx - 1] : null;
  const nextStep =
    currentStepIdx >= 0 && currentStepIdx < sequence.length - 1 ? sequence[currentStepIdx + 1] : null;

  const navigateToStep = (step) => {
    if (!step) return;
    state.selectedTopicId = step.topicId;
    state.activeQuizId = step.kind === 'quiz' ? step.quizId : null;
    renderLeftStepper();
    renderReader();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  if (state.activeQuizId) {
    const quiz = state.quizzes.find((q) => q.id === state.activeQuizId);
    if (quiz) {
      framedEl.innerHTML = `
        <div class="reader-card-header">
          <h2>${escapeHtml(t('common.quizPrefix'))}: ${escapeHtml(quiz.title)}</h2>
        </div>
        <div class="reader-panel-body" id="meeting-reader-body"></div>
      `;
      const bodyEl = document.getElementById('meeting-reader-body');
      await renderQuizRunner({
        container: bodyEl,
        supabase: ctx.supabase,
        quiz,
        attempts: state.attempts,
        prevStep,
        nextStep: nextStep
          ? { label: nextStep.label, onNext: () => navigateToStep(nextStep) }
          : null,
        onNavigateStep: navigateToStep,
        onBackToTopic: () => {
          state.activeQuizId = null;
          renderLeftStepper();
          renderReader();
        },
        onAttemptSaved: async () => {
          const wasComplete = isCurrentMeetingComplete();
          await loadMeetingData(true);
          if (!wasComplete && isCurrentMeetingComplete()) {
            showToast(t('report.completedToast'), 'success');
            setTimeout(() => {
              openCurrentMeetingReport();
            }, 350);
          }
        },
      });
      return;
    }
  }

  const topic = state.topics.find((t) => t.id === state.selectedTopicId);
  if (!topic) {
    framedEl.innerHTML = `
      <div class="reader-panel-body">
        ${renderEmptyState(t('student.meeting.selectTopicTitle'), t('student.meeting.selectTopicDesc'))}
      </div>
    `;
    return;
  }

  const visibleBlocks = state.blocks
    .filter((b) => b.topic_id === topic.id)
    .filter(isRenderableStudentBlock);
  const tQuizzes = state.quizzes.filter((q) => q.topic_id === topic.id);
  const progress = computeLearningProgress({
    topics: [topic],
    quizzes: tQuizzes,
    attempts: state.attempts,
    completedTopicIds: state.completedTopicIds,
  });
  const isTopicCompleted = state.completedTopicIds.has(topic.id);

  framedEl.innerHTML = `
    <div class="reader-card-header">
      <h2>${escapeHtml(topic.title)}</h2>
    </div>
    <div class="reader-panel-body">
      <div class="reader-inner animate-slide-up" id="topic-reader-inner">
        ${
          topic.description
            ? `<p class="text-secondary" style="margin-bottom: 1.25rem; font-size: 1rem;">${escapeHtml(topic.description)}</p>`
            : ''
        }

        <div id="topic-materials-body">
          ${
            visibleBlocks.length === 0
              ? renderEmptyState(t('student.meeting.emptyBlocksTitle'), t('student.meeting.emptyBlocksDesc'))
              : visibleBlocks
                  .map(
                    (block) => `
                    <section class="content-block-card" data-block-id="${block.id}">
                      ${block.title ? `<h3 class="content-block-title">${escapeHtml(block.title)}</h3>` : ''}
                      <div id="block-media-${block.id}">
                        ${
                          block.block_type === 'text'
                            ? renderRichContent(block.text_content, {
                                allowCopy: false,
                                basePath: BASE_PATH,
                              })
                            : renderLoadingState(t('common.preparing'))
                        }
                      </div>
                    </section>
                  `
                  )
                  .join('')
          }
        </div>

        <div class="topic-completion-bar">
          <div class="text-sm text-secondary">
            ${escapeHtml(
              isTopicCompleted
                ? t('student.meeting.completedText')
                : t('student.meeting.notCompletedText')
            )}
          </div>
          <button
            type="button"
            class="btn ${isTopicCompleted ? 'btn-secondary' : 'btn-primary'}"
            id="toggle-topic-complete-btn"
          >
            ${
              isTopicCompleted
                ? `${ICONS.check} <span>${escapeHtml(t('student.meeting.completedBtn'))}</span>`
                : `${ICONS.check} <span>${escapeHtml(t('student.meeting.markCompleteBtn'))}</span>`
            }
          </button>
        </div>

        ${
          tQuizzes.length > 0
            ? `
          <div style="margin-top: 1.25rem;">
            ${tQuizzes
              .map((qz) => {
                const detail = progress.detailsByQuizId[qz.id];
                const latestAttempt = state.attempts.find((a) => a.quiz_id === qz.id);
                return `
                  <div class="quiz-intro-banner" style="margin-bottom: 1rem; padding: 1.25rem 1.5rem;">
                    <div style="flex: 1;">
                      <div class="inline-actions" style="margin-bottom: 0.35rem;">
                        <strong style="font-size: 1.05rem;">${escapeHtml(t('common.quizPrefix'))}: ${escapeHtml(qz.title)}</strong>
                        ${
                          detail.passed
                            ? `<span class="badge badge-success">${escapeHtml(t('common.passed'))}</span>`
                            : detail.attemptsCount > 0
                              ? `<span class="badge badge-warning">${escapeHtml(t('common.notPassed'))}</span>`
                              : `<span class="badge badge-primary">${escapeHtml(t('student.meeting.readyToDo'))}</span>`
                        }
                      </div>
                      <div class="text-sm text-secondary" style="margin-bottom: 0.875rem;">
                        ${escapeHtml(t('student.meeting.passingScoreLabel', { score: detail.passingScore }))}
                        ${
                          detail.bestScore !== null
                            ? ` • ${escapeHtml(t('student.meeting.bestScoreLabel', { score: detail.bestScore }))}`
                            : ''
                        }
                      </div>
                      <div class="inline-actions">
                        <button type="button" class="btn btn-primary btn-sm" data-start-quiz="${qz.id}">
                          ${escapeHtml(detail.attemptsCount > 0 ? t('student.meeting.retryQuiz') : t('student.meeting.startQuiz'))}
                        </button>
                        ${
                          latestAttempt
                            ? `<button type="button" class="btn btn-secondary btn-sm" data-review-attempt="${latestAttempt.id}" data-quiz-id="${qz.id}">${escapeHtml(t('student.meeting.viewReview'))}</button>`
                            : ''
                        }
                      </div>
                    </div>
                  </div>
                `;
              })
              .join('')}
          </div>
        `
            : ''
        }

        ${
          isCurrentMeetingComplete()
            ? `
          <div class="report-reader-banner animate-slide-up">
            <div style="flex: 1; min-width: 220px;">
              <div style="font-weight: 700; font-size: 1rem; color: var(--color-primary-active);">
                🎉 ${escapeHtml(t('report.readerBannerTitle'))}
              </div>
              <div class="text-sm text-secondary" style="margin-top: 0.2rem;">
                ${escapeHtml(t('report.readerBannerDesc'))}
              </div>
            </div>
            <button type="button" class="btn btn-primary" id="reader-open-report-btn">
              ${escapeHtml(t('report.openReportBtn'))}
            </button>
          </div>
        `
            : ''
        }

        <div class="quiz-bottom-bar" style="margin-top: 1.5rem; border-top: 0; padding-top: 0;">
          <div>
            ${
              prevStep
                ? `<button type="button" class="btn btn-secondary" id="step-prev-btn">← ${escapeHtml(prevStep.label)}</button>`
                : ''
            }
          </div>
          <div>
            ${
              nextStep
                ? `<button type="button" class="btn btn-primary" id="step-next-btn">${escapeHtml(nextStep.label)} →</button>`
                : ''
            }
          </div>
        </div>
      </div>
    </div>
  `;

  const readerInner = document.getElementById('topic-reader-inner');
  bindAntiCopyGuards(readerInner);

  document.getElementById('toggle-topic-complete-btn')?.addEventListener('click', async () => {
    await toggleTopicCompletion(topic.id);
  });

  document.getElementById('reader-open-report-btn')?.addEventListener('click', () => {
    openCurrentMeetingReport();
  });

  document.getElementById('step-prev-btn')?.addEventListener('click', () => navigateToStep(prevStep));
  document.getElementById('step-next-btn')?.addEventListener('click', () => navigateToStep(nextStep));

  framedEl.querySelectorAll('[data-start-quiz]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activeQuizId = btn.dataset.startQuiz;
      renderLeftStepper();
      renderReader();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });

  framedEl.querySelectorAll('[data-review-attempt]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const quiz = state.quizzes.find((q) => q.id === btn.dataset.quizId);
      if (!quiz) return;
      const bodyEl = framedEl.querySelector('.reader-panel-body');
      bodyEl.innerHTML = renderLoadingState(t('student.meeting.loadingReview'));
      const { data, error } = await ctx.supabase.rpc('get_attempt_review', {
        p_attempt_id: btn.dataset.reviewAttempt,
      });
      if (error) {
        bodyEl.innerHTML = renderAlert(error.message || t('student.meeting.loadReviewError'), 'error');
        return;
      }
      renderReviewScreen({
        container: bodyEl,
        quiz,
        attempt: data.attempt,
        items: data.items,
        nextStep: nextStep
          ? { label: nextStep.label, onNext: () => navigateToStep(nextStep) }
          : null,
        onNavigateStep: navigateToStep,
        onRetry: () => {
          state.activeQuizId = quiz.id;
          renderLeftStepper();
          renderReader();
        },
        onBackToOverview: () => {
          state.activeQuizId = null;
          renderLeftStepper();
          renderReader();
        },
      });
    });
  });

  for (const block of visibleBlocks) {
    if (block.block_type === 'text') continue;
    hydrateMediaBlock(block);
  }
}

async function toggleTopicCompletion(topicId) {
  const btn = document.getElementById('toggle-topic-complete-btn');
  if (!btn) return;

  const wasComplete = isCurrentMeetingComplete();
  const currentlyDone = state.completedTopicIds.has(topicId);
  btn.disabled = true;

  try {
    const { supabase, profile } = ctx;
    if (currentlyDone) {
      const { error } = await supabase
        .from('topic_completions')
        .delete()
        .eq('student_id', profile.id)
        .eq('topic_id', topicId);
      if (error) throw error;
      state.completedTopicIds.delete(topicId);
      showToast(t('student.meeting.unmarkedToast'), 'default');
    } else {
      const { error } = await supabase
        .from('topic_completions')
        .upsert(
          { student_id: profile.id, topic_id: topicId },
          { onConflict: 'student_id,topic_id' }
        );
      if (error) throw error;
      state.completedTopicIds.add(topicId);
      showToast(t('student.meeting.markedToast'), 'success');
    }

    renderLeftStepper();
    await renderReader();

    if (!wasComplete && isCurrentMeetingComplete()) {
      showToast(t('report.completedToast'), 'success');
      await openCurrentMeetingReport();
    }
  } catch (err) {
    showToast(err?.message || t('student.meeting.markError'), 'error');
    btn.disabled = false;
  }
}

async function hydrateMediaBlock(block) {
  const target = document.getElementById(`block-media-${block.id}`);
  if (!target) return;

  try {
    if (block.block_type === 'video' && block.external_url) {
      const parsed = parseVideoEmbed(block.external_url);
      if (parsed?.mode === 'embed') {
        target.innerHTML = `
          <div class="video-frame-wrap">
            <iframe
              src="${escapeHtml(parsed.embedUrl)}"
              title="${escapeHtml(block.title || t('student.meeting.videoTitleFallback'))}"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowfullscreen
            ></iframe>
          </div>
        `;
        return;
      }
      if (parsed?.originalUrl) {
        target.innerHTML = `
          <a class="btn btn-secondary" href="${escapeHtml(parsed.originalUrl)}" target="_blank" rel="noopener noreferrer">
            ${escapeHtml(t('student.meeting.openVideoTab'))}
          </a>
        `;
        return;
      }
    }

    if (block.block_type === 'image_compare') {
      const [beforeUrl, afterUrl] = await Promise.all([
        createSignedMaterialUrl(block.storage_path, 3600),
        createSignedMaterialUrl(block.secondary_storage_path, 3600),
      ]);

      if (!beforeUrl || !afterUrl) {
        target.closest('.content-block-card')?.classList.add('hidden');
        return;
      }

      const beforeLabel = block.meta?.before_label || t('common.before');
      const afterLabel = block.meta?.after_label || t('common.after');

      target.innerHTML = `
        <div class="image-compare-grid">
          <div class="image-compare-item">
            <img src="${escapeHtml(beforeUrl)}" alt="${escapeHtml(beforeLabel)}" data-lightbox data-caption="${escapeHtml(beforeLabel)}" loading="lazy" />
            <div class="image-compare-label">${escapeHtml(beforeLabel)}</div>
          </div>
          <div class="image-compare-arrow" aria-hidden="true">→</div>
          <div class="image-compare-item">
            <img src="${escapeHtml(afterUrl)}" alt="${escapeHtml(afterLabel)}" data-lightbox data-caption="${escapeHtml(afterLabel)}" loading="lazy" />
            <div class="image-compare-label">${escapeHtml(afterLabel)}</div>
          </div>
        </div>
      `;
      bindLightbox(target);
      return;
    }

    if (!block.storage_path) {
      target.closest('.content-block-card')?.classList.add('hidden');
      return;
    }

    const signedUrl = await createSignedMaterialUrl(block.storage_path, 3600);
    if (!signedUrl) {
      target.closest('.content-block-card')?.classList.add('hidden');
      return;
    }

    if (block.block_type === 'image') {
      const caption = block.meta?.caption || block.title || '';
      target.innerHTML = `
        <figure class="image-figure">
          <img
            src="${escapeHtml(signedUrl)}"
            alt="${escapeHtml(block.title || t('lightbox.defaultAlt'))}"
            data-lightbox
            data-caption="${escapeHtml(caption)}"
            loading="lazy"
          />
          ${caption && caption !== block.title ? `<figcaption class="text-xs text-muted" style="margin-top: 0.45rem;">${escapeHtml(caption)}</figcaption>` : ''}
        </figure>
      `;
      bindLightbox(target);
    } else if (block.block_type === 'pdf') {
      target.innerHTML = `
        <div style="margin-bottom: 0.625rem;">
          <a class="btn btn-secondary btn-sm" href="${escapeHtml(signedUrl)}" target="_blank" rel="noopener noreferrer">
            ${escapeHtml(t('student.meeting.openPdfTab'))}
          </a>
        </div>
        <iframe class="pdf-frame" src="${escapeHtml(signedUrl)}" title="${escapeHtml(block.title || t('student.meeting.pdfTitleFallback'))}"></iframe>
      `;
    } else if (block.block_type === 'video') {
      target.innerHTML = `
        <div class="video-frame-wrap">
          <video controls preload="metadata" src="${escapeHtml(signedUrl)}"></video>
        </div>
      `;
    }
  } catch (err) {
    target.innerHTML = renderAlert(err?.message || t('student.meeting.mediaLoadError'), 'error');
  }
}

async function init() {
  ctx = await requireAuth({ role: 'student', basePath: BASE_PATH });
  if (!ctx) return;

  renderShell({
    basePath: BASE_PATH,
    role: 'student',
    activeNav: 'dashboard',
    profile: ctx.profile,
    hideSidebar: true,
  });

  const alertEl = document.getElementById('page-alert');
  const rootEl = document.getElementById('meeting-workspace-root');

  onLanguageChange(() => {
    if (ctx.notConfigured) {
      renderConfigWarningBanner(alertEl);
      rootEl.innerHTML = renderEmptyState(
        t('common.configRequiredTitle'),
        t('student.meeting.configDesc')
      );
      return;
    }
    if (!courseId || !meetingId) {
      rootEl.innerHTML = renderEmptyState(
        t('student.meeting.missingTitle'),
        t('student.meeting.missingDesc'),
        `<a class="btn btn-primary" href="./dashboard.html">${escapeHtml(t('student.course.backToCourses'))}</a>`
      );
      return;
    }
    if (!state.course || !state.meeting) {
      renderNotFoundState();
      return;
    }
    renderBreadcrumb();
    if (state.meeting.is_locked) {
      renderLockedState();
      return;
    }
    renderWorkspace();
  });

  if (ctx.notConfigured) {
    renderConfigWarningBanner(alertEl);
    rootEl.innerHTML = renderEmptyState(
      t('common.configRequiredTitle'),
      t('student.meeting.configDesc')
    );
    return;
  }

  const params = new URLSearchParams(window.location.search);
  courseId = params.get('courseId');
  meetingId = params.get('meetingId');

  if (!courseId || !meetingId) {
    rootEl.innerHTML = renderEmptyState(
      t('student.meeting.missingTitle'),
      t('student.meeting.missingDesc'),
      `<a class="btn btn-primary" href="./dashboard.html">${escapeHtml(t('student.course.backToCourses'))}</a>`
    );
    return;
  }

  await loadMeetingData();
}

init();
