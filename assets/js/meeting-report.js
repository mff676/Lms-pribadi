import { getLang, t } from './i18n.js';
import { computeLearningProgress, escapeHtml, formatDateTime } from './utils.js';

const BOT_IMAGE_SRC = '../../assets/images/gamemaker-bot.svg';
const CHECK_ICON_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>';

/**
 * Pick the representative attempt for a quiz (prefers highest score, then latest timestamp).
 */
export function pickRepresentativeAttempt(quizAttempts = []) {
  if (!Array.isArray(quizAttempts) || quizAttempts.length === 0) return null;
  return [...quizAttempts].sort((a, b) => {
    const scoreDiff = Number(b.score ?? 0) - Number(a.score ?? 0);
    if (scoreDiff !== 0) return scoreDiff;
    return new Date(b.submitted_at || 0).getTime() - new Date(a.submitted_at || 0).getTime();
  })[0];
}

/**
 * Build structured, gentle pedagogical report data for a single meeting.
 * Pure & deterministic — safe for both browser and Node unit tests.
 */
export function buildMeetingReportData({
  student = {},
  course = {},
  meeting = {},
  topics = [],
  quizzes = [],
  attempts = [],
  completedTopicIds = new Set(),
  reviewByQuizId = {},
  lang = getLang(),
} = {}) {
  const completedSet =
    completedTopicIds instanceof Set ? completedTopicIds : new Set(completedTopicIds ?? []);

  const sortedTopics = [...(topics ?? [])].sort(
    (a, b) => (a.order_index ?? 0) - (b.order_index ?? 0)
  );
  const topicIds = new Set(sortedTopics.map((tp) => tp.id));
  const meetingQuizzes = [...(quizzes ?? [])]
    .filter((qz) => topicIds.has(qz.topic_id))
    .sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0));

  const progress = computeLearningProgress({
    topics: sortedTopics,
    quizzes: meetingQuizzes,
    attempts,
    completedTopicIds: completedSet,
  });

  const topicDetails = sortedTopics.map((tp) => {
    const tpQuizzes = meetingQuizzes.filter((q) => q.topic_id === tp.id);
    const allTopicQuizzesPassed =
      tpQuizzes.length > 0 &&
      tpQuizzes.every((q) => Boolean(progress.detailsByQuizId[q.id]?.passed));
    const isRead = completedSet.has(tp.id);
    const isDone = tpQuizzes.length > 0 ? allTopicQuizzesPassed || isRead : isRead;

    return {
      id: tp.id,
      title: tp.title,
      description: tp.description || '',
      isRead,
      isDone,
      hasQuiz: tpQuizzes.length > 0,
    };
  });

  const quizDetails = meetingQuizzes.map((qz) => {
    const qzAttempts = (attempts ?? []).filter((a) => a.quiz_id === qz.id);
    const repAttempt = pickRepresentativeAttempt(qzAttempts);
    const detail = progress.detailsByQuizId[qz.id] ?? {
      bestScore: null,
      attemptsCount: 0,
      passed: false,
      passingScore: qz.passing_score ?? 70,
    };
    const review = reviewByQuizId?.[qz.id] ?? null;
    const reviewItems = Array.isArray(review?.items) ? review.items : [];
    const correctItems = reviewItems.filter((item) => item.is_correct);
    const missedItems = reviewItems.filter((item) => !item.is_correct);

    return {
      id: qz.id,
      topicId: qz.topic_id,
      title: qz.title,
      passingScore: detail.passingScore,
      bestScore: detail.bestScore,
      attemptsCount: detail.attemptsCount,
      passed: detail.passed,
      latestSubmittedAt: qzAttempts[0]?.submitted_at || repAttempt?.submitted_at || null,
      correctItems,
      missedItems,
      totalReviewedQuestions: reviewItems.length,
    };
  });

  const attemptedQuizzes = quizDetails.filter((q) => q.bestScore !== null);
  const avgBestScore =
    attemptedQuizzes.length > 0
      ? Math.round(
          attemptedQuizzes.reduce((sum, q) => sum + Number(q.bestScore ?? 0), 0) /
            attemptedQuizzes.length
        )
      : null;
  const totalAttempts = quizDetails.reduce((sum, q) => sum + q.attemptsCount, 0);
  const firstTryPassedCount = quizDetails.filter((q) => q.passed && q.attemptsCount === 1).length;
  const retriedPassedCount = quizDetails.filter((q) => q.passed && q.attemptsCount > 1).length;
  const readTopicsCount = topicDetails.filter((tp) => tp.isRead).length;

  let masteryTier = 'in_progress';
  if (progress.totalItems > 0 && progress.percentage === 100) {
    if (avgBestScore === null || avgBestScore >= 90) {
      masteryTier = 'mastered';
    } else if (avgBestScore >= 75) {
      masteryTier = 'proficient';
    } else {
      masteryTier = 'developing';
    }
  } else if (attemptedQuizzes.length > 0 && avgBestScore !== null && avgBestScore >= 75) {
    masteryTier = 'proficient';
  }

  const strengths = [];
  for (const qz of quizDetails) {
    if (qz.correctItems.length > 0) {
      for (const item of qz.correctItems.slice(0, 3)) {
        strengths.push({
          quizTitle: qz.title,
          questionText: item.question_text,
          explanation: item.explanation || '',
        });
      }
    } else if (qz.passed) {
      strengths.push({
        quizTitle: qz.title,
        questionText: t('report.strengthPassedQuiz', { title: qz.title, score: qz.bestScore }, lang),
        explanation: '',
      });
    }
  }

  const gentleGrowthAreas = [];
  for (const qz of quizDetails) {
    for (const item of qz.missedItems) {
      gentleGrowthAreas.push({
        quizTitle: qz.title,
        questionText: item.question_text,
        explanation: item.explanation || '',
      });
    }
  }

  return {
    lang,
    generatedAt: new Date().toISOString(),
    student: {
      fullName: student?.full_name || '-',
      username: student?.username || '',
    },
    course: {
      id: course?.id || '',
      title: course?.title || '-',
      level: course?.level || 'Beginner',
    },
    meeting: {
      id: meeting?.id || '',
      title: meeting?.title || '-',
      description: meeting?.description || '',
    },
    progress,
    stats: {
      totalTopics: sortedTopics.length,
      readTopicsCount,
      totalQuizzes: quizDetails.length,
      passedQuizzes: progress.passedQuizzes,
      avgBestScore,
      totalAttempts,
      firstTryPassedCount,
      retriedPassedCount,
    },
    masteryTier,
    topicDetails,
    quizDetails,
    strengths,
    gentleGrowthAreas,
  };
}

