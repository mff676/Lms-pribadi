import { t } from './i18n.js';
import { buildMeetingReportData, formatMeetingReportPlainText, pickRepresentativeAttempt, renderMeetingReportHtml } from './meeting-report.js';
import { closeModal, openModal, renderAlert, renderLoadingState, showToast } from './ui.js';
import { escapeHtml } from './utils.js';

/**
 * Fetch detailed attempt reviews via get_attempt_review RPC and open the Progress Report modal.
 */
export async function openMeetingReportModal({
  supabase,
  student,
  course,
  meeting,
  topics = [],
  quizzes = [],
  attempts = [],
  completedTopicIds = new Set(),
  viewerRole = 'student',
}) {
  const topicIds = new Set((topics ?? []).map((tp) => tp.id));
  const meetingQuizzes = (quizzes ?? []).filter((qz) => topicIds.has(qz.topic_id));

  openModal({
    title: t('report.modalTitle'),
    size: 'lg',
    bodyHtml: `<div id="meeting-report-modal-body">${renderLoadingState(t('report.loading'))}</div>`,
    footerHtml: `
      <div class="inline-actions no-print" style="width: 100%; justify-content: space-between;">
        <div class="inline-actions">
          <button type="button" class="btn btn-secondary btn-sm" id="report-copy-btn" disabled>${escapeHtml(t('report.copyBtn'))}</button>
          <button type="button" class="btn btn-secondary btn-sm" id="report-print-btn" disabled>${escapeHtml(t('report.printBtn'))}</button>
        </div>
        <button type="button" class="btn btn-primary btn-sm" id="report-close-btn">${escapeHtml(t('common.close'))}</button>
      </div>
    `,
  });

  document.getElementById('report-close-btn')?.addEventListener('click', closeModal);

  const bodyEl = document.getElementById('meeting-report-modal-body');
  const copyBtn = document.getElementById('report-copy-btn');
  const printBtn = document.getElementById('report-print-btn');

  try {
    const reviewByQuizId = {};
    if (supabase && meetingQuizzes.length > 0) {
      const reviewPairs = await Promise.all(
        meetingQuizzes.map(async (qz) => {
          const repAttempt = pickRepresentativeAttempt(
            (attempts ?? []).filter((a) => a.quiz_id === qz.id)
          );
          if (!repAttempt?.id) return [qz.id, null];
          try {
            const { data, error } = await supabase.rpc('get_attempt_review', {
              p_attempt_id: repAttempt.id,
            });
            if (error) return [qz.id, null];
            return [qz.id, data];
          } catch {
            return [qz.id, null];
          }
        })
      );
      for (const [qid, review] of reviewPairs) {
        if (review) reviewByQuizId[qid] = review;
      }
    }

    const report = buildMeetingReportData({
      student,
      course,
      meeting,
      topics,
      quizzes: meetingQuizzes,
      attempts,
      completedTopicIds,
      reviewByQuizId,
    });

    if (!bodyEl) return;
    bodyEl.innerHTML = renderMeetingReportHtml(report, { viewerRole });

    if (copyBtn) {
      copyBtn.disabled = false;
      copyBtn.addEventListener('click', async () => {
        const text = formatMeetingReportPlainText(report, { viewerRole });
        try {
          await navigator.clipboard.writeText(text);
          showToast(t('report.copiedToast'), 'success');
        } catch {
          showToast(t('report.copyFailedToast'), 'error');
        }
      });
    }

    if (printBtn) {
      printBtn.disabled = false;
      printBtn.addEventListener('click', () => {
        window.print();
      });
    }
  } catch (err) {
    if (bodyEl) {
      bodyEl.innerHTML = renderAlert(err?.message || t('report.loadError'), 'error');
    }
  }
}
