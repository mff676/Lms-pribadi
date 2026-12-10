// Pure utility functions (safe for both browser and Node unit tests)
import { getDateLocale, t } from './i18n.js';

export function toInternalEmail(username, domain = 'lms.internal') {
  const clean = String(username ?? '').trim().toLowerCase();
  if (!clean) return '';
  return `${clean}@${domain}`;
}

export function isValidUsername(username) {
  return /^[a-zA-Z0-9_-]{3,32}$/.test(String(username ?? '').trim());
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeFileName(fileName) {
  return String(fileName ?? 'file')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '') || 'file';
}

export function formatDateTime(isoString) {
  if (!isoString) return '-';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '-';
  return new Intl.DateTimeFormat(getDateLocale(), {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function formatInlineMarkdown(escapedText) {
  return escapedText
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
}

/**
 * Render simple educational text/markdown safely without allowing raw HTML/XSS.
 * Supports headings (##, ###), bullet lists (- ), fenced code blocks (```), bold, and inline code.
 */
export function renderRichText(rawText) {
  const text = String(rawText ?? '').replace(/\r\n/g, '\n').trim();
  if (!text) return `<p class="text-muted">${escapeHtml(t('renderer.emptyText'))}</p>`;

  const segments = text.split(/```/);
  const htmlParts = [];

  for (let i = 0; i < segments.length; i += 1) {
    if (i % 2 === 1) {
      // Code block: strip optional language hint on first line (e.g. ```gml)
      const lines = segments[i].split('\n');
      if (lines.length > 1 && /^[a-zA-Z0-9_-]{1,16}$/.test(lines[0].trim())) {
        lines.shift();
      }
      htmlParts.push(`<pre><code>${escapeHtml(lines.join('\n').trim())}</code></pre>`);
      continue;
    }

    const lines = segments[i].split('\n');
    let listItems = [];

    const flushList = () => {
      if (listItems.length > 0) {
        htmlParts.push(`<ul>${listItems.join('')}</ul>`);
        listItems = [];
      }
    };

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) {
        flushList();
        continue;
      }

      if (line.startsWith('### ')) {
        flushList();
        htmlParts.push(`<h4>${formatInlineMarkdown(escapeHtml(line.slice(4)))}</h4>`);
      } else if (line.startsWith('## ')) {
        flushList();
        htmlParts.push(`<h3>${formatInlineMarkdown(escapeHtml(line.slice(3)))}</h3>`);
      } else if (line.startsWith('- ') || line.startsWith('* ')) {
        listItems.push(`<li>${formatInlineMarkdown(escapeHtml(line.slice(2)))}</li>`);
      } else {
        flushList();
        htmlParts.push(`<p>${formatInlineMarkdown(escapeHtml(line))}</p>`);
      }
    }

    flushList();
  }

  return `<div class="rich-text">${htmlParts.join('')}</div>`;
}

/**
 * Parse external video URL (YouTube unlisted, Vimeo, Google Drive) into safe embed metadata.
 */
export function parseVideoEmbed(rawUrl) {
  const input = String(rawUrl ?? '').trim();
  if (!input) return null;

  let url;
  try {
    url = new URL(input);
  } catch {
    return null;
  }

  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return null;
  }

  const host = url.hostname.replace(/^www\./, '').toLowerCase();

  // YouTube (watch, youtu.be, shorts, embed)
  if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
    let videoId = url.searchParams.get('v');
    if (!videoId && url.pathname.startsWith('/embed/')) {
      videoId = url.pathname.split('/')[2];
    }
    if (!videoId && url.pathname.startsWith('/shorts/')) {
      videoId = url.pathname.split('/')[2];
    }
    if (videoId && /^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
      return {
        provider: 'youtube',
        mode: 'embed',
        embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}`,
        originalUrl: url.href,
      };
    }
  }

  if (host === 'youtu.be') {
    const videoId = url.pathname.replace(/^\//, '').split('/')[0];
    if (videoId && /^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
      return {
        provider: 'youtube',
        mode: 'embed',
        embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}`,
        originalUrl: url.href,
      };
    }
  }

  // Vimeo
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const match = url.pathname.match(/\/(?:video\/)?(\d+)/);
    if (match?.[1]) {
      return {
        provider: 'vimeo',
        mode: 'embed',
        embedUrl: `https://player.vimeo.com/video/${match[1]}`,
        originalUrl: url.href,
      };
    }
  }

  // Google Drive preview
  if (host === 'drive.google.com') {
    const match = url.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
    if (match?.[1]) {
      return {
        provider: 'gdrive',
        mode: 'embed',
        embedUrl: `https://drive.google.com/file/d/${match[1]}/preview`,
        originalUrl: url.href,
      };
    }
  }

  return {
    provider: 'external',
    mode: 'link',
    embedUrl: null,
    originalUrl: url.href,
  };
}