function buildComprehensionNarrative(report, viewerRole) {
  const { lang, student, meeting, stats, masteryTier, quizDetails } = report;
  const isTeacher = viewerRole === 'teacher';
  const subject = isTeacher ? student.fullName : t('report.youPronoun', {}, lang);

  if (stats.totalQuizzes === 0) {
    if (report.progress.percentage === 100) {
      return t('report.narrative.readOnlyComplete', { subject, meeting: meeting.title }, lang);
    }
    return t(
      'report.narrative.readOnlyPartial',
      {
        subject,
        read: stats.readTopicsCount,
        total: stats.totalTopics,
      },
      lang
    );
  }

  if (stats.passedQuizzes === 0 && stats.totalAttempts === 0) {
    return t('report.narrative.noQuizYet', { subject, count: stats.totalQuizzes }, lang);
  }

  if (masteryTier === 'mastered') {
    if (stats.retriedPassedCount > 0) {
      return t(
        'report.narrative.masteredWithRetry',
        { subject, avg: stats.avgBestScore, retried: stats.retriedPassedCount },
        lang
      );
    }
    return t(
      'report.narrative.masteredFirstTry',
      { subject, avg: stats.avgBestScore, passed: stats.passedQuizzes },
      lang
    );
  }

  if (masteryTier === 'proficient') {
    return t(
      'report.narrative.proficient',
      {
        subject,
        avg: stats.avgBestScore,
        passed: stats.passedQuizzes,
        total: quizDetails.length,
      },
      lang
    );
  }

  if (masteryTier === 'developing') {
    return t(
      'report.narrative.developing',
      {
        subject,
        avg: stats.avgBestScore,
        passed: stats.passedQuizzes,
        total: quizDetails.length,
      },
      lang
    );
  }

  return t(
    'report.narrative.inProgress',
    {
      subject,
      pct: report.progress.percentage,
      passed: stats.passedQuizzes,
      total: quizDetails.length,
    },
    lang
  );
}

