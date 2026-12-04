import { callEdgeFunction } from '../supabase-client.js';
import { closeModal, openModal, renderAlert, renderLoadingState, showToast } from '../ui.js';
import { escapeHtml, formatDateTime } from '../utils.js';

const BOT_IMAGE_SRC = '../../assets/images/gamemaker-bot.svg';

/**
 * Kid-friendly Quiz Runner:
 * 1. Intro Banner (Start / Try Again + Score History)
 * 2. "Siap Mulai?" Focused Screen
 * 3. One-question-at-a-time choice cards
 * 4. Result & Explanation review screen
 */
export async function renderQuizRunner({
  container,
  supabase,
  quiz,
  attempts,
  prevStep = null,
  nextStep = null,
  onNavigateStep = null,
  onBackToTopic,
  onAttemptSaved,
}) {
  container.innerHTML = renderLoadingState('Menyiapkan kuis...');

  try {
    const { data: questions, error: qErr } = await supabase
      .from('quiz_questions')
      .select('id, question_text, order_index')
      .eq('quiz_id', quiz.id)
      .order('order_index', { ascending: true });

    if (qErr) throw qErr;

    if (!questions || questions.length === 0) {
      container.innerHTML = `
        ${renderAlert('Kuis ini belum memiliki soal dari pengajar.', 'info')}
        <div class="quiz-bottom-bar" style="margin-top: 1.5rem;">
          ${prevStep ? `<button type="button" class="btn btn-secondary" id="qz-nav-prev">← ${escapeHtml(prevStep.label)}</button>` : '<span></span>'}
          ${nextStep ? `<button type="button" class="btn btn-primary" id="qz-nav-next">${escapeHtml(nextStep.label)} →</button>` : '<span></span>'}
        </div>
      `;
      document.getElementById('qz-nav-prev')?.addEventListener('click', () => onNavigateStep?.(prevStep));
      document.getElementById('qz-nav-next')?.addEventListener('click', () => onNavigateStep?.(nextStep));
      return;
    }

    const qIds = questions.map((q) => q.id);
    const { data: options, error: optErr } = await supabase
      .from('quiz_options')
      .select('id, question_id, option_label, option_text, order_index')
      .in('question_id', qIds)
      .order('order_index', { ascending: true });

    if (optErr) throw optErr;

    const optionsByQuestion = new Map();
    for (const opt of options ?? []) {
      const list = optionsByQuestion.get(opt.question_id) ?? [];
      list.push(opt);
      optionsByQuestion.set(opt.question_id, list);
    }

    const quizAttempts = (attempts ?? []).filter((a) => a.quiz_id === quiz.id);

    renderQuizOverview({
      container,
      supabase,
      quiz,
      questions,
      optionsByQuestion,
      quizAttempts,
      prevStep,
      nextStep,
      onNavigateStep,
      onBackToTopic,
      onAttemptSaved,
    });
  } catch (err) {
    container.innerHTML = renderAlert(err?.message || 'Gagal memuat soal kuis.', 'error');
  }
}

