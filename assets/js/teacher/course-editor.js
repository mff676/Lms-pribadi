import { CONFIG } from '../config.js';
import { requireAuth } from '../auth.js';
import { renderRichContent } from '../content-renderer.js';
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
  editorEl.innerHTML = renderLoadingState('Memuat struktur course...');

  try {
    const { supabase } = ctx;

    const { data: course, error: cErr } = await supabase
      .from('courses')
      .select('*')
      .eq('id', courseId)
      .maybeSingle();

    if (cErr) throw cErr;
    if (!course) {
      document.getElementById('course-title').textContent = 'Course tidak ditemukan';
      editorEl.innerHTML = renderEmptyState(
        'Course tidak ditemukan',
        'Periksa kembali URL atau kembali ke daftar course.',
        `<a class="btn btn-primary" href="./courses.html">Kembali ke Course</a>`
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
    alertEl.innerHTML = renderAlert(err?.message || 'Gagal memuat editor course.', 'error');
    editorEl.innerHTML = '';
  }
}

function renderHeader() {
  const { course } = state;
  document.getElementById('course-title').textContent = course.title;
  document.getElementById('course-subtitle').textContent = `${course.level} • ${state.meetings.length} Meeting • ${state.topics.length} Topic`;

  const actionsEl = document.getElementById('course-header-actions');
  actionsEl.innerHTML = `
    <span class="badge ${course.is_published ? 'badge-success' : 'badge-warning'}">
      ${course.is_published ? 'Dipublikasikan' : 'Draft'}
    </span>
    <button type="button" class="btn btn-secondary btn-sm" id="open-import-json-btn">
      Import JSON
    </button>
    <button type="button" class="btn btn-secondary btn-sm" id="toggle-publish-btn">
      ${course.is_published ? 'Jadikan Draft' : 'Publikasikan Course'}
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
      showToast(error.message || 'Gagal memperbarui status.', 'error');
      return;
    }
    showToast(
      course.is_published ? 'Course diubah ke Draft.' : 'Course dipublikasikan ke siswa.',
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
          <strong class="text-sm">Struktur Meeting & Topic</strong>
          <button type="button" class="btn btn-primary btn-sm" id="add-meeting-btn">+ Meeting</button>
        </div>
        <div id="curriculum-tree">
          ${
            state.meetings.length === 0
              ? `<div style="padding: 1.25rem;" class="text-sm text-secondary">Belum ada meeting. Klik "+ Meeting" untuk mulai menyusun materi.</div>`
              : state.meetings
                  .map((m) => {
                    const mTopics = state.topics.filter((t) => t.meeting_id === m.id);
                    return `
                      <div class="meeting-group">
                        <div class="meeting-toggle" style="cursor: default; flex-wrap: wrap;">
                          <div style="min-width: 0; flex: 1;">
                            <div style="display: flex; align-items: center; gap: 0.45rem; flex-wrap: wrap; margin-bottom: 0.15rem;">
                              <span class="text-xs text-muted">Meeting ${m.order_index}</span>
                              <button
                                type="button"
                                class="meeting-lock-btn ${m.is_locked ? 'locked' : ''}"
                                data-toggle-lock="${m.id}"
                                title="${m.is_locked ? 'Buka Meeting untuk siswa' : 'Kunci Meeting agar belum bisa dibuka siswa'}"
                              >
                                ${m.is_locked ? ICONS.lock : ICONS.unlock}
                                <span>${m.is_locked ? 'Terkunci' : 'Terbuka'}</span>
                              </button>
                            </div>
                            <div>${escapeHtml(m.title)}</div>
                          </div>
                          <div class="inline-actions">
                            <button type="button" class="btn btn-ghost btn-sm" data-add-topic="${m.id}" title="Tambah Topic">+ Topic</button>
                            <button type="button" class="btn btn-ghost btn-sm" data-edit-meeting="${m.id}">Edit</button>
                            <button type="button" class="btn btn-ghost btn-sm" data-del-meeting="${m.id}" style="color: var(--color-danger);">Hapus</button>
                          </div>
                        </div>
                        <div class="topic-list">
                          ${
                            mTopics.length === 0
                              ? `<div class="text-xs text-muted" style="padding: 0.25rem 0.625rem;">Belum ada topic</div>`
                              : mTopics
                                  .map((t) => {
                                    const active = t.id === state.selectedTopicId;
                                    const qCount = state.quizzes.filter((q) => q.topic_id === t.id).length;
                                    return `
                                      <button type="button" class="topic-btn ${active ? 'active' : ''}" data-select-topic="${t.id}">
                                        <span>${escapeHtml(t.title)}</span>
                                        ${qCount > 0 ? `<span class="badge badge-primary">${qCount} Kuis</span>` : ''}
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
        showToast(error.message || 'Gagal mengubah status kunci meeting.', 'error');
        btn.disabled = false;
        return;
      }
      showToast(
        nextLocked ? 'Meeting dikunci untuk siswa.' : 'Meeting dibuka untuk siswa.',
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
      if (!window.confirm('Hapus meeting ini beserta semua topic, materi, dan kuis di dalamnya?')) return;
      const { error } = await ctx.supabase.from('meetings').delete().eq('id', btn.dataset.delMeeting);
      if (error) {
        showToast(error.message, 'error');
        return;
      }
      showToast('Meeting dihapus.', 'success');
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

  const topic = state.topics.find((t) => t.id === state.selectedTopicId);
  if (!topic) {
    panel.innerHTML = renderEmptyState(
      'Pilih atau buat Topic',
      'Pilih salah satu Topic di panel kiri untuk menambahkan materi (teks, gambar, PDF, video) dan kuis.'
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
          <button type="button" class="btn btn-secondary btn-sm" id="edit-topic-btn">Edit Topic</button>
          <button type="button" class="btn btn-danger btn-sm" id="del-topic-btn">Hapus Topic</button>
        </div>
      </div>

      <div class="divider"></div>

      <div class="toolbar">
        <h3>Materi Pembelajaran (${blocks.length})</h3>
        <div class="inline-actions">
          <button type="button" class="btn btn-secondary btn-sm" data-add-block="text">+ Teks</button>
          <button type="button" class="btn btn-secondary btn-sm" data-add-block="image">+ Gambar</button>
          <button type="button" class="btn btn-secondary btn-sm" data-add-block="image_compare">+ Before vs After</button>
          <button type="button" class="btn btn-secondary btn-sm" data-add-block="pdf">+ PDF</button>
          <button type="button" class="btn btn-secondary btn-sm" data-add-block="video">+ Video</button>
        </div>
      </div>

      <div id="topic-blocks-list">
        ${
          blocks.length === 0
            ? renderEmptyState('Belum ada materi', 'Tambahkan blok teks, gambar, perbandingan Before vs After, PDF, atau link video YouTube unlisted.')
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
                        <strong>${escapeHtml(block.title || `Materi #${idx + 1}`)}</strong>
                      </div>
                      <div class="inline-actions">
                        <button type="button" class="btn btn-secondary btn-sm" data-edit-block="${block.id}">Edit</button>
                        <button type="button" class="btn btn-danger btn-sm" data-del-block="${block.id}">Hapus</button>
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
          <h3>Kuis pada Topic Ini (${quizzes.length})</h3>
          <p class="text-xs text-muted">Satu topic dapat memiliki lebih dari satu kuis. Progres dihitung dari kelulusan kuis.</p>
        </div>
        <button type="button" class="btn btn-primary btn-sm" id="add-quiz-btn">+ Tambah Kuis</button>
      </div>

      <div>
        ${
          quizzes.length === 0
            ? renderEmptyState('Belum ada kuis', 'Tambahkan kuis pilihan ganda untuk mengukur pemahaman siswa pada topic ini.')
            : quizzes
                .map(
                  (qz) => `
                  <div class="card" style="margin-bottom: 0.75rem; display: flex; justify-content: space-between; align-items: center; gap: 1rem; flex-wrap: wrap;">
                    <div>
                      <div class="inline-actions">
                        <strong>${escapeHtml(qz.title)}</strong>
                        <span class="badge ${qz.is_published ? 'badge-success' : 'badge-warning'}">
                          ${qz.is_published ? 'Aktif' : 'Draft'}
                        </span>
                      </div>
                      <div class="text-xs text-muted" style="margin-top: 0.25rem;">
                        Nilai minimal lulus: ${qz.passing_score}
                        ${qz.description ? ` • ${escapeHtml(qz.description)}` : ''}
                      </div>
                    </div>
                    <div class="inline-actions">
                      <button type="button" class="btn btn-primary btn-sm" data-manage-questions="${qz.id}">Kelola Soal</button>
                      <button type="button" class="btn btn-secondary btn-sm" data-edit-quiz="${qz.id}">Edit Info</button>
                      <button type="button" class="btn btn-danger btn-sm" data-del-quiz="${qz.id}">Hapus</button>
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
    if (!window.confirm('Hapus topic ini beserta materi dan kuis di dalamnya?')) return;
    const { error } = await ctx.supabase.from('topics').delete().eq('id', topic.id);
    if (error) {
      showToast(error.message, 'error');
      return;
    }
    showToast('Topic dihapus.', 'success');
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
      if (label) label.textContent = 'Mengupload...';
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
      if (!blk || !window.confirm('Hapus blok materi ini?')) return;
      const pathsToRemove = [blk.storage_path, blk.secondary_storage_path].filter(Boolean);
      if (pathsToRemove.length > 0) {
        await ctx.supabase.storage.from(CONFIG.STORAGE_BUCKET).remove(pathsToRemove);
      }
      const { error } = await ctx.supabase.from('content_blocks').delete().eq('id', blk.id);
      if (error) {
        showToast(error.message, 'error');
        return;
      }
      showToast('Materi dihapus.', 'success');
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
      if (!window.confirm('Hapus kuis ini beserta semua soal dan riwayat pengerjaan?')) return;
      const { error } = await ctx.supabase.from('quizzes').delete().eq('id', btn.dataset.delQuiz);
      if (error) {
        showToast(error.message, 'error');
        return;
      }
      showToast('Kuis dihapus.', 'success');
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
          <div><span class="badge badge-warning">Slot Gambar Kosong</span></div>
          <div class="slot-upload-hint">${escapeHtml(meta.placeholder_hint || 'Belum ada gambar yang diupload untuk blok ini.')}</div>
          <label class="btn btn-primary btn-sm" style="align-self: flex-start; cursor: pointer;">
            Upload Gambar Sekarang
            <input type="file" accept="image/*" class="sr-only" data-slot-upload="${block.id}" data-slot-key="primary" />
          </label>
        </div>
      `;
    }
    return `<div id="teacher-preview-${block.id}" class="text-xs text-muted">Memuat pratinjau gambar...</div>`;
  }
  if (block.block_type === 'image_compare') {
    const missingBefore = !block.storage_path;
    const missingAfter = !block.secondary_storage_path;
    if (missingBefore || missingAfter) {
      const beforeLabel = meta.before_label || 'Sebelum';
      const afterLabel = meta.after_label || 'Sesudah';
      return `
        <div class="slot-upload-card">
          <div><span class="badge badge-warning">Slot Before vs After Belum Lengkap</span></div>
          <div class="slot-upload-hint">${escapeHtml(meta.placeholder_hint || 'Upload gambar Before dan After untuk blok perbandingan ini.')}</div>
          <div class="inline-actions">
            ${
              missingBefore
                ? `<label class="btn btn-primary btn-sm" style="cursor: pointer;">
                    Upload Gambar Before (${escapeHtml(beforeLabel)})
                    <input type="file" accept="image/*" class="sr-only" data-slot-upload="${block.id}" data-slot-key="primary" />
                  </label>`
                : `<span class="badge badge-success">Before terupload</span>`
            }
            ${
              missingAfter
                ? `<label class="btn btn-primary btn-sm" style="cursor: pointer;">
                    Upload Gambar After (${escapeHtml(afterLabel)})
                    <input type="file" accept="image/*" class="sr-only" data-slot-upload="${block.id}" data-slot-key="secondary" />
                  </label>`
                : `<span class="badge badge-success">After terupload</span>`
            }
          </div>
        </div>
      `;
    }
    return `<div id="teacher-preview-${block.id}" class="text-xs text-muted">Memuat pratinjau Before vs After...</div>`;
  }
  if (block.block_type === 'video') {
    if (block.external_url) {
      const parsed = parseVideoEmbed(block.external_url);
      return `Link video (${escapeHtml(parsed?.provider || 'eksternal')}): <a href="${escapeHtml(block.external_url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(block.external_url)}</a>`;
    }
    return `File video di Storage: <code>${escapeHtml(block.storage_path || '-')}</code>`;
  }
  return `File privat di Storage: <code>${escapeHtml(block.storage_path || '-')}</code>`;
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
        alt="${escapeHtml(block.title || 'Gambar Materi')}"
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
    const beforeLabel = block.meta?.before_label || 'Sebelum';
    const afterLabel = block.meta?.after_label || 'Sesudah';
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
    title: isEdit ? 'Edit Meeting' : 'Tambah Meeting',
    bodyHtml: `
      <form id="meeting-form" class="form-stack">
        <div id="modal-error"></div>
        <div class="form-group">
          <label class="form-label" for="meeting-title">Judul Meeting</label>
          <input class="input" type="text" id="meeting-title" value="${escapeHtml(meeting?.title || '')}" placeholder="Contoh: Meeting 1: Introduction to GameMaker" required />
        </div>
        <div class="form-group">
          <label class="form-label" for="meeting-order">Urutan</label>
          <input class="input" type="number" min="1" id="meeting-order" value="${meeting?.order_index ?? nextOrder}" required />
        </div>
        <div class="form-group">
          <label class="form-label" for="meeting-desc">Deskripsi (opsional)</label>
          <textarea class="textarea" id="meeting-desc" style="min-height: 75px;">${escapeHtml(meeting?.description || '')}</textarea>
        </div>
        <div class="modal-footer" style="padding: 0; border: 0; margin-top: 0.5rem;">
          <button type="button" class="btn btn-secondary" id="cancel-modal-btn">Batal</button>
          <button type="submit" class="btn btn-primary" id="save-meeting-btn">Simpan</button>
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
      errBox.innerHTML = renderAlert('Judul meeting wajib diisi.', 'error');
      return;
    }

    saveBtn.disabled = true;
    saveBtn.textContent = 'Menyimpan...';

    try {
      const payload = { course_id: courseId, title, order_index: orderIndex, description };
      const { error } = isEdit
        ? await ctx.supabase.from('meetings').update(payload).eq('id', meeting.id)
        : await ctx.supabase.from('meetings').insert(payload);
      if (error) throw error;
      closeModal();
      showToast('Meeting berhasil disimpan.', 'success');
      await loadCourseTree();
    } catch (err) {
      errBox.innerHTML = renderAlert(err.message, 'error');
      saveBtn.disabled = false;
      saveBtn.textContent = 'Simpan';
    }
  });
}

function openTopicModal(meetingId, topic = null) {
  const isEdit = Boolean(topic);
  const mTopics = state.topics.filter((t) => t.meeting_id === meetingId);
  const nextOrder = mTopics.length + 1;

  openModal({
    title: isEdit ? 'Edit Topic' : 'Tambah Topic',
    bodyHtml: `
      <form id="topic-form" class="form-stack">
        <div id="modal-error"></div>
        <div class="form-group">
          <label class="form-label" for="topic-title">Judul Topic</label>
          <input class="input" type="text" id="topic-title" value="${escapeHtml(topic?.title || '')}" placeholder="Contoh: Mengenal Room dan Object" required />
        </div>
        <div class="form-group">
          <label class="form-label" for="topic-order">Urutan</label>
          <input class="input" type="number" min="1" id="topic-order" value="${topic?.order_index ?? nextOrder}" required />
        </div>
        <div class="form-group">
          <label class="form-label" for="topic-desc">Ringkasan Topic (opsional)</label>
          <textarea class="textarea" id="topic-desc" style="min-height: 75px;">${escapeHtml(topic?.description || '')}</textarea>
        </div>
        <div class="modal-footer" style="padding: 0; border: 0; margin-top: 0.5rem;">
          <button type="button" class="btn btn-secondary" id="cancel-modal-btn">Batal</button>
          <button type="submit" class="btn btn-primary" id="save-topic-btn">Simpan</button>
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
      errBox.innerHTML = renderAlert('Judul topic wajib diisi.', 'error');
      return;
    }

    saveBtn.disabled = true;
    saveBtn.textContent = 'Menyimpan...';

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
      showToast('Topic berhasil disimpan.', 'success');
      await loadCourseTree();
    } catch (err) {
      errBox.innerHTML = renderAlert(err.message, 'error');
      saveBtn.disabled = false;
      saveBtn.textContent = 'Simpan';
    }
  });
}