function buildGentleEvaluationNarrative(report, viewerRole) {
  const { lang, student, stats, masteryTier, gentleGrowthAreas } = report;
  const isTeacher = viewerRole === 'teacher';
  const subject = isTeacher ? student.fullName : t('report.youPronoun', {}, lang);

  if (gentleGrowthAreas.length > 0) {
    return t(
      'report.gentle.hasReviewPoints',
      { subject, count: gentleGrowthAreas.length },
      lang
    );
  }

  if (stats.retriedPassedCount > 0) {
    return t('report.gentle.praisePersistence', { subject }, lang);
  }

  if (masteryTier === 'mastered') {
    return t('report.gentle.mastered', { subject }, lang);
  }

  if (masteryTier === 'proficient' || masteryTier === 'developing') {
    return t('report.gentle.goodSteady', { subject }, lang);
  }

  return t('report.gentle.keepGoing', { subject }, lang);
}

function getMasteryBadgeMeta(masteryTier, lang) {
  const map = {
    mastered: {
      cls: 'badge-success',
      label: t('report.tier.mastered', {}, lang),
    },
    proficient: {
      cls: 'badge-primary',
      label: t('report.tier.proficient', {}, lang),
    },
    developing: {
      cls: 'badge-warning',
      label: t('report.tier.developing', {}, lang),
    },
    in_progress: {
      cls: 'badge-neutral',
      label: t('report.tier.inProgress', {}, lang),
    },
  };
  return map[masteryTier] || map.in_progress;
}

/**
 * Render HTML for the Meeting Progress Report.
 */
