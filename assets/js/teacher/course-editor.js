import { CONFIG } from '../config.js';
import { requireAuth } from '../auth.js';
import { renderRichContent } from '../content-renderer.js';
import { onLanguageChange, t } from '../i18n.js';
import { bindLightbox } from '../lightbox.js';
import { createSignedMaterialUrl } from '../supabase-client.js';
import {
  ICONS,
  closeModal,
  openModal,
  renderAlert,
  renderConfigWarningBanner,
  renderEmptyState,
  renderLoadingState,
  renderShell,
  showToast,
} from '../ui.js';
import { escapeHtml, parseVideoEmbed } from '../utils.js';
import { openBlockModal, uploadSlotImage } from './block-editor-modal.js';
import { openCourseImportModal } from './course-importer.js';
import { openQuizBuilderModal } from './quiz-builder.js';

const BASE_PATH = '../..';

let ctx = null;
let courseId = null;
let state = {
  course: null,
  meetings: [],
  topics: [],
  blocks: [],
  quizzes: [],
  selectedTopicId: null,
};

async function loadCourseTree() {
  const editorEl = document.getElementById('editor-container');
  const alertEl = document.getElementById('page-alert');
  alertEl.innerHTML = '';
  editorEl.innerHTML = renderLoadingState(t('teacher.editor.loadingTree'));

  try {
    const { supabase } = ctx;

    const { data: course, error: cErr } = await supabase
      .from('courses')
      .select('*')
      .eq('id', courseId)
      .maybeSingle();

    if (cErr) throw cErr;
    if (!course) {
      state.course = null;
      document.getElementById('course-title').textContent = t('teacher.editor.notFoundTitle');
      editorEl.innerHTML = renderEmptyState(
        t('teacher.editor.notFoundTitle'),
        t('teacher.editor.notFoundDesc'),
        `<a class="btn btn-primary" href="./courses.html">${escapeHtml(t('teacher.editor.backCourseBtn'))}</a>`
      );
      return;
    }

    state.course = course;

    const { data: meetings, error: mErr } = await supabase
      .from('meetings')
      .select('*')
      .eq('course_id', courseId)
      .order('order_index', { ascending: true });
    if (mErr) throw mErr;
    state.meetings = meetings ?? [];

    const meetingIds = state.meetings.map((m) => m.id);
    if (meetingIds.length > 0) {
      const { data: topics, error: tErr } = await supabase
        .from('topics')
        .select('*')
        .in('meeting_id', meetingIds)
        .order('order_index', { ascending: true });
      if (tErr) throw tErr;
      state.topics = topics ?? [];
    } else {
      state.topics = [];
    }

    const topicIds = state.topics.map((t) => t.id);
    if (topicIds.length > 0) {
      const [blocksRes, quizzesRes] = await Promise.all([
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
      ]);
      if (blocksRes.error) throw blocksRes.error;
      if (quizzesRes.error) throw quizzesRes.error;
      state.blocks = blocksRes.data ?? [];
      state.quizzes = quizzesRes.data ?? [];
    } else {
      state.blocks = [];
      state.quizzes = [];
    }

    if (!state.selectedTopicId || !state.topics.some((t) => t.id === state.selectedTopicId)) {
      state.selectedTopicId = state.topics[0]?.id ?? null;
    }

    renderHeader();
    renderEditor();
  } catch (err) {
    alertEl.innerHTML = renderAlert(err?.message || t('teacher.editor.loadError'), 'error');
    editorEl.innerHTML = '';
  }
}

function renderHeader() {
  const { course } = state;
  document.getElementById('course-title').textContent = course.title;
  document.getElementById('course-subtitle').textContent = t('teacher.editor.subtitleMeta', {
    level: course.level,
    meetings: state.meetings.length,
    topics: state.topics.length,
  });

  const actionsEl = document.getElementById('course-header-actions');
  actionsEl.innerHTML = `
    <span class="badge ${course.is_published ? 'badge-success' : 'badge-warning'}">
      ${escapeHtml(course.is_published ? t('common.published') : t('common.draft'))}
    </span>
    <button type="button" class="btn btn-secondary btn-sm" id="open-import-json-btn">
      ${escapeHtml(t('teacher.editor.importJson'))}
    </button>
    <button type="button" class="btn btn-secondary btn-sm" id="toggle-publish-btn">
      ${escapeHtml(course.is_published ? t('teacher.editor.setDraft') : t('teacher.editor.publishCourse'))}
    </button>
  `;

  document.getElementById('open-import-json-btn')?.addEventListener('click', () => {
    openCourseImportModal({
      supabase: ctx.supabase,
      courseId: course.id,
      existingMeetingsCount: state.meetings.length,
      onImported: () => loadCourseTree(),
    });
  });

  document.getElementById('toggle-publish-btn')?.addEventListener('click', async () => {
    const { error } = await ctx.supabase
      .from('courses')
      .update({ is_published: !course.is_published })
      .eq('id', course.id);
    if (error) {
      showToast(error.message || t('teacher.editor.statusError'), 'error');
      return;
    }
    showToast(
      course.is_published ? t('teacher.editor.setDraftToast') : t('teacher.editor.publishedToast'),
      'success'
    );
    await loadCourseTree();
  });
}