function renderQuizOverview({
  container,
  supabase,
  quiz,
  questions,
  optionsByQuestion,
  quizAttempts,
  prevStep,
  nextStep,
  onNavigateStep,
  onBackToTopic,
  onAttemptSaved,
}) {
  const bestScore = quizAttempts.length > 0 ? Math.max(...quizAttempts.map((a) => a.score)) : null;
  const passed = bestScore !== null && bestScore >= quiz.passing_score;

  container.innerHTML = `
    <div class="quiz-intro-banner">
      <div style="flex: 1;">
        <div class="inline-actions" style="margin-bottom: 0.5rem;">
          <span class="badge badge-primary">${questions.length} Soal</span>
          <span class="badge badge-neutral">KKM: ${quiz.passing_score}</span>
          ${
            bestScore !== null
              ? `<span class="badge ${passed ? 'badge-success' : 'badge-warning'}">Nilai Terbaik: ${bestScore}</span>`
              : ''
          }
        </div>
        <h2 style="font-size: 1.35rem; margin-bottom: 0.4rem;">${escapeHtml(quiz.title)}</h2>
        <p class="text-secondary text-sm" style="margin-bottom: 1.25rem;">
          ${escapeHtml(
            quiz.description ||
              'Uji pemahamanmu pada materi ini. Kamu boleh mengulang kuis kapan saja untuk mendapatkan nilai terbaik!'
          )}
        </p>
        <div class="inline-actions">
          <button type="button" class="btn btn-primary" id="qz-open-ready-btn">
            ${quizAttempts.length > 0 ? 'Coba Lagi' : 'Mulai Kuis'}
          </button>
          ${
            quizAttempts.length > 0
              ? `<button type="button" class="btn btn-secondary" id="qz-history-btn">Riwayat Nilai (${quizAttempts.length})</button>`
              : ''
          }
        </div>
      </div>
      <img src="${BOT_IMAGE_SRC}" alt="Ilustrasi GameMaker Buddy" />
    </div>

    <div class="quiz-bottom-bar" style="margin-top: 1.75rem; border-top: 0; padding-top: 0;">
      <div>
        ${
          prevStep
            ? `<button type="button" class="btn btn-secondary" id="qz-nav-prev">← ${escapeHtml(prevStep.label)}</button>`
            : ''
        }
      </div>
      <div>
        ${
          nextStep
            ? `<button type="button" class="btn btn-primary" id="qz-nav-next">${escapeHtml(nextStep.label)} →</button>`
            : ''
        }
      </div>
    </div>
  `;

  document.getElementById('qz-nav-prev')?.addEventListener('click', () => onNavigateStep?.(prevStep));
  document.getElementById('qz-nav-next')?.addEventListener('click', () => onNavigateStep?.(nextStep));

  document.getElementById('qz-open-ready-btn')?.addEventListener('click', () => {
    renderReadyScreen({
      container,
      supabase,
      quiz,
      questions,
      optionsByQuestion,
      quizAttempts,
      prevStep,
      nextStep,
      onNavigateStep,
      onBackToTopic,
      onAttemptSaved,
    });
  });

  document.getElementById('qz-history-btn')?.addEventListener('click', () => {
    openAttemptHistoryModal({
      supabase,
      quiz,
      quizAttempts,
      onOpenReview: async (attemptId) => {
        closeModal();
        await loadAndRenderSavedReview({
          container,
          supabase,
          quiz,
          attemptId,
          nextStep,
          onNavigateStep,
          onRetry: () =>
            renderReadyScreen({
              container,
              supabase,
              quiz,
              questions,
              optionsByQuestion,
              quizAttempts,
              prevStep,
              nextStep,
              onNavigateStep,
              onBackToTopic,
              onAttemptSaved,
            }),
          onBackToOverview: () =>
            renderQuizOverview({
              container,
              supabase,
              quiz,
              questions,
              optionsByQuestion,
              quizAttempts,
              prevStep,
              nextStep,
              onNavigateStep,
              onBackToTopic,
              onAttemptSaved,
            }),
        });
      },
    });
  });
}