export function renderMeetingReportHtml(report, { viewerRole = 'student' } = {}) {
  const { lang, student, course, meeting, progress, stats, topicDetails, quizDetails, strengths, gentleGrowthAreas } =
    report;
  const tierMeta = getMasteryBadgeMeta(report.masteryTier, lang);
  const comprehensionText = buildComprehensionNarrative(report, viewerRole);
  const gentleEvalText = buildGentleEvaluationNarrative(report, viewerRole);

  return `
    <div class="report-card" id="meeting-report-printable">
      <div class="report-hero">
        <div class="report-hero-main">
          <div class="inline-actions" style="margin-bottom: 0.45rem;">
            <span class="badge badge-primary">${escapeHtml(t('report.badgeTitle', {}, lang))}</span>
            <span class="badge ${tierMeta.cls}">${escapeHtml(tierMeta.label)}</span>
          </div>
          <h2 class="report-title">${escapeHtml(meeting.title)}</h2>
          <div class="text-sm text-secondary" style="margin-top: 0.25rem;">
            ${escapeHtml(course.title)} • <strong>${escapeHtml(student.fullName)}</strong>
            ${student.username ? `<span class="font-mono text-xs text-muted">(${escapeHtml(student.username)})</span>` : ''}
          </div>
          <div class="text-xs text-muted" style="margin-top: 0.25rem;">
            ${escapeHtml(t('report.generatedAt', { date: formatDateTime(report.generatedAt) }, lang))}
          </div>
        </div>
        <img class="report-mascot" src="${BOT_IMAGE_SRC}" alt="GameMaker Buddy" />
      </div>

      <div class="report-metrics-grid">
        <div class="report-metric-box">
          <div class="report-metric-label">${escapeHtml(t('report.metricCompletion', {}, lang))}</div>
          <div class="report-metric-value">${progress.percentage}%</div>
          <div class="text-xs text-muted">${escapeHtml(t('report.metricTargets', { done: progress.completedItems, total: progress.totalItems }, lang))}</div>
        </div>
        <div class="report-metric-box">
          <div class="report-metric-label">${escapeHtml(t('report.metricTopicsRead', {}, lang))}</div>
          <div class="report-metric-value">${stats.readTopicsCount}/${stats.totalTopics}</div>
          <div class="text-xs text-muted">${escapeHtml(t('report.metricTopicsUnit', {}, lang))}</div>
        </div>
        <div class="report-metric-box">
          <div class="report-metric-label">${escapeHtml(t('report.metricQuizAvg', {}, lang))}</div>
          <div class="report-metric-value">${stats.avgBestScore !== null ? stats.avgBestScore : '-'}</div>
          <div class="text-xs text-muted">${escapeHtml(t('report.metricQuizPass', { passed: stats.passedQuizzes, total: stats.totalQuizzes }, lang))}</div>
        </div>
      </div>

      <div class="report-section">
        <h3 class="report-section-title">${escapeHtml(t('report.sectionActivities', {}, lang))}</h3>
        <div class="report-activity-list">
          ${topicDetails
            .map(
              (tp) => `
              <div class="report-activity-item">
                <span class="report-check-pill ${tp.isDone ? 'done' : ''}">
                  ${tp.isDone ? CHECK_ICON_SVG : ''}
                </span>
                <div style="flex: 1; min-width: 0;">
                  <div style="font-weight: 700; font-size: 0.9375rem;">${escapeHtml(tp.title)}</div>
                  ${tp.description ? `<div class="text-xs text-secondary" style="margin-top: 0.15rem;">${escapeHtml(tp.description)}</div>` : ''}
                </div>
                <span class="badge ${tp.isDone ? 'badge-success' : 'badge-neutral'}">
                  ${escapeHtml(tp.isDone ? t('report.statusCompleted', {}, lang) : t('report.statusInProgress', {}, lang))}
                </span>
              </div>
            `
            )
            .join('')}
        </div>
      </div>

      <div class="report-section">
        <h3 class="report-section-title">${escapeHtml(t('report.sectionComprehension', {}, lang))}</h3>
        <p class="report-narrative">${escapeHtml(comprehensionText)}</p>

        ${
          quizDetails.length > 0
            ? `
          <div class="report-quiz-list">
            ${quizDetails
              .map(
                (qz) => `
                <div class="report-quiz-row">
                  <div style="flex: 1; min-width: 180px;">
                    <div style="font-weight: 700; font-size: 0.9rem;">${escapeHtml(qz.title)}</div>
                    <div class="text-xs text-muted">
                      ${escapeHtml(t('report.quizMetaLine', { attempts: qz.attemptsCount, passing: qz.passingScore }, lang))}
                    </div>
                  </div>
                  <div class="inline-actions">
                    <strong style="font-size: 1rem;">${qz.bestScore !== null ? qz.bestScore : '-'}</strong>
                    ${
                      qz.attemptsCount === 0
                        ? `<span class="badge badge-neutral">${escapeHtml(t('teacher.progress.notAttempted', {}, lang))}</span>`
                        : qz.passed
                          ? `<span class="badge badge-success">${escapeHtml(t('common.passed', {}, lang))}</span>`
                          : `<span class="badge badge-warning">${escapeHtml(t('common.notPassed', {}, lang))}</span>`
                    }
                  </div>
                </div>
              `
              )
              .join('')}
          </div>
        `
            : ''
        }

        ${
          strengths.length > 0
            ? `
          <div class="report-subblock">
            <div class="report-subblock-title">${escapeHtml(t('report.strengthsHeading', {}, lang))}</div>
            <ul class="report-bullet-list">
              ${strengths
                .slice(0, 5)
                .map(
                  (st) => `
                  <li>
                    <strong>${escapeHtml(st.questionText)}</strong>
                    ${st.explanation ? `<div class="text-xs text-secondary">${escapeHtml(st.explanation)}</div>` : ''}
                  </li>
                `
                )
                .join('')}
            </ul>
          </div>
        `
            : ''
        }
      </div>

      <div class="report-section">
        <div class="report-gentle-box">
          <div class="report-gentle-title">${escapeHtml(t('report.sectionGentleEval', {}, lang))}</div>
          <p class="report-narrative" style="margin-bottom: ${gentleGrowthAreas.length > 0 ? '0.75rem' : '0'};">
            ${escapeHtml(gentleEvalText)}
          </p>
          ${
            gentleGrowthAreas.length > 0
              ? `
            <div class="report-growth-list">
              ${gentleGrowthAreas
                .slice(0, 4)
                .map(
                  (area) => `
                  <div class="report-growth-item">
                    <div class="text-sm" style="font-weight: 600;">${escapeHtml(area.questionText)}</div>
                    ${
                      area.explanation
                        ? `<div class="text-xs text-secondary" style="margin-top: 0.2rem;">💡 ${escapeHtml(area.explanation)}</div>`
                        : ''
                    }
                  </div>
                `
                )
                .join('')}
            </div>
          `
              : ''
          }
        </div>
      </div>
    </div>
  `;
}