function renderEditor() {
  const editorEl = document.getElementById('editor-container');

  editorEl.innerHTML = `
    <div class="course-workspace">
      <aside class="curriculum-panel">
        <div class="curriculum-header" style="display: flex; justify-content: space-between; align-items: center;">
          <strong class="text-sm">${escapeHtml(t('teacher.editor.treeTitle'))}</strong>
          <button type="button" class="btn btn-primary btn-sm" id="add-meeting-btn">${escapeHtml(t('teacher.editor.addMeetingBtn'))}</button>
        </div>
        <div id="curriculum-tree">
          ${
            state.meetings.length === 0
              ? `<div style="padding: 1.25rem;" class="text-sm text-secondary">${escapeHtml(t('teacher.editor.emptyMeetings'))}</div>`
              : state.meetings
                  .map((m) => {
                    const mTopics = state.topics.filter((tItem) => tItem.meeting_id === m.id);
                    return `
                      <div class="meeting-group">
                        <div class="meeting-toggle" style="cursor: default; flex-wrap: wrap;">
                          <div style="min-width: 0; flex: 1;">
                            <div style="display: flex; align-items: center; gap: 0.45rem; flex-wrap: wrap; margin-bottom: 0.15rem;">
                              <span class="text-xs text-muted">${escapeHtml(t('common.meeting'))} ${m.order_index}</span>
                              <button
                                type="button"
                                class="meeting-lock-btn ${m.is_locked ? 'locked' : ''}"
                                data-toggle-lock="${m.id}"
                                title="${escapeHtml(m.is_locked ? t('teacher.editor.unlockMeetingTitle') : t('teacher.editor.lockMeetingTitle'))}"
                              >
                                ${m.is_locked ? ICONS.lock : ICONS.unlock}
                                <span>${escapeHtml(m.is_locked ? t('common.locked') : t('common.unlocked'))}</span>
                              </button>
                            </div>
                            <div>${escapeHtml(m.title)}</div>
                          </div>
                          <div class="inline-actions">
                            <button type="button" class="btn btn-ghost btn-sm" data-add-topic="${m.id}" title="${escapeHtml(t('teacher.editor.addTopicTitle'))}">${escapeHtml(t('teacher.editor.addTopicBtn'))}</button>
                            <button type="button" class="btn btn-ghost btn-sm" data-edit-meeting="${m.id}">${escapeHtml(t('common.edit'))}</button>
                            <button type="button" class="btn btn-ghost btn-sm" data-del-meeting="${m.id}" style="color: var(--color-danger);">${escapeHtml(t('common.delete'))}</button>
                          </div>
                        </div>
                        <div class="topic-list">
                          ${
                            mTopics.length === 0
                              ? `<div class="text-xs text-muted" style="padding: 0.25rem 0.625rem;">${escapeHtml(t('teacher.editor.emptyTopics'))}</div>`
                              : mTopics
                                  .map((tItem) => {
                                    const active = tItem.id === state.selectedTopicId;
                                    const qCount = state.quizzes.filter((q) => q.topic_id === tItem.id).length;
                                    return `
                                      <button type="button" class="topic-btn ${active ? 'active' : ''}" data-select-topic="${tItem.id}">
                                        <span>${escapeHtml(tItem.title)}</span>
                                        ${qCount > 0 ? `<span class="badge badge-primary">${escapeHtml(t('teacher.editor.quizBadge', { count: qCount }))}</span>` : ''}
                                      </button>
                                    `;
                                  })
                                  .join('')
                          }
                        </div>
                      </div>
                    `;
                  })
                  .join('')
          }
        </div>
      </aside>

      <section class="reader-panel" id="topic-editor-panel"></section>
    </div>
  `;

  document.getElementById('add-meeting-btn')?.addEventListener('click', () => openMeetingModal());

  editorEl.querySelectorAll('[data-toggle-lock]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const m = state.meetings.find((item) => item.id === btn.dataset.toggleLock);
      if (!m) return;
      const nextLocked = !m.is_locked;
      btn.disabled = true;
      const { error } = await ctx.supabase
        .from('meetings')
        .update({ is_locked: nextLocked })
        .eq('id', m.id);
      if (error) {
        showToast(error.message || t('teacher.editor.lockError'), 'error');
        btn.disabled = false;
        return;
      }
      showToast(
        nextLocked ? t('teacher.editor.lockedToast') : t('teacher.editor.unlockedToast'),
        'success'
      );
      await loadCourseTree();
    });
  });

  editorEl.querySelectorAll('[data-add-topic]').forEach((btn) => {
    btn.addEventListener('click', () => openTopicModal(btn.dataset.addTopic));
  });

  editorEl.querySelectorAll('[data-edit-meeting]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const m = state.meetings.find((item) => item.id === btn.dataset.editMeeting);
      if (m) openMeetingModal(m);
    });
  });

  editorEl.querySelectorAll('[data-del-meeting]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!window.confirm(t('teacher.editor.confirmDeleteMeeting'))) return;
      const { error } = await ctx.supabase.from('meetings').delete().eq('id', btn.dataset.delMeeting);
      if (error) {
        showToast(error.message, 'error');
        return;
      }
      showToast(t('teacher.editor.deletedMeetingToast'), 'success');
      await loadCourseTree();
    });
  });

  editorEl.querySelectorAll('[data-select-topic]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedTopicId = btn.dataset.selectTopic;
      renderEditor();
    });
  });

  renderSelectedTopicPanel();
}