function openAttemptHistoryModal({ supabase, quiz, quizAttempts, onOpenReview }) {
  openModal({
    title: `Riwayat Nilai — ${quiz.title}`,
    bodyHtml: `
      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              <th>Tanggal</th>
              <th>Nilai</th>
              <th>Status</th>
              <th>Aksi</th>
            </tr>
          </thead>
          <tbody>
            ${quizAttempts
              .map(
                (att) => `
              <tr>
                <td class="text-sm">${escapeHtml(formatDateTime(att.submitted_at))}</td>
                <td><strong>${att.score}</strong> <span class="text-xs text-muted">(${att.correct_count}/${att.total_questions})</span></td>
                <td>
                  ${
                    att.passed
                      ? '<span class="badge badge-success">Lulus</span>'
                      : '<span class="badge badge-warning">Belum Lulus</span>'
                  }
                </td>
                <td>
                  <button type="button" class="btn btn-secondary btn-sm" data-open-review="${att.id}">Pembahasan</button>
                </td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `,
    footerHtml: `<button type="button" class="btn btn-primary" id="close-hist-btn">Tutup</button>`,
  });

  document.getElementById('close-hist-btn')?.addEventListener('click', closeModal);
  document.querySelectorAll('[data-open-review]').forEach((btn) => {
    btn.addEventListener('click', () => onOpenReview(btn.dataset.openReview));
  });
}

function renderReadyScreen({
  container,
  supabase,
  quiz,
  questions,
  optionsByQuestion,
  quizAttempts,
  prevStep,
  nextStep,
  onNavigateStep,
  onBackToTopic,
  onAttemptSaved,
}) {
  container.innerHTML = `
    <div class="quiz-ready-screen animate-slide-up">
      <h2>Siap Mulai?</h2>
      <p class="text-secondary">
        Ayo jawab <strong>${questions.length} pertanyaan</strong> dengan teliti! Nilai minimal lulus adalah <strong>${quiz.passing_score}</strong>.
      </p>
      <div class="inline-actions" style="justify-content: center; margin-top: 1.25rem;">
        <button type="button" class="btn btn-secondary" id="ready-back-btn">Batal</button>
        <button type="button" class="btn btn-primary" id="ready-start-btn">Lanjut Mulai</button>
      </div>
      <img src="${BOT_IMAGE_SRC}" alt="GameMaker Buddy menyemangati siswa" />
    </div>
  `;

  document.getElementById('ready-back-btn')?.addEventListener('click', () =>
    renderQuizOverview({
      container,
      supabase,
      quiz,
      questions,
      optionsByQuestion,
      quizAttempts,
      prevStep,
      nextStep,
      onNavigateStep,
      onBackToTopic,
      onAttemptSaved,
    })
  );

  document.getElementById('ready-start-btn')?.addEventListener('click', () => {
    startSingleQuestionRunner({
      container,
      supabase,
      quiz,
      questions,
      optionsByQuestion,
      nextStep,
      onNavigateStep,
      onBackToTopic,
      onAttemptSaved,
    });
  });
}

function startSingleQuestionRunner({
  container,
  supabase,
  quiz,
  questions,
  optionsByQuestion,
  nextStep,
  onNavigateStep,
  onBackToTopic,
  onAttemptSaved,
}) {
  let currentIdx = 0;
  const selectedAnswers = {};
  const total = questions.length;

  // Keep header & progress bar mounted so width transitions animate smoothly
  container.innerHTML = `
    <div class="quiz-single-wrap">
      <div style="display: flex; justify-content: space-between; align-items: center; gap: 1rem; margin-bottom: 0.5rem;">
        <span class="text-sm text-secondary" id="quiz-progress-label"></span>
        <button type="button" class="btn btn-ghost btn-sm" id="q-quit-btn">Keluar Kuis</button>
      </div>
      <div class="progress-track" style="margin-bottom: 1.5rem;">
        <div class="progress-fill" id="quiz-progress-fill" style="width: 0%;"></div>
      </div>
      <div id="quiz-stage-body"></div>
    </div>
  `;

  document.getElementById('q-quit-btn')?.addEventListener('click', onBackToTopic);
  const progressLabel = document.getElementById('quiz-progress-label');
  const progressFill = document.getElementById('quiz-progress-fill');
  const stageBody = document.getElementById('quiz-stage-body');

  function renderCurrentQuestion() {
    const q = questions[currentIdx];
    const qOptions = optionsByQuestion.get(q.id) ?? [];
    const isLast = currentIdx === total - 1;
    const currentSelected = selectedAnswers[q.id] || null;
    const pct = Math.round(((currentIdx + 1) / total) * 100);

    progressLabel.innerHTML = `Pertanyaan <strong>${currentIdx + 1}</strong> dari <strong>${total}</strong>`;
    requestAnimationFrame(() => {
      progressFill.style.width = `${pct}%`;
    });

    stageBody.innerHTML = `
      <div class="animate-slide-up">
        <div class="quiz-question-heading">${escapeHtml(q.question_text)}</div>

        <div id="q-step-error" style="margin-bottom: 1rem;"></div>

        <div class="quiz-choice-grid">
          ${qOptions
            .map((opt) => {
              const isSelected = currentSelected === opt.id;
              return `
                <button
                  type="button"
                  class="quiz-choice-card ${isSelected ? 'selected' : ''}"
                  data-choice-id="${opt.id}"
                >
                  <span class="quiz-choice-badge">${escapeHtml(opt.option_label)}</span>
                  <span>${escapeHtml(opt.option_text)}</span>
                </button>
              `;
            })
            .join('')}
        </div>

        <div class="quiz-bottom-bar">
          <div>
            ${
              currentIdx > 0
                ? `<button type="button" class="btn btn-secondary" id="q-prev-btn">← Sebelumnya</button>`
                : ''
            }
          </div>
          <div>
            <button type="button" class="btn btn-primary" id="q-next-btn">
              ${isLast ? 'Kirim Jawaban' : 'Selanjutnya →'}
            </button>
          </div>
        </div>
      </div>
    `;

    stageBody.querySelectorAll('[data-choice-id]').forEach((card) => {
      card.addEventListener('click', () => {
        selectedAnswers[q.id] = card.dataset.choiceId;
        stageBody.querySelectorAll('[data-choice-id]').forEach((c) => c.classList.remove('selected'));
        card.classList.add('selected');
        document.getElementById('q-step-error').innerHTML = '';
      });
    });

    document.getElementById('q-prev-btn')?.addEventListener('click', () => {
      if (currentIdx > 0) {
        currentIdx -= 1;
        renderCurrentQuestion();
      }
    });

    document.getElementById('q-next-btn')?.addEventListener('click', async () => {
      const errBox = document.getElementById('q-step-error');
      if (!selectedAnswers[q.id]) {
        errBox.innerHTML = renderAlert('Pilih salah satu jawaban terlebih dahulu ya.', 'warning');
        return;
      }

      if (!isLast) {
        currentIdx += 1;
        renderCurrentQuestion();
        return;
      }

      const submitBtn = document.getElementById('q-next-btn');
      submitBtn.disabled = true;
      submitBtn.textContent = 'Memeriksa jawaban...';

      try {
        const result = await callEdgeFunction('submit-quiz', {
          quiz_id: quiz.id,
          answers: selectedAnswers,
        });

        showToast('Kuis selesai dinilai!', 'success');
        await onAttemptSaved?.();

        renderReviewScreen({
          container,
          quiz,
          attempt: result.attempt,
          items: result.items,
          nextStep,
          onNavigateStep,
          onRetry: () =>
            startSingleQuestionRunner({
              container,
              supabase,
              quiz,
              questions,
              optionsByQuestion,
              nextStep,
              onNavigateStep,
              onBackToTopic,
              onAttemptSaved,
            }),
          onBackToOverview: onBackToTopic,
        });
      } catch (err) {
        errBox.innerHTML = renderAlert(err?.message || 'Gagal mengirim jawaban kuis.', 'error');
        submitBtn.disabled = false;
        submitBtn.textContent = 'Kirim Jawaban';
      }
    });
  }

  renderCurrentQuestion();
}

async function loadAndRenderSavedReview({
  container,
  supabase,
  quiz,
  attemptId,
  nextStep = null,
  onNavigateStep = null,
  onRetry,
  onBackToOverview,
}) {
  container.innerHTML = renderLoadingState('Memuat pembahasan hasil kuis...');
  try {
    const { data, error } = await supabase.rpc('get_attempt_review', {
      p_attempt_id: attemptId,
    });
    if (error) throw error;

    renderReviewScreen({
      container,
      quiz,
      attempt: data.attempt,
      items: data.items,
      nextStep,
      onNavigateStep,
      onRetry,
      onBackToOverview,
    });
  } catch (err) {
    container.innerHTML = renderAlert(err?.message || 'Gagal memuat pembahasan kuis.', 'error');
  }
}

export function renderReviewScreen({
  container,
  quiz,
  attempt,
  items,
  nextStep = null,
  onNavigateStep = null,
  onRetry,
  onBackToOverview,
}) {
  container.innerHTML = `
    <div class="animate-slide-up" style="max-width: 780px; margin: 0 auto;">
      <div style="display: flex; justify-content: space-between; align-items: center; gap: 0.75rem; flex-wrap: wrap; margin-bottom: 1rem;">
        <button type="button" class="btn btn-secondary btn-sm" id="review-back-btn">← Kembali</button>
        <div class="inline-actions">
          <button type="button" class="btn btn-secondary btn-sm" id="review-retry-btn">Ulangi Kuis</button>
          ${
            nextStep
              ? `<button type="button" class="btn btn-primary btn-sm" id="review-next-btn">Lanjut: ${escapeHtml(nextStep.label)} →</button>`
              : ''
          }
        </div>
      </div>

      <div class="card" style="margin-bottom: 1.5rem; border-color: ${attempt.passed ? 'var(--color-success-border)' : 'var(--color-warning-border)'};">
        <div style="display: flex; justify-content: space-between; align-items: center; gap: 1rem; flex-wrap: wrap;">
          <div>
            <div class="text-xs text-muted">Hasil Kuis • ${escapeHtml(formatDateTime(attempt.submitted_at))}</div>
            <h2 style="margin-top: 0.2rem;">${escapeHtml(quiz.title)}</h2>
            <div class="text-sm text-secondary" style="margin-top: 0.25rem;">
              Benar <strong>${attempt.correct_count} dari ${attempt.total_questions}</strong> soal (KKM: ${quiz.passing_score})
            </div>
          </div>
          <div style="text-align: right;">
            <div style="font-size: 2.25rem; font-weight: 700; line-height: 1; color: ${attempt.passed ? 'var(--color-success)' : 'var(--color-warning)'};">
              ${attempt.score}
            </div>
            <div style="margin-top: 0.35rem;">
              ${
                attempt.passed
                  ? '<span class="badge badge-success">Hebat! Lulus</span>'
                  : '<span class="badge badge-warning">Belum Lulus — Coba Lagi!</span>'
              }
            </div>
          </div>
        </div>
      </div>

      <h3 style="margin-bottom: 0.875rem;">Pembahasan Soal</h3>

      ${(items ?? [])
        .map((item, idx) => {
          return `
            <div class="quiz-question-card">
              <div style="display: flex; justify-content: space-between; align-items: center; gap: 0.5rem;">
                <span class="text-xs text-muted">Soal ${idx + 1}</span>
                ${
                  item.is_correct
                    ? '<span class="badge badge-success">Benar</span>'
                    : '<span class="badge badge-danger">Kurang Tepat</span>'
                }
              </div>
              <div style="font-weight: 600; margin: 0.35rem 0 0.5rem;">
                ${escapeHtml(item.question_text)}
              </div>

              ${(item.options ?? [])
                .map((opt) => {
                  const isCorrectOpt = opt.id === item.correct_option_id;
                  const isSelected = opt.id === item.selected_option_id;
                  let cls = 'quiz-option-label';
                  let suffix = '';

                  if (isCorrectOpt) {
                    cls += ' review-correct';
                    suffix = ' — Jawaban Benar';
                  } else if (isSelected && !item.is_correct) {
                    cls += ' review-wrong';
                    suffix = ' — Pilihanmu';
                  }

                  if (isSelected && isCorrectOpt) {
                    suffix = ' — Pilihanmu (Benar)';
                  }

                  return `
                    <div class="${cls}" style="cursor: default;">
                      <span>
                        <strong>${escapeHtml(opt.option_label)}.</strong> ${escapeHtml(opt.option_text)}
                        ${suffix ? `<span class="text-xs text-secondary">${escapeHtml(suffix)}</span>` : ''}
                      </span>
                    </div>
                  `;
                })
                .join('')}

              ${
                item.explanation
                  ? `<div class="explanation-box"><strong>Pembahasan:</strong> ${escapeHtml(item.explanation)}</div>`
                  : ''
              }
            </div>
          `;
        })
        .join('')}
    </div>
  `;

  document.getElementById('review-back-btn')?.addEventListener('click', onBackToOverview);
  document.getElementById('review-retry-btn')?.addEventListener('click', onRetry);
  document.getElementById('review-next-btn')?.addEventListener('click', () => {
    if (nextStep?.onNext) nextStep.onNext();
    else onNavigateStep?.(nextStep);
  });
}