/**
 * Calculate student course progress based on quiz completion.
 * Uses the HIGHEST score across unlimited attempts; quiz passes when bestScore >= passing_score (default 70).
 */
export function computeCourseProgress(quizzes, attempts) {
  const quizList = Array.isArray(quizzes) ? quizzes : [];
  const attemptList = Array.isArray(attempts) ? attempts : [];

  const bestScoreByQuiz = new Map();
  const attemptCountByQuiz = new Map();

  for (const att of attemptList) {
    const qid = att.quiz_id;
    const score = Number(att.score ?? 0);
    attemptCountByQuiz.set(qid, (attemptCountByQuiz.get(qid) ?? 0) + 1);
    const prev = bestScoreByQuiz.get(qid);
    if (prev === undefined || score > prev) {
      bestScoreByQuiz.set(qid, score);
    }
  }

  let passedQuizzes = 0;
  const detailsByQuizId = {};

  for (const quiz of quizList) {
    const passingScore = Number(quiz.passing_score ?? 70);
    const bestScore = bestScoreByQuiz.has(quiz.id) ? bestScoreByQuiz.get(quiz.id) : null;
    const attemptsCount = attemptCountByQuiz.get(quiz.id) ?? 0;
    const passed = bestScore !== null && bestScore >= passingScore;

    if (passed) {
      passedQuizzes += 1;
    }

    detailsByQuizId[quiz.id] = {
      bestScore,
      attemptsCount,
      passed,
      passingScore,
    };
  }

  const totalQuizzes = quizList.length;
  const percentage = totalQuizzes > 0 ? Math.round((passedQuizzes / totalQuizzes) * 100) : 0;

  return {
    totalQuizzes,
    passedQuizzes,
    percentage,
    detailsByQuizId,
  };
}

/**
 * Combined v2 learning progress:
 * Counts passed quizzes (bestScore >= passing_score) PLUS non-quiz topics completed in topic_completions.
 */
export function computeLearningProgress({
  topics = [],
  quizzes = [],
  attempts = [],
  completedTopicIds = [],
} = {}) {
  const quizProgress = computeCourseProgress(quizzes, attempts);
  const completedSet =
    completedTopicIds instanceof Set ? completedTopicIds : new Set(completedTopicIds ?? []);

  const quizTopicIds = new Set((quizzes ?? []).map((q) => q.topic_id));
  const nonQuizTopics = (topics ?? []).filter((t) => !quizTopicIds.has(t.id));
  const completedNonQuizTopics = nonQuizTopics.filter((t) => completedSet.has(t.id)).length;

  const totalItems = quizProgress.totalQuizzes + nonQuizTopics.length;
  const completedItems = quizProgress.passedQuizzes + completedNonQuizTopics;
  const percentage = totalItems > 0 ? Math.round((completedItems / totalItems) * 100) : 0;

  return {
    totalItems,
    completedItems,
    totalQuizzes: quizProgress.totalQuizzes,
    passedQuizzes: quizProgress.passedQuizzes,
    totalNonQuizTopics: nonQuizTopics.length,
    completedNonQuizTopics,
    percentage,
    detailsByQuizId: quizProgress.detailsByQuizId,
    completedTopicSet: completedSet,
  };
}

/**
 * Build a flat, ordered sequence of learning steps (Topic -> Topic's Quizzes -> Next Topic...)
 * for linear Previous / Next navigation.
 */
export function buildCourseSequence(meetings, topics, quizzes) {
  const sequence = [];
  const sortedMeetings = [...(meetings ?? [])].sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0));

  for (const m of sortedMeetings) {
    const mTopics = (topics ?? [])
      .filter((topicItem) => topicItem.meeting_id === m.id)
      .sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0));

    for (const topic of mTopics) {
      sequence.push({
        kind: 'topic',
        topicId: topic.id,
        quizId: null,
        label: topic.title,
      });

      const tQuizzes = (quizzes ?? [])
        .filter((q) => q.topic_id === topic.id)
        .sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0));

      for (const q of tQuizzes) {
        sequence.push({
          kind: 'quiz',
          topicId: topic.id,
          quizId: q.id,
          label: `${t('common.quizPrefix')}: ${q.title}`,
        });
      }
    }
  }

  return sequence;
}