function renderSelectedTopicPanel() {
  const panel = document.getElementById('topic-editor-panel');
  if (!panel) return;

  const topic = state.topics.find((tItem) => tItem.id === state.selectedTopicId);
  if (!topic) {
    panel.innerHTML = renderEmptyState(
      t('teacher.editor.selectTopicTitle'),
      t('teacher.editor.selectTopicDesc')
    );
    return;
  }

  const meeting = state.meetings.find((m) => m.id === topic.meeting_id);
  const blocks = state.blocks.filter((b) => b.topic_id === topic.id);
  const quizzes = state.quizzes.filter((q) => q.topic_id === topic.id);

  panel.innerHTML = `
    <div class="reader-inner">
      <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 1rem; margin-bottom: 1rem;">
        <div>
          <div class="text-xs text-muted">${escapeHtml(meeting?.title || '')}</div>
          <h2>${escapeHtml(topic.title)}</h2>
          ${topic.description ? `<p class="text-sm text-secondary" style="margin-top: 0.25rem;">${escapeHtml(topic.description)}</p>` : ''}
        </div>
        <div class="inline-actions">
          <button type="button" class="btn btn-secondary btn-sm" id="edit-topic-btn">${escapeHtml(t('teacher.editor.editTopicBtn'))}</button>
          <button type="button" class="btn btn-danger btn-sm" id="del-topic-btn">${escapeHtml(t('teacher.editor.delTopicBtn'))}</button>
        </div>
      </div>

      <div class="divider"></div>

      <div class="toolbar">
        <h3>${escapeHtml(t('teacher.editor.materialsHeading', { count: blocks.length }))}</h3>
        <div class="inline-actions">
          <button type="button" class="btn btn-secondary btn-sm" data-add-block="text">${escapeHtml(t('teacher.editor.addText'))}</button>
          <button type="button" class="btn btn-secondary btn-sm" data-add-block="image">${escapeHtml(t('teacher.editor.addImage'))}</button>
          <button type="button" class="btn btn-secondary btn-sm" data-add-block="image_compare">${escapeHtml(t('teacher.editor.addCompare'))}</button>
          <button type="button" class="btn btn-secondary btn-sm" data-add-block="pdf">${escapeHtml(t('teacher.editor.addPdf'))}</button>
          <button type="button" class="btn btn-secondary btn-sm" data-add-block="video">${escapeHtml(t('teacher.editor.addVideo'))}</button>
        </div>
      </div>

      <div id="topic-blocks-list">
        ${
          blocks.length === 0
            ? renderEmptyState(t('teacher.editor.emptyBlocksTitle'), t('teacher.editor.emptyBlocksDesc'))
            : blocks
                .map(
                  (block, idx) => `
                  <div class="card" style="margin-bottom: 0.75rem;">
                    <div style="display: flex; justify-content: space-between; align-items: center; gap: 0.75rem; margin-bottom: 0.5rem;">
                      <div class="inline-actions">
                        <span class="badge badge-neutral">${escapeHtml(
                          block.block_type === 'image_compare'
                            ? 'BEFORE VS AFTER'
                            : block.block_type.toUpperCase()
                        )}</span>
                        <strong>${escapeHtml(block.title || t('teacher.editor.defaultBlockTitle', { num: idx + 1 }))}</strong>
                      </div>
                      <div class="inline-actions">
                        <button type="button" class="btn btn-secondary btn-sm" data-edit-block="${block.id}">${escapeHtml(t('common.edit'))}</button>
                        <button type="button" class="btn btn-danger btn-sm" data-del-block="${block.id}">${escapeHtml(t('common.delete'))}</button>
                      </div>
                    </div>
                    <div class="text-sm text-secondary" data-preview-block="${block.id}">
                      ${renderBlockPreviewSummary(block)}
                    </div>
                  </div>
                `
                )
                .join('')
        }
      </div>

      <div class="divider" style="margin: 1.5rem 0;"></div>

      <div class="toolbar">
        <div>
          <h3>${escapeHtml(t('teacher.editor.quizzesHeading', { count: quizzes.length }))}</h3>
          <p class="text-xs text-muted">${escapeHtml(t('teacher.editor.quizzesHint'))}</p>
        </div>
        <button type="button" class="btn btn-primary btn-sm" id="add-quiz-btn">${escapeHtml(t('teacher.editor.addQuizBtn'))}</button>
      </div>

      <div>
        ${
          quizzes.length === 0
            ? renderEmptyState(t('teacher.editor.emptyQuizzesTitle'), t('teacher.editor.emptyQuizzesDesc'))
            : quizzes
                .map(
                  (qz) => `
                  <div class="card" style="margin-bottom: 0.75rem; display: flex; justify-content: space-between; align-items: center; gap: 1rem; flex-wrap: wrap;">
                    <div>
                      <div class="inline-actions">
                        <strong>${escapeHtml(qz.title)}</strong>
                        <span class="badge ${qz.is_published ? 'badge-success' : 'badge-warning'}">
                          ${escapeHtml(qz.is_published ? t('common.active') : t('common.draft'))}
                        </span>
                      </div>
                      <div class="text-xs text-muted" style="margin-top: 0.25rem;">
                        ${escapeHtml(t('teacher.editor.passingLabel', { score: qz.passing_score }))}
                        ${qz.description ? ` • ${escapeHtml(qz.description)}` : ''}
                      </div>
                    </div>
                    <div class="inline-actions">
                      <button type="button" class="btn btn-primary btn-sm" data-manage-questions="${qz.id}">${escapeHtml(t('teacher.editor.manageQuestions'))}</button>
                      <button type="button" class="btn btn-secondary btn-sm" data-edit-quiz="${qz.id}">${escapeHtml(t('teacher.editor.editInfo'))}</button>
                      <button type="button" class="btn btn-danger btn-sm" data-del-quiz="${qz.id}">${escapeHtml(t('common.delete'))}</button>
                    </div>
                  </div>
                `
                )
                .join('')
        }
      </div>
    </div>
  `;

  document.getElementById('edit-topic-btn')?.addEventListener('click', () => openTopicModal(topic.meeting_id, topic));
  document.getElementById('del-topic-btn')?.addEventListener('click', async () => {
    if (!window.confirm(t('teacher.editor.confirmDeleteTopic'))) return;
    const { error } = await ctx.supabase.from('topics').delete().eq('id', topic.id);
    if (error) {
      showToast(error.message, 'error');
      return;
    }
    showToast(t('teacher.editor.deletedTopicToast'), 'success');
    await loadCourseTree();
  });

  panel.querySelectorAll('[data-add-block]').forEach((btn) => {
    btn.addEventListener('click', () => {
      openBlockModal({
        supabase: ctx.supabase,
        courseId,
        topicId: topic.id,
        blockType: btn.dataset.addBlock,
        nextOrder: blocks.length + 1,
        onSaved: () => loadCourseTree(),
      });
    });
  });

  panel.querySelectorAll('[data-edit-block]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const blk = blocks.find((b) => b.id === btn.dataset.editBlock);
      if (blk) {
        openBlockModal({
          supabase: ctx.supabase,
          courseId,
          topicId: topic.id,
          blockType: blk.block_type,
          existing: blk,
          nextOrder: blk.order_index,
          onSaved: () => loadCourseTree(),
        });
      }
    });
  });

  panel.querySelectorAll('[data-slot-upload]').forEach((input) => {
    input.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      const blk = blocks.find((b) => b.id === input.dataset.slotUpload);
      if (!file || !blk) return;
      const label = input.closest('label');
      if (label) label.textContent = t('common.uploading');
      await uploadSlotImage({
        supabase: ctx.supabase,
        courseId,
        block: blk,
        slotKey: input.dataset.slotKey || 'primary',
        file,
        onSaved: () => loadCourseTree(),
      });
    });
  });

  panel.querySelectorAll('[data-del-block]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const blk = blocks.find((b) => b.id === btn.dataset.delBlock);
      if (!blk || !window.confirm(t('teacher.editor.confirmDeleteBlock'))) return;
      const pathsToRemove = [blk.storage_path, blk.secondary_storage_path].filter(Boolean);
      if (pathsToRemove.length > 0) {
        await ctx.supabase.storage.from(CONFIG.STORAGE_BUCKET).remove(pathsToRemove);
      }
      const { error } = await ctx.supabase.from('content_blocks').delete().eq('id', blk.id);
      if (error) {
        showToast(error.message, 'error');
        return;
      }
      showToast(t('teacher.editor.deletedBlockToast'), 'success');
      await loadCourseTree();
    });
  });

  for (const block of blocks) {
    if (block.block_type === 'image' && block.storage_path) {
      hydrateTeacherImagePreview(block);
    } else if (
      block.block_type === 'image_compare' &&
      block.storage_path &&
      block.secondary_storage_path
    ) {
      hydrateTeacherComparePreview(block);
    }
  }

  document.getElementById('add-quiz-btn')?.addEventListener('click', () => openQuizModal(topic.id));

  panel.querySelectorAll('[data-edit-quiz]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const qz = quizzes.find((q) => q.id === btn.dataset.editQuiz);
      if (qz) openQuizModal(topic.id, qz);
    });
  });

  panel.querySelectorAll('[data-manage-questions]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const qz = quizzes.find((q) => q.id === btn.dataset.manageQuestions);
      if (qz) openQuizBuilderModal(ctx.supabase, qz, () => loadCourseTree());
    });
  });

  panel.querySelectorAll('[data-del-quiz]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!window.confirm(t('teacher.editor.confirmDeleteQuiz'))) return;
      const { error } = await ctx.supabase.from('quizzes').delete().eq('id', btn.dataset.delQuiz);
      if (error) {
        showToast(error.message, 'error');
        return;
      }
      showToast(t('teacher.editor.deletedQuizToast'), 'success');
      await loadCourseTree();
    });
  });
}