/**
 * Format a warm, parent/WhatsApp-ready plain-text version of the Meeting Progress Report.
 */
export function formatMeetingReportPlainText(report, { viewerRole = 'teacher' } = {}) {
  const { lang, student, course, meeting, progress, stats, topicDetails, quizDetails, gentleGrowthAreas } =
    report;
  const tierMeta = getMasteryBadgeMeta(report.masteryTier, lang);
  const comprehensionText = buildComprehensionNarrative(report, viewerRole);
  const gentleEvalText = buildGentleEvaluationNarrative(report, viewerRole);

  const lines = [
    `📊 *${t('report.badgeTitle', {}, lang)}*`,
    `Course: ${course.title}`,
    `${t('common.meeting', {}, lang)}: ${meeting.title}`,
    `${t('teacher.progress.colStudent', {}, lang)}: ${student.fullName}${student.username ? ` (${student.username})` : ''}`,
    `${t('report.plainTierLabel', {}, lang)}: ${tierMeta.label} (${progress.percentage}%)`,
    '',
    `✅ *${t('report.sectionActivities', {}, lang)}*`,
    ...topicDetails.map(
      (tp) => `- ${tp.isDone ? '✓' : '•'} ${tp.title}${tp.description ? ` — ${tp.description}` : ''}`
    ),
  ];

  if (quizDetails.length > 0) {
    lines.push('');
    lines.push(`📝 *${t('report.plainQuizSummary', {}, lang)}*`);
    for (const qz of quizDetails) {
      const scoreLabel = qz.bestScore !== null ? `${qz.bestScore} (${qz.attemptsCount}x)` : '-';
      lines.push(`- ${qz.title}: ${scoreLabel}`);
    }
    if (stats.avgBestScore !== null) {
      lines.push(`${t('report.metricQuizAvg', {}, lang)}: ${stats.avgBestScore}`);
    }
  }

  lines.push('');
  lines.push(`🧠 *${t('report.sectionComprehension', {}, lang)}*`);
  lines.push(comprehensionText);

  lines.push('');
  lines.push(`🌱 *${t('report.sectionGentleEval', {}, lang)}*`);
  lines.push(gentleEvalText);

  if (gentleGrowthAreas.length > 0) {
    for (const area of gentleGrowthAreas.slice(0, 3)) {
      lines.push(`• ${area.questionText}${area.explanation ? ` (${area.explanation})` : ''}`);
    }
  }

  return lines.join('\n');
}
