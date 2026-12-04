import { requireAuth } from '../auth.js';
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

async function init() {
  const ctx = await requireAuth({ role: 'student', basePath: BASE_PATH });
  if (!ctx) return;

  renderShell({
    basePath: BASE_PATH,
    role: 'student',
    activeNav: 'dashboard',
    profile: ctx.profile,
  });

  const alertEl = document.getElementById('page-alert');
  const rootEl = document.getElementById('course-meetings-root');
  const bcEl = document.getElementById('course-breadcrumb');

  if (ctx.notConfigured) {
    renderConfigWarningBanner(alertEl);
    rootEl.innerHTML = renderEmptyState(
      'Menunggu Konfigurasi Supabase',
      'Isi assets/js/config.js terlebih dahulu untuk membuka daftar meeting.'
    );
    return;
  }

  const params = new URLSearchParams(window.location.search);
  const courseId = params.get('courseId');

  if (!courseId) {
    rootEl.innerHTML = renderEmptyState(
      'Course belum dipilih',
      'Pilih salah satu course dari halaman Course Saya.',
      `<a class="btn btn-primary" href="./dashboard.html">Ke Course Saya</a>`
    );
    return;
  }

  rootEl.innerHTML = renderLoadingState('Memuat daftar meeting...');

  try {
    const { supabase, profile } = ctx;

    const { data: course, error: cErr } = await supabase
      .from('courses')
      .select('id, title, description, level')
      .eq('id', courseId)
      .maybeSingle();

    if (cErr) throw cErr;
    if (!course) {
      rootEl.innerHTML = renderEmptyState(
        'Course tidak ditemukan atau belum diberikan kepada Anda',
        'Hubungi teacher jika Anda seharusnya memiliki akses ke course ini.',
        `<a class="btn btn-primary" href="./dashboard.html">Kembali ke Course Saya</a>`
      );
      return;
    }

    bcEl.innerHTML = `
      <nav class="breadcrumb-bar" aria-label="Breadcrumb">
        <a href="./dashboard.html">Course Saya</a>
        <span>»</span>
        <span class="breadcrumb-current">${escapeHtml(course.title)}</span>
      </nav>
    `;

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
        .select('id, meeting_id, title, order_index')
        .in('meeting_id', meetingIds)
        .order('order_index', { ascending: true });
      if (tErr) throw tErr;
      topics = tData ?? [];
    }

    const topicIds = topics.map((t) => t.id);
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
        .select('quiz_id, score')
        .eq('student_id', profile.id),
      supabase
        .from('topic_completions')
        .select('topic_id')
        .eq('student_id', profile.id),
    ]);
    if (aErr) throw aErr;
    if (compErr) throw compErr;

    const completedTopicIds = new Set((completions ?? []).map((c) => c.topic_id));
    const overallProgress = computeLearningProgress({
      topics,
      quizzes,
      attempts: attempts ?? [],
      completedTopicIds,
    });

    rootEl.innerHTML = `
      <section class="card animate-slide-up" style="margin-bottom: 1.5rem;">
        <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 1rem; flex-wrap: wrap;">
          <div style="flex: 1; min-width: 260px;">
            <span class="badge badge-primary" style="margin-bottom: 0.45rem;">${escapeHtml(course.level || 'Beginner')}</span>
            <h1 style="margin-bottom: 0.35rem;">${escapeHtml(course.title)}</h1>
            <p class="text-secondary" style="margin-bottom: 0;">
              ${escapeHtml(course.description || 'Pilih meeting di bawah ini untuk mulai belajar GameMaker.')}
            </p>
          </div>
          <div style="min-width: 240px; width: 100%; max-width: 300px; background: var(--bg-subtle); padding: 0.9rem 1rem; border-radius: var(--radius-md);">
            <div style="display: flex; justify-content: space-between; font-size: 0.84375rem; margin-bottom: 0.4rem;">
              <span class="text-secondary">Progres Keseluruhan</span>
              <strong>${overallProgress.percentage}%</strong>
            </div>
            <div class="progress-track">
              <div class="progress-fill" style="width: ${overallProgress.percentage}%;"></div>
            </div>
            <div class="text-xs text-muted" style="margin-top: 0.4rem;">
              ${overallProgress.completedItems} dari ${overallProgress.totalItems} target selesai (kuis lulus + topic dibaca)
            </div>
          </div>
        </div>
      </section>

      <h2 style="margin-bottom: 1rem;">Daftar Pertemuan (${meetingList.length})</h2>

      ${
        meetingList.length === 0
          ? renderEmptyState(
              'Belum ada meeting',
              'Pengajar belum menambahkan pertemuan pada course ini.'
            )
          : `
        <div class="grid-2 animate-slide-up">
          ${meetingList
            .map((meeting, idx) => {
              const isLocked = meeting.is_locked === true;
              const mTopics = topics.filter((t) => t.meeting_id === meeting.id);
              const mTopicIds = new Set(mTopics.map((t) => t.id));
              const mQuizzes = quizzes.filter((q) => mTopicIds.has(q.topic_id));
              const mProgress = computeLearningProgress({
                topics: mTopics,
                quizzes: mQuizzes,
                attempts: attempts ?? [],
                completedTopicIds,
              });

              if (isLocked) {
                return `
                  <article class="card meeting-card-locked" style="display: flex; flex-direction: column; gap: 0.75rem;">
                    <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 0.5rem;">
                      <span class="badge badge-neutral">Pertemuan ${idx + 1}</span>
                      <span class="badge badge-warning" style="display: inline-flex; align-items: center; gap: 0.3rem;">
                        <span style="width: 13px; height: 13px; display: inline-flex;">${ICONS.lock}</span>
                        Terkunci
                      </span>
                    </div>
                    <h3>${escapeHtml(meeting.title)}</h3>
                    <p class="text-sm text-muted" style="flex: 1;">
                      ${escapeHtml(meeting.description || 'Terkunci — akan dibuka oleh guru saat sesi dimulai.')}
                    </p>
                    <div class="text-xs text-muted">
                      Terkunci — akan dibuka oleh guru
                    </div>
                    <button type="button" class="btn btn-secondary btn-block" disabled>
                      Terkunci
                    </button>
                  </article>
                `;
              }

              return `
                <article class="card" style="display: flex; flex-direction: column; gap: 0.75rem;">
                  <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 0.5rem;">
                    <span class="badge badge-primary">Pertemuan ${idx + 1}</span>
                    ${
                      mProgress.totalItems > 0 && mProgress.percentage === 100
                        ? '<span class="badge badge-success">Selesai</span>'
                        : ''
                    }
                  </div>
                  <h3>${escapeHtml(meeting.title)}</h3>
                  <p class="text-sm text-secondary" style="flex: 1;">
                    ${escapeHtml(meeting.description || 'Pelajari topik dan kerjakan kuis pada pertemuan ini.')}
                  </p>
                  <div>
                    <div style="display: flex; justify-content: space-between; font-size: 0.8125rem; margin-bottom: 0.35rem;">
                      <span class="text-secondary">${mTopics.length} Topic • ${mQuizzes.length} Kuis</span>
                      <strong>${mProgress.percentage}%</strong>
                    </div>
                    <div class="progress-track">
                      <div class="progress-fill" style="width: ${mProgress.percentage}%;"></div>
                    </div>
                  </div>
                  <a
                    class="btn btn-primary btn-block"
                    href="./meeting.html?courseId=${encodeURIComponent(course.id)}&meetingId=${encodeURIComponent(meeting.id)}"
                  >
                    Buka Meeting
                  </a>
                </article>
              `;
            })
            .join('')}
        </div>
      `
      }
    `;
  } catch (err) {
    alertEl.innerHTML = renderAlert(err?.message || 'Gagal memuat daftar meeting.', 'error');
    rootEl.innerHTML = '';
  }
}

init();