function renderBlockPreviewSummary(block) {
  const meta = block.meta && typeof block.meta === 'object' ? block.meta : {};

  if (block.block_type === 'text') {
    return renderRichContent(block.text_content, { allowCopy: true, basePath: BASE_PATH });
  }
  if (block.block_type === 'image') {
    if (!block.storage_path) {
      return `
        <div class="slot-upload-card">
          <div><span class="badge badge-warning">${escapeHtml(t('teacher.editor.slotEmptyBadge'))}</span></div>
          <div class="slot-upload-hint">${escapeHtml(meta.placeholder_hint || t('teacher.editor.slotEmptyDefaultHint'))}</div>
          <label class="btn btn-primary btn-sm" style="align-self: flex-start; cursor: pointer;">
            ${escapeHtml(t('teacher.editor.uploadImageNow'))}
            <input type="file" accept="image/*" class="sr-only" data-slot-upload="${block.id}" data-slot-key="primary" />
          </label>
        </div>
      `;
    }
    return `<div id="teacher-preview-${block.id}" class="text-xs text-muted">${escapeHtml(t('teacher.editor.loadingImagePreview'))}</div>`;
  }
  if (block.block_type === 'image_compare') {
    const missingBefore = !block.storage_path;
    const missingAfter = !block.secondary_storage_path;
    if (missingBefore || missingAfter) {
      const beforeLabel = meta.before_label || t('common.before');
      const afterLabel = meta.after_label || t('common.after');
      return `
        <div class="slot-upload-card">
          <div><span class="badge badge-warning">${escapeHtml(t('teacher.editor.compareIncompleteBadge'))}</span></div>
          <div class="slot-upload-hint">${escapeHtml(meta.placeholder_hint || t('teacher.editor.compareDefaultHint'))}</div>
          <div class="inline-actions">
            ${
              missingBefore
                ? `<label class="btn btn-primary btn-sm" style="cursor: pointer;">
                    ${escapeHtml(t('teacher.editor.uploadBeforeBtn', { label: beforeLabel }))}
                    <input type="file" accept="image/*" class="sr-only" data-slot-upload="${block.id}" data-slot-key="primary" />
                  </label>`
                : `<span class="badge badge-success">${escapeHtml(t('teacher.editor.beforeUploaded'))}</span>`
            }
            ${
              missingAfter
                ? `<label class="btn btn-primary btn-sm" style="cursor: pointer;">
                    ${escapeHtml(t('teacher.editor.uploadAfterBtn', { label: afterLabel }))}
                    <input type="file" accept="image/*" class="sr-only" data-slot-upload="${block.id}" data-slot-key="secondary" />
                  </label>`
                : `<span class="badge badge-success">${escapeHtml(t('teacher.editor.afterUploaded'))}</span>`
            }
          </div>
        </div>
      `;
    }
    return `<div id="teacher-preview-${block.id}" class="text-xs text-muted">${escapeHtml(t('teacher.editor.loadingComparePreview'))}</div>`;
  }
  if (block.block_type === 'video') {
    if (block.external_url) {
      const parsed = parseVideoEmbed(block.external_url);
      return `${escapeHtml(t('teacher.editor.videoLinkLabel', { provider: parsed?.provider || t('teacher.editor.externalProvider') }))} <a href="${escapeHtml(block.external_url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(block.external_url)}</a>`;
    }
    return `${escapeHtml(t('teacher.editor.videoStorageLabel'))} <code>${escapeHtml(block.storage_path || '-')}</code>`;
  }
  return `${escapeHtml(t('teacher.editor.privateStorageLabel'))} <code>${escapeHtml(block.storage_path || '-')}</code>`;
}

