import { t } from '../i18n.js';
import {
  closeModal,
  openModal,
  renderAlert,
  renderEmptyState,
  renderLoadingState,
  showToast,
} from '../ui.js';
import { escapeHtml } from '../utils.js';

/**
 * Open a modal to manage questions, options (A-D), answer keys, and explanations for a Quiz.
 */
export async function openQuizBuilderModal(supabase, quiz, onChanged) {
  openModal({
    title: t('quizBuilder.modalTitle', { title: quiz.title }),
    size: 'lg',
    bodyHtml: `<div id="quiz-builder-root">${renderLoadingState(t('quizBuilder.loading'))}</div>`,
    footerHtml: `<button type="button" class="btn btn-secondary" id="qb-close-btn">${escapeHtml(t('common.close'))}</button>`,
  });

  document.getElementById('qb-close-btn')?.addEventListener('click', () => {
    closeModal();
    onChanged?.();
  });

  await renderQuestionsList(supabase, quiz);
}

async function fetchQuizQuestionsWithKeys(supabase, quizId) {
  const { data: questions, error: qErr } = await supabase
    .from('quiz_questions')
    .select('id, quiz_id, question_text, order_index')
    .eq('quiz_id', quizId)
    .order('order_index', { ascending: true });

  if (qErr) throw qErr;
  if (!questions || questions.length === 0) return [];

  const qIds = questions.map((q) => q.id);
  const [{ data: options, error: optErr }, { data: keys, error: keyErr }] = await Promise.all([
    supabase
      .from('quiz_options')
      .select('id, question_id, option_label, option_text, order_index')
      .in('question_id', qIds)
      .order('order_index', { ascending: true }),
    supabase
      .from('quiz_answer_keys')
      .select('question_id, correct_option_id, explanation')
      .in('question_id', qIds),
  ]);

  if (optErr) throw optErr;
  if (keyErr) throw keyErr;

  const optMap = new Map();
  for (const opt of options ?? []) {
    const arr = optMap.get(opt.question_id) ?? [];
    arr.push(opt);
    optMap.set(opt.question_id, arr);
  }

  const keyMap = new Map((keys ?? []).map((k) => [k.question_id, k]));

  return questions.map((q) => ({
    ...q,
    options: optMap.get(q.id) ?? [],
    answerKey: keyMap.get(q.id) ?? null,
  }));
}

async function renderQuestionsList(supabase, quiz) {
  const root = document.getElementById('quiz-builder-root');
  if (!root) return;

  try {
    const questions = await fetchQuizQuestionsWithKeys(supabase, quiz.id);

    root.innerHTML = `
      <div class="toolbar">
        <div class="text-sm text-secondary">
          ${t('quizBuilder.summary', { count: questions.length, passing: quiz.passing_score })}
        </div>
        <button type="button" class="btn btn-primary btn-sm" id="qb-add-question-btn">${escapeHtml(t('quizBuilder.addBtn'))}</button>
      </div>
      <div id="qb-form-area"></div>
      <div id="qb-list-area">
        ${
          questions.length === 0
            ? renderEmptyState(t('quizBuilder.emptyTitle'), t('quizBuilder.emptyDesc'))
            : questions
                .map((q, idx) => {
                  const correctId = q.answerKey?.correct_option_id;
                  return `
                    <div class="quiz-question-card">
                      <div style="display: flex; justify-content: space-between; gap: 0.75rem; align-items: flex-start;">
                        <div>
                          <div class="text-xs text-muted">${escapeHtml(t('quizBuilder.questionLabel', { num: idx + 1 }))}</div>
                          <div style="font-weight: 600; margin-top: 0.2rem;">${escapeHtml(q.question_text)}</div>
                        </div>
                        <div class="inline-actions">
                          <button type="button" class="btn btn-secondary btn-sm" data-qb-edit="${q.id}">${escapeHtml(t('common.edit'))}</button>
                          <button type="button" class="btn btn-danger btn-sm" data-qb-del="${q.id}">${escapeHtml(t('common.delete'))}</button>
                        </div>
                      </div>
                      <div style="margin-top: 0.625rem; display: flex; flex-direction: column; gap: 0.25rem;">
                        ${q.options
                          .map((opt) => {
                            const isCorrect = opt.id === correctId;
                            return `
                              <div class="text-sm" style="padding: 0.25rem 0.5rem; border-radius: 4px; ${
                                isCorrect ? 'background: var(--color-success-bg); color: var(--color-success); font-weight: 600;' : ''
                              }">
                                ${escapeHtml(opt.option_label)}. ${escapeHtml(opt.option_text)} ${isCorrect ? escapeHtml(t('quizBuilder.keyBadge')) : ''}
                              </div>
                            `;
                          })
                          .join('')}
                      </div>
                      ${
                        q.answerKey?.explanation
                          ? `<div class="explanation-box"><strong>${escapeHtml(t('quizBuilder.explanationLabel'))}</strong> ${escapeHtml(q.answerKey.explanation)}</div>`
                          : ''
                      }
                    </div>
                  `;
                })
                .join('')
        }
      </div>
    `;

    document.getElementById('qb-add-question-btn')?.addEventListener('click', () => {
      renderQuestionForm(supabase, quiz, null, questions.length + 1);
    });

    root.querySelectorAll('[data-qb-edit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = questions.find((q) => q.id === btn.dataset.qbEdit);
        if (target) renderQuestionForm(supabase, quiz, target, target.order_index);
      });
    });

    root.querySelectorAll('[data-qb-del]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!window.confirm(t('quizBuilder.confirmDelete'))) return;
        const { error } = await supabase.from('quiz_questions').delete().eq('id', btn.dataset.qbDel);
        if (error) {
          showToast(error.message || t('quizBuilder.deleteError'), 'error');
          return;
        }
        showToast(t('quizBuilder.deletedToast'), 'success');
        await renderQuestionsList(supabase, quiz);
      });
    });
  } catch (err) {
    root.innerHTML = renderAlert(err?.message || t('quizBuilder.loadError'), 'error');
  }
}