function openQuizModal(topicId, quiz = null) {
  const isEdit = Boolean(quiz);
  const tQuizzes = state.quizzes.filter((q) => q.topic_id === topicId);
  const nextOrder = quiz?.order_index ?? tQuizzes.length + 1;

  openModal({
    title: isEdit ? 'Edit Informasi Kuis' : 'Tambah Kuis Baru',
    bodyHtml: `
      <form id="quiz-info-form" class="form-stack">
        <div id="modal-error"></div>
        <div class="form-group">
          <label class="form-label" for="qz-title">Judul Kuis</label>
          <input class="input" type="text" id="qz-title" value="${escapeHtml(quiz?.title || '')}" placeholder="Contoh: Kuis Pemahaman Object & Event" required />
        </div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label" for="qz-passing">Nilai Minimal Lulus (KKM)</label>
            <input class="input" type="number" min="0" max="100" id="qz-passing" value="${quiz?.passing_score ?? CONFIG.DEFAULT_PASSING_SCORE}" required />
          </div>
          <div class="form-group">
            <label class="form-label" for="qz-order">Urutan</label>
            <input class="input" type="number" min="1" id="qz-order" value="${nextOrder}" required />
          </div>
        </div>
        <div class="form-group">
          <label class="form-label" for="qz-desc">Instruksi / Deskripsi (opsional)</label>
          <textarea class="textarea" id="qz-desc" style="min-height: 75px;">${escapeHtml(quiz?.description || '')}</textarea>
        </div>
        <label class="quiz-option-label" style="margin-top: 0;">
          <input type="checkbox" id="qz-published" ${quiz ? (quiz.is_published ? 'checked' : '') : 'checked'} />
          <span>Aktifkan kuis agar dapat dikerjakan siswa</span>
        </label>
        <div class="modal-footer" style="padding: 0; border: 0; margin-top: 0.5rem;">
          <button type="button" class="btn btn-secondary" id="cancel-modal-btn">Batal</button>
          <button type="submit" class="btn btn-primary" id="save-qz-btn">Simpan Kuis</button>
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
      errBox.innerHTML = renderAlert('Judul kuis wajib diisi.', 'error');
      return;
    }

    saveBtn.disabled = true;
    saveBtn.textContent = 'Menyimpan...';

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
      showToast('Informasi kuis disimpan.', 'success');
      await loadCourseTree();
    } catch (err) {
      errBox.innerHTML = renderAlert(err.message, 'error');
      saveBtn.disabled = false;
      saveBtn.textContent = 'Simpan Kuis';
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

  if (ctx.notConfigured) {
    renderConfigWarningBanner(alertEl);
    editorEl.innerHTML = renderEmptyState(
      'Menunggu Konfigurasi Supabase',
      'Isi assets/js/config.js terlebih dahulu untuk mengedit course.'
    );
    return;
  }

  const params = new URLSearchParams(window.location.search);
  courseId = params.get('courseId');

  if (!courseId) {
    document.getElementById('course-title').textContent = 'Course belum dipilih';
    editorEl.innerHTML = renderEmptyState(
      'Course belum dipilih',
      'Pilih salah satu course dari halaman Course & Materi.',
      `<a class="btn btn-primary" href="./courses.html">Pilih Course</a>`
    );
    return;
  }

  await loadCourseTree();
}

init();