async function hydrateTeacherImagePreview(block) {
  const el = document.getElementById(`teacher-preview-${block.id}`);
  if (!el) return;
  try {
    const signedUrl = await createSignedMaterialUrl(block.storage_path, 3600);
    if (!signedUrl) return;
    el.innerHTML = `
      <img
        src="${escapeHtml(signedUrl)}"
        alt="${escapeHtml(block.title || t('lightbox.defaultAlt'))}"
        data-lightbox
        data-caption="${escapeHtml(block.meta?.caption || block.title || '')}"
        style="max-height: 180px; border-radius: 6px; border: 1px solid var(--border-subtle);"
      />
    `;
    bindLightbox(el);
  } catch {
    el.textContent = `File: ${block.storage_path}`;
  }
}

async function hydrateTeacherComparePreview(block) {
  const el = document.getElementById(`teacher-preview-${block.id}`);
  if (!el) return;
  try {
    const [beforeUrl, afterUrl] = await Promise.all([
      createSignedMaterialUrl(block.storage_path, 3600),
      createSignedMaterialUrl(block.secondary_storage_path, 3600),
    ]);
    if (!beforeUrl || !afterUrl) return;
    const beforeLabel = block.meta?.before_label || t('common.before');
    const afterLabel = block.meta?.after_label || t('common.after');
    el.innerHTML = `
      <div class="image-compare-grid">
        <div class="image-compare-item">
          <img src="${escapeHtml(beforeUrl)}" alt="${escapeHtml(beforeLabel)}" data-lightbox data-caption="${escapeHtml(beforeLabel)}" style="max-height: 160px;" />
          <div class="image-compare-label">${escapeHtml(beforeLabel)}</div>
        </div>
        <div class="image-compare-arrow" aria-hidden="true">→</div>
        <div class="image-compare-item">
          <img src="${escapeHtml(afterUrl)}" alt="${escapeHtml(afterLabel)}" data-lightbox data-caption="${escapeHtml(afterLabel)}" style="max-height: 160px;" />
          <div class="image-compare-label">${escapeHtml(afterLabel)}</div>
        </div>
      </div>
    `;
    bindLightbox(el);
  } catch {
    el.textContent = `Before: ${block.storage_path} | After: ${block.secondary_storage_path}`;
  }
}