function renderQuestionForm(supabase, quiz, existingQuestion, orderIndex) {
  const formArea = document.getElementById('qb-form-area');
  if (!formArea) return;

  const labels = ['A', 'B', 'C', 'D'];
  const existingOptions = existingQuestion?.options ?? [];
  const correctOptId = existingQuestion?.answerKey?.correct_option_id;
  const defaultCorrectIdx = Math.max(
    0,
    existingOptions.findIndex((o) => o.id === correctOptId)
  );

  formArea.innerHTML = `
    <form id="qb-question-form" class="card" style="margin-bottom: 1rem; background: var(--bg-subtle);">
      <div class="card-header" style="margin-bottom: 0.75rem;">
        <h3>${escapeHtml(existingQuestion ? t('quizBuilder.editQuestionTitle') : t('quizBuilder.addQuestionTitle'))}</h3>
      </div>
      <div id="qb-form-error" style="margin-bottom: 0.75rem;"></div>
      <div class="form-stack">
        <div class="form-group">
          <label class="form-label" for="qb-q-text">${escapeHtml(t('quizBuilder.questionInputLabel'))}</label>
          <textarea class="textarea" id="qb-q-text" style="min-height: 80px;" placeholder="${escapeHtml(t('quizBuilder.questionPlaceholder'))}" required>${escapeHtml(existingQuestion?.question_text || '')}</textarea>
        </div>
        <div class="form-row">
          ${labels
            .map((label, idx) => {
              const opt = existingOptions[idx];
              return `
                <div class="form-group">
                  <label class="form-label" for="qb-opt-${label}">${escapeHtml(t('quizBuilder.optionLabel', { label }))}</label>
                  <input class="input" type="text" id="qb-opt-${label}" value="${escapeHtml(opt?.option_text || '')}" placeholder="${escapeHtml(t('quizBuilder.optionPlaceholder', { label }))}" required />
                </div>
              `;
            })
            .join('')}
        </div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label" for="qb-correct-label">${escapeHtml(t('quizBuilder.correctKeyLabel'))}</label>
            <select class="select" id="qb-correct-label">
              ${labels
                .map(
                  (label, idx) =>
                    `<option value="${idx}" ${idx === defaultCorrectIdx ? 'selected' : ''}>${escapeHtml(t('quizBuilder.optionLabel', { label }))}</option>`
                )
                .join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label" for="qb-explanation">${escapeHtml(t('quizBuilder.explanationInputLabel'))}</label>
            <input class="input" type="text" id="qb-explanation" value="${escapeHtml(existingQuestion?.answerKey?.explanation || '')}" placeholder="${escapeHtml(t('quizBuilder.explanationPlaceholder'))}" />
          </div>
        </div>
        <div class="inline-actions" style="justify-content: flex-end;">
          <button type="button" class="btn btn-secondary btn-sm" id="qb-cancel-form">${escapeHtml(t('common.cancel'))}</button>
          <button type="submit" class="btn btn-primary btn-sm" id="qb-save-question">${escapeHtml(t('quizBuilder.saveQuestionBtn'))}</button>
        </div>
      </div>
    </form>
  `;

  document.getElementById('qb-cancel-form')?.addEventListener('click', () => {
    formArea.innerHTML = '';
  });

  document.getElementById('qb-question-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = document.getElementById('qb-form-error');
    const saveBtn = document.getElementById('qb-save-question');

    const questionText = document.getElementById('qb-q-text').value.trim();
    const optionTexts = labels.map((l) => document.getElementById(`qb-opt-${l}`).value.trim());
    const correctIdx = Number(document.getElementById('qb-correct-label').value);
    const explanation = document.getElementById('qb-explanation').value.trim();

    if (!questionText || optionTexts.some((txt) => !txt)) {
      errBox.innerHTML = renderAlert(t('quizBuilder.requiredError'), 'error');
      return;
    }

    saveBtn.disabled = true;
    saveBtn.textContent = t('common.saving');

    try {
      if (existingQuestion) {
        const { error: qUpdErr } = await supabase
          .from('quiz_questions')
          .update({ question_text: questionText })
          .eq('id', existingQuestion.id);
        if (qUpdErr) throw qUpdErr;

        let savedOptions = existingOptions;
        if (existingOptions.length === 4) {
          for (let i = 0; i < 4; i += 1) {
            const { error: oUpdErr } = await supabase
              .from('quiz_options')
              .update({ option_label: labels[i], option_text: optionTexts[i], order_index: i + 1 })
              .eq('id', existingOptions[i].id);
            if (oUpdErr) throw oUpdErr;
          }
        } else {
          await supabase.from('quiz_options').delete().eq('question_id', existingQuestion.id);
          const { data: insertedOpts, error: insOptErr } = await supabase
            .from('quiz_options')
            .insert(
              labels.map((label, i) => ({
                question_id: existingQuestion.id,
                option_label: label,
                option_text: optionTexts[i],
                order_index: i + 1,
              }))
            )
            .select('id, order_index')
            .order('order_index', { ascending: true });
          if (insOptErr) throw insOptErr;
          savedOptions = insertedOpts;
        }

        const correctOptionId = savedOptions[correctIdx].id;
        const { error: keyErr } = await supabase
          .from('quiz_answer_keys')
          .upsert({
            question_id: existingQuestion.id,
            correct_option_id: correctOptionId,
            explanation,
          });
        if (keyErr) throw keyErr;
      } else {
        const { data: newQ, error: qInsErr } = await supabase
          .from('quiz_questions')
          .insert({
            quiz_id: quiz.id,
            question_text: questionText,
            order_index: orderIndex,
          })
          .select('id')
          .single();
        if (qInsErr) throw qInsErr;

        const { data: insertedOpts, error: optInsErr } = await supabase
          .from('quiz_options')
          .insert(
            labels.map((label, i) => ({
              question_id: newQ.id,
              option_label: label,
              option_text: optionTexts[i],
              order_index: i + 1,
            }))
          )
          .select('id, order_index')
          .order('order_index', { ascending: true });
        if (optInsErr) throw optInsErr;

        const { error: keyInsErr } = await supabase.from('quiz_answer_keys').insert({
          question_id: newQ.id,
          correct_option_id: insertedOpts[correctIdx].id,
          explanation,
        });
        if (keyInsErr) throw keyInsErr;
      }

      showToast(t('quizBuilder.savedToast'), 'success');
      await renderQuestionsList(supabase, quiz);
    } catch (err) {
      errBox.innerHTML = renderAlert(err?.message || t('quizBuilder.saveError'), 'error');
      saveBtn.disabled = false;
      saveBtn.textContent = t('quizBuilder.saveQuestionBtn');
    }
  });
}