function openMeetingModal(meeting = null) {
  const isEdit = Boolean(meeting);
  const nextOrder = state.meetings.length + 1;

  openModal({
    title: isEdit ? t('teacher.editor.editMeetingTitle') : t('teacher.editor.addMeetingTitle'),
    bodyHtml: `
      <form id="meeting-form" class="form-stack">
        <div id="modal-error"></div>
        <div class="form-group">
          <label class="form-label" for="meeting-title">${escapeHtml(t('teacher.editor.meetingTitleLabel'))}</label>
          <input class="input" type="text" id="meeting-title" value="${escapeHtml(meeting?.title || '')}" placeholder="${escapeHtml(t('teacher.editor.meetingTitlePlaceholder'))}" required />
        </div>
        <div class="form-group">
          <label class="form-label" for="meeting-order">${escapeHtml(t('teacher.editor.orderLabel'))}</label>
          <input class="input" type="number" min="1" id="meeting-order" value="${meeting?.order_index ?? nextOrder}" required />
        </div>
        <div class="form-group">
          <label class="form-label" for="meeting-desc">${escapeHtml(t('teacher.editor.descOptionalLabel'))}</label>
          <textarea class="textarea" id="meeting-desc" style="min-height: 75px;">${escapeHtml(meeting?.description || '')}</textarea>
        </div>
        <div class="modal-footer" style="padding: 0; border: 0; margin-top: 0.5rem;">
          <button type="button" class="btn btn-secondary" id="cancel-modal-btn">${escapeHtml(t('common.cancel'))}</button>
          <button type="submit" class="btn btn-primary" id="save-meeting-btn">${escapeHtml(t('common.save'))}</button>
        </div>
      </form>
    `,
  });

  document.getElementById('cancel-modal-btn')?.addEventListener('click', closeModal);
  document.getElementById('meeting-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = document.getElementById('modal-error');
    const saveBtn = document.getElementById('save-meeting-btn');
    const title = document.getElementById('meeting-title').value.trim();
    const orderIndex = Number(document.getElementById('meeting-order').value || 1);
    const description = document.getElementById('meeting-desc').value.trim();

    if (!title) {
      errBox.innerHTML = renderAlert(t('teacher.editor.meetingTitleRequired'), 'error');
      return;
    }

    saveBtn.disabled = true;
    saveBtn.textContent = t('common.saving');

    try {
      const payload = { course_id: courseId, title, order_index: orderIndex, description };
      const { error } = isEdit
        ? await ctx.supabase.from('meetings').update(payload).eq('id', meeting.id)
        : await ctx.supabase.from('meetings').insert(payload);
      if (error) throw error;
      closeModal();
      showToast(t('teacher.editor.meetingSavedToast'), 'success');
      await loadCourseTree();
    } catch (err) {
      errBox.innerHTML = renderAlert(err.message, 'error');
      saveBtn.disabled = false;
      saveBtn.textContent = t('common.save');
    }
  });
}

function openTopicModal(meetingId, topic = null) {
  const isEdit = Boolean(topic);
  const mTopics = state.topics.filter((tItem) => tItem.meeting_id === meetingId);
  const nextOrder = mTopics.length + 1;

  openModal({
    title: isEdit ? t('teacher.editor.editTopicTitle') : t('teacher.editor.addTopicModalTitle'),
    bodyHtml: `
      <form id="topic-form" class="form-stack">
        <div id="modal-error"></div>
        <div class="form-group">
          <label class="form-label" for="topic-title">${escapeHtml(t('teacher.editor.topicTitleLabel'))}</label>
          <input class="input" type="text" id="topic-title" value="${escapeHtml(topic?.title || '')}" placeholder="${escapeHtml(t('teacher.editor.topicTitlePlaceholder'))}" required />
        </div>
        <div class="form-group">
          <label class="form-label" for="topic-order">${escapeHtml(t('teacher.editor.orderLabel'))}</label>
          <input class="input" type="number" min="1" id="topic-order" value="${topic?.order_index ?? nextOrder}" required />
        </div>
        <div class="form-group">
          <label class="form-label" for="topic-desc">${escapeHtml(t('teacher.editor.topicSummaryLabel'))}</label>
          <textarea class="textarea" id="topic-desc" style="min-height: 75px;">${escapeHtml(topic?.description || '')}</textarea>
        </div>
        <div class="modal-footer" style="padding: 0; border: 0; margin-top: 0.5rem;">
          <button type="button" class="btn btn-secondary" id="cancel-modal-btn">${escapeHtml(t('common.cancel'))}</button>
          <button type="submit" class="btn btn-primary" id="save-topic-btn">${escapeHtml(t('common.save'))}</button>
        </div>
      </form>
    `,
  });

  document.getElementById('cancel-modal-btn')?.addEventListener('click', closeModal);
  document.getElementById('topic-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = document.getElementById('modal-error');
    const saveBtn = document.getElementById('save-topic-btn');
    const title = document.getElementById('topic-title').value.trim();
    const orderIndex = Number(document.getElementById('topic-order').value || 1);
    const description = document.getElementById('topic-desc').value.trim();

    if (!title) {
      errBox.innerHTML = renderAlert(t('teacher.editor.topicTitleRequired'), 'error');
      return;
    }

    saveBtn.disabled = true;
    saveBtn.textContent = t('common.saving');

    try {
      const payload = { meeting_id: meetingId, title, order_index: orderIndex, description };
      if (isEdit) {
        const { error } = await ctx.supabase.from('topics').update(payload).eq('id', topic.id);
        if (error) throw error;
      } else {
        const { data, error } = await ctx.supabase.from('topics').insert(payload).select('id').single();
        if (error) throw error;
        state.selectedTopicId = data.id;
      }
      closeModal();
      showToast(t('teacher.editor.topicSavedToast'), 'success');
      await loadCourseTree();
    } catch (err) {
      errBox.innerHTML = renderAlert(err.message, 'error');
      saveBtn.disabled = false;
      saveBtn.textContent = t('common.save');
    }
  });
}

function openQuizModal(topicId, quiz = null) {
  const isEdit = Boolean(quiz);
  const tQuizzes = state.quizzes.filter((q) => q.topic_id === topicId);
  const nextOrder = quiz?.order_index ?? tQuizzes.length + 1;

  openModal({
    title: isEdit ? t('teacher.editor.editQuizTitle') : t('teacher.editor.addQuizTitle'),
    bodyHtml: `
      <form id="quiz-info-form" class="form-stack">
        <div id="modal-error"></div>
        <div class="form-group">
          <label class="form-label" for="qz-title">${escapeHtml(t('teacher.editor.quizTitleLabel'))}</label>
          <input class="input" type="text" id="qz-title" value="${escapeHtml(quiz?.title || '')}" placeholder="${escapeHtml(t('teacher.editor.quizTitlePlaceholder'))}" required />
        </div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label" for="qz-passing">${escapeHtml(t('teacher.editor.quizPassingLabel'))}</label>
            <input class="input" type="number" min="0" max="100" id="qz-passing" value="${quiz?.passing_score ?? CONFIG.DEFAULT_PASSING_SCORE}" required />
          </div>
          <div class="form-group">
            <label class="form-label" for="qz-order">${escapeHtml(t('teacher.editor.orderLabel'))}</label>
            <input class="input" type="number" min="1" id="qz-order" value="${nextOrder}" required />
          </div>
        </div>
        <div class="form-group">
          <label class="form-label" for="qz-desc">${escapeHtml(t('teacher.editor.quizDescLabel'))}</label>
          <textarea class="textarea" id="qz-desc" style="min-height: 75px;">${escapeHtml(quiz?.description || '')}</textarea>
        </div>
        <label class="quiz-option-label" style="margin-top: 0;">
          <input type="checkbox" id="qz-published" ${quiz ? (quiz.is_published ? 'checked' : '') : 'checked'} />
          <span>${escapeHtml(t('teacher.editor.quizActiveCheck'))}</span>
        </label>
        <div class="modal-footer" style="padding: 0; border: 0; margin-top: 0.5rem;">
          <button type="button" class="btn btn-secondary" id="cancel-modal-btn">${escapeHtml(t('common.cancel'))}</button>
          <button type="submit" class="btn btn-primary" id="save-qz-btn">${escapeHtml(t('teacher.editor.saveQuizBtn'))}</button>
        </div>
      </form>
    `,
  });

  document.getElementById('cancel-modal-btn')?.addEventListener('click', closeModal);
  document.getElementById('quiz-info-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = document.getElementById('modal-error');
    const saveBtn = document.getElementById('save-qz-btn');

    const title = document.getElementById('qz-title').value.trim();
    const passingScore = Number(document.getElementById('qz-passing').value ?? 70);
    const orderIndex = Number(document.getElementById('qz-order').value || 1);
    const description = document.getElementById('qz-desc').value.trim();
    const isPublished = document.getElementById('qz-published').checked;

    if (!title) {
      errBox.innerHTML = renderAlert(t('teacher.editor.quizTitleRequired'), 'error');
      return;
    }

    saveBtn.disabled = true;
    saveBtn.textContent = t('common.saving');

    try {
      const payload = {
        topic_id: topicId,
        title,
        passing_score: passingScore,
        order_index: orderIndex,
        description,
        is_published: isPublished,
      };

      const { error } = isEdit
        ? await ctx.supabase.from('quizzes').update(payload).eq('id', quiz.id)
        : await ctx.supabase.from('quizzes').insert(payload);

      if (error) throw error;
      closeModal();
      showToast(t('teacher.editor.quizSavedToast'), 'success');
      await loadCourseTree();
    } catch (err) {
      errBox.innerHTML = renderAlert(err.message, 'error');
      saveBtn.disabled = false;
      saveBtn.textContent = t('teacher.editor.saveQuizBtn');
    }
  });
}

async function init() {
  ctx = await requireAuth({ role: 'teacher', basePath: BASE_PATH });
  if (!ctx) return;

  renderShell({
    basePath: BASE_PATH,
    role: 'teacher',
    activeNav: 'courses',
    profile: ctx.profile,
  });

  const alertEl = document.getElementById('page-alert');
  const editorEl = document.getElementById('editor-container');

  onLanguageChange(() => {
    if (ctx.notConfigured) {
      renderConfigWarningBanner(alertEl);
      editorEl.innerHTML = renderEmptyState(
        t('common.configRequiredTitle'),
        t('teacher.editor.configDesc')
      );
      return;
    }
    if (!courseId) {
      document.getElementById('course-title').textContent = t('teacher.editor.notSelectedTitle');
      editorEl.innerHTML = renderEmptyState(
        t('teacher.editor.notSelectedTitle'),
        t('teacher.editor.notSelectedDesc'),
        `<a class="btn btn-primary" href="./courses.html">${escapeHtml(t('teacher.editor.chooseCourse'))}</a>`
      );
      return;
    }
    if (!state.course) {
      document.getElementById('course-title').textContent = t('teacher.editor.notFoundTitle');
      editorEl.innerHTML = renderEmptyState(
        t('teacher.editor.notFoundTitle'),
        t('teacher.editor.notFoundDesc'),
        `<a class="btn btn-primary" href="./courses.html">${escapeHtml(t('teacher.editor.backCourseBtn'))}</a>`
      );
      return;
    }
    renderHeader();
    renderEditor();
  });

  if (ctx.notConfigured) {
    renderConfigWarningBanner(alertEl);
    editorEl.innerHTML = renderEmptyState(
      t('common.configRequiredTitle'),
      t('teacher.editor.configDesc')
    );
    return;
  }

  const params = new URLSearchParams(window.location.search);
  courseId = params.get('courseId');

  if (!courseId) {
    document.getElementById('course-title').textContent = t('teacher.editor.notSelectedTitle');
    editorEl.innerHTML = renderEmptyState(
      t('teacher.editor.notSelectedTitle'),
      t('teacher.editor.notSelectedDesc'),
      `<a class="btn btn-primary" href="./courses.html">${escapeHtml(t('teacher.editor.chooseCourse'))}</a>`
    );
    return;
  }

  await loadCourseTree();
}

init();
