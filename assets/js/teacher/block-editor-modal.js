import { CONFIG } from '../config.js';
import {
  bindAntiCopyGuards,
  findEmptyGmlExplanations,
  renderRichContent,
} from '../content-renderer.js';
import { t } from '../i18n.js';
import { bindLightbox } from '../lightbox.js';
import { closeModal, openModal, renderAlert, showToast } from '../ui.js';
import { escapeHtml, parseVideoEmbed, sanitizeFileName } from '../utils.js';

const QUICK_TEMPLATES = {
  vocab: [
    ':::vocab',
    'term: NAMA_ISTILAH',
    'desc: Penjelasan singkat istilah dalam 1-2 kalimat.',
    ':::',
  ].join('\n'),
  gml: [
    ':::gml',
    '```gml',
    'if (!instance_place(x, y - 4, obj_wall)) {',
    '    y += -4;',
    '}',
    '```',
    '@explain',
    '- `instance_place(...)`: Mengecek apakah ada tembok sebelum bergerak.',
    ':::',
  ].join('\n'),
  table: [
    '| Tombol | Aksi | Rumus |',
    '| --- | --- | --- |',
    '| [[W]] | Naik ke atas | `y += -4` |',
    '| [[S]] | Turun ke bawah | `y += 4` |',
  ].join('\n'),
  shortcut: '[[F5]]',
  mission: [':::mission', 'Tuliskan misi belajar hari ini untuk siswa.', ':::'].join('\n'),
  tip: [':::tip', 'Tuliskan tips singkat atau pengingat penting.', ':::'].join('\n'),
};

function insertAtCursor(textarea, snippet) {
  const start = textarea.selectionStart ?? textarea.value.length;
  const end = textarea.selectionEnd ?? textarea.value.length;
  const before = textarea.value.slice(0, start);
  const after = textarea.value.slice(end);
  const needsLeadingNewline = before.length > 0 && !before.endsWith('\n') && snippet.includes('\n');
  const textToInsert = (needsLeadingNewline ? '\n\n' : '') + snippet;

  textarea.value = before + textToInsert + after;
  const nextPos = before.length + textToInsert.length;
  textarea.focus();
  textarea.setSelectionRange(nextPos, nextPos);
}

async function uploadMaterialFile(supabase, courseId, topicId, file) {
  if (file.size > 50 * 1024 * 1024) {
    throw new Error(t('blockModal.maxFileError'));
  }
  const path = `courses/${courseId}/topics/${topicId}/${Date.now()}-${sanitizeFileName(file.name)}`;
  const { error } = await supabase.storage.from(CONFIG.STORAGE_BUCKET).upload(path, file, {
    upsert: false,
  });
  if (error) throw error;
  return path;
}

/**
 * 1-click slot upload directly from Teacher Course Editor block card.
 */
export async function uploadSlotImage({ supabase, courseId, block, slotKey, file, onSaved }) {
  if (!file) return;
  try {
    const newPath = await uploadMaterialFile(supabase, courseId, block.topic_id, file);
    const oldPath = slotKey === 'secondary' ? block.secondary_storage_path : block.storage_path;

    const updatePayload =
      slotKey === 'secondary' ? { secondary_storage_path: newPath } : { storage_path: newPath };

    const { error } = await supabase
      .from('content_blocks')
      .update(updatePayload)
      .eq('id', block.id);
    if (error) throw error;

    if (oldPath) {
      await supabase.storage.from(CONFIG.STORAGE_BUCKET).remove([oldPath]);
    }

    showToast(t('blockModal.slotUploadedToast'), 'success');
    await onSaved?.();
  } catch (err) {
    showToast(err?.message || t('blockModal.uploadError'), 'error');
  }
}

export function openBlockModal({
  supabase,
  courseId,
  topicId,
  blockType,
  existing = null,
  nextOrder = 1,
  onSaved,
}) {
  const isEdit = Boolean(existing);
  const orderVal = existing?.order_index ?? nextOrder;
  const meta = existing?.meta && typeof existing.meta === 'object' ? existing.meta : {};

  let specificFieldsHtml = '';

  if (blockType === 'text') {
    specificFieldsHtml = `
      <div class="form-group">
        <div style="display: flex; justify-content: space-between; align-items: center; gap: 0.75rem; flex-wrap: wrap; margin-bottom: 0.35rem;">
          <label class="form-label" for="blk-text">${escapeHtml(t('blockModal.textLabel'))}</label>
          <div class="editor-tabs" role="tablist">
            <button type="button" class="editor-tab-btn active" data-editor-tab="write" role="tab" aria-selected="true">${escapeHtml(t('blockModal.tabWrite'))}</button>
            <button type="button" class="editor-tab-btn" data-editor-tab="preview" role="tab" aria-selected="false">${escapeHtml(t('blockModal.tabPreview'))}</button>
          </div>
        </div>

        <div id="blk-write-pane">
          <div class="quick-insert-bar">
            <button type="button" class="btn btn-secondary btn-sm" data-insert-tpl="vocab">+ :::vocab</button>
            <button type="button" class="btn btn-secondary btn-sm" data-insert-tpl="gml">+ :::gml</button>
            <button type="button" class="btn btn-secondary btn-sm" data-insert-tpl="table">${escapeHtml(t('blockModal.insertTable'))}</button>
            <button type="button" class="btn btn-secondary btn-sm" data-insert-tpl="shortcut">+ [[Shortcut]]</button>
            <button type="button" class="btn btn-secondary btn-sm" data-insert-tpl="mission">+ :::mission</button>
            <button type="button" class="btn btn-secondary btn-sm" data-insert-tpl="tip">+ :::tip</button>
          </div>
          <textarea
            class="textarea font-mono"
            id="blk-text"
            style="min-height: 240px; font-size: 0.85rem;"
            placeholder="${escapeHtml(t('blockModal.textPlaceholder'))}"
          >${escapeHtml(existing?.text_content || '')}</textarea>
        </div>

        <div id="blk-preview-pane" class="editor-preview-pane hidden"></div>
        <div id="blk-gml-warning" class="hidden" style="margin-top: 0.5rem;"></div>
      </div>
    `;
  } else if (blockType === 'image') {
    specificFieldsHtml = `
      <div class="form-group">
        <label class="form-label" for="blk-file">${escapeHtml(t('blockModal.uploadImageLabel'))}</label>
        <input class="input" type="file" id="blk-file" accept="image/*" ${existing?.storage_path ? '' : ''} />
        ${
          existing?.storage_path
            ? `<span class="form-hint">${t('blockModal.currentFileHint', { path: escapeHtml(existing.storage_path) })}</span>`
            : `<span class="form-hint">${escapeHtml(t('blockModal.storageHint'))}</span>`
        }
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label" for="blk-caption">${escapeHtml(t('blockModal.captionLabel'))}</label>
          <input class="input" type="text" id="blk-caption" value="${escapeHtml(meta.caption || '')}" placeholder="${escapeHtml(t('blockModal.captionPlaceholder'))}" />
        </div>
        <div class="form-group">
          <label class="form-label" for="blk-placeholder-hint">${escapeHtml(t('blockModal.slotHintLabel'))}</label>
          <input class="input" type="text" id="blk-placeholder-hint" value="${escapeHtml(meta.placeholder_hint || '')}" placeholder="${escapeHtml(t('blockModal.slotHintPlaceholder'))}" />
        </div>
      </div>
    `;
  } else if (blockType === 'image_compare') {
    specificFieldsHtml = `
      <div class="form-row">
        <div class="form-group">
          <label class="form-label" for="blk-before-label">${escapeHtml(t('blockModal.beforeLabel'))}</label>
          <input class="input" type="text" id="blk-before-label" value="${escapeHtml(meta.before_label || t('common.before'))}" placeholder="${escapeHtml(t('blockModal.beforePlaceholder'))}" required />
        </div>
        <div class="form-group">
          <label class="form-label" for="blk-after-label">${escapeHtml(t('blockModal.afterLabel'))}</label>
          <input class="input" type="text" id="blk-after-label" value="${escapeHtml(meta.after_label || t('common.after'))}" placeholder="${escapeHtml(t('blockModal.afterPlaceholder'))}" required />
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label" for="blk-file">${escapeHtml(t('blockModal.uploadBeforeLabel'))}</label>
          <input class="input" type="file" id="blk-file" accept="image/*" />
          ${
            existing?.storage_path
              ? `<span class="form-hint">${t('blockModal.uploadedHint', { path: escapeHtml(existing.storage_path) })}</span>`
              : `<span class="form-hint">${escapeHtml(t('blockModal.beforeHint'))}</span>`
          }
        </div>
        <div class="form-group">
          <label class="form-label" for="blk-file-secondary">${escapeHtml(t('blockModal.uploadAfterLabel'))}</label>
          <input class="input" type="file" id="blk-file-secondary" accept="image/*" />
          ${
            existing?.secondary_storage_path
              ? `<span class="form-hint">${t('blockModal.uploadedHint', { path: escapeHtml(existing.secondary_storage_path) })}</span>`
              : `<span class="form-hint">${escapeHtml(t('blockModal.afterHint'))}</span>`
          }
        </div>
      </div>
      <div class="form-group">
        <label class="form-label" for="blk-placeholder-hint">${escapeHtml(t('blockModal.slotHintLabel'))}</label>
        <input class="input" type="text" id="blk-placeholder-hint" value="${escapeHtml(meta.placeholder_hint || '')}" placeholder="${escapeHtml(t('blockModal.compareHintPlaceholder'))}" />
      </div>
    `;
  } else if (blockType === 'pdf') {
    specificFieldsHtml = `
      <div class="form-group">
        <label class="form-label" for="blk-file">${escapeHtml(t('blockModal.uploadPdfLabel'))}</label>
        <input class="input" type="file" id="blk-file" accept="application/pdf" ${isEdit ? '' : 'required'} />
        ${
          existing?.storage_path
            ? `<span class="form-hint">${t('blockModal.currentFileHint', { path: escapeHtml(existing.storage_path) })}</span>`
            : `<span class="form-hint">${escapeHtml(t('blockModal.storageHint'))}</span>`
        }
      </div>
    `;
  } else if (blockType === 'video') {
    specificFieldsHtml = `
      <div class="form-group">
        <label class="form-label" for="blk-video-url">${escapeHtml(t('blockModal.videoUrlLabel'))}</label>
        <input class="input" type="url" id="blk-video-url" value="${escapeHtml(existing?.external_url || '')}" placeholder="https://www.youtube.com/watch?v=..." />
        <span class="form-hint">${escapeHtml(t('blockModal.videoUrlHint'))}</span>
      </div>
      <div class="form-group">
        <label class="form-label" for="blk-file">${escapeHtml(t('blockModal.videoFileLabel'))}</label>
        <input class="input" type="file" id="blk-file" accept="video/mp4,video/webm" />
        ${existing?.storage_path ? `<span class="form-hint">${t('blockModal.videoSavedHint', { path: escapeHtml(existing.storage_path) })}</span>` : ''}
      </div>
    `;
  }

  const labelType = blockType === 'image_compare' ? 'BEFORE VS AFTER' : blockType.toUpperCase();

  openModal({
    title: t('blockModal.modalTitle', {
      mode: isEdit ? t('blockModal.modeEdit') : t('blockModal.modeAdd'),
      type: labelType,
    }),
    size: blockType === 'text' || blockType === 'image_compare' ? 'lg' : 'md',
    bodyHtml: `
      <form id="block-form" class="form-stack">
        <div id="modal-error"></div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label" for="blk-title">${escapeHtml(t('blockModal.blockTitleLabel'))}</label>
            <input class="input" type="text" id="blk-title" value="${escapeHtml(existing?.title || '')}" placeholder="${escapeHtml(t('blockModal.blockTitlePlaceholder'))}" />
          </div>
          <div class="form-group">
            <label class="form-label" for="blk-order">${escapeHtml(t('teacher.editor.orderLabel'))}</label>
            <input class="input" type="number" min="1" id="blk-order" value="${orderVal}" required />
          </div>
        </div>
        ${specificFieldsHtml}
        <div class="modal-footer" style="padding: 0; border: 0; margin-top: 0.5rem;">
          <button type="button" class="btn btn-secondary" id="cancel-modal-btn">${escapeHtml(t('common.cancel'))}</button>
          <button type="submit" class="btn btn-primary" id="save-blk-btn">${escapeHtml(t('blockModal.saveBtn'))}</button>
        </div>
      </form>
    `,
  });

  document.getElementById('cancel-modal-btn')?.addEventListener('click', closeModal);

  if (blockType === 'text') {
    const textarea = document.getElementById('blk-text');
    const writePane = document.getElementById('blk-write-pane');
    const previewPane = document.getElementById('blk-preview-pane');
    const gmlWarningEl = document.getElementById('blk-gml-warning');

    const updateGmlWarning = () => {
      const missing = findEmptyGmlExplanations(textarea.value);
      if (missing.length > 0) {
        gmlWarningEl.innerHTML = renderAlert(
          t('blockModal.gmlWarning', { indexes: missing.join(', ') }),
          'warning'
        );
        gmlWarningEl.classList.remove('hidden');
      } else {
        gmlWarningEl.innerHTML = '';
        gmlWarningEl.classList.add('hidden');
      }
    };

    const renderLivePreview = () => {
      previewPane.innerHTML = renderRichContent(textarea.value, {
        allowCopy: false,
        basePath: '../..',
      });
      bindAntiCopyGuards(previewPane);
      bindLightbox(previewPane);
      updateGmlWarning();
    };

    document.querySelectorAll('[data-editor-tab]').forEach((tabBtn) => {
      tabBtn.addEventListener('click', () => {
        const mode = tabBtn.dataset.editorTab;
        document.querySelectorAll('[data-editor-tab]').forEach((b) => {
          const active = b.dataset.editorTab === mode;
          b.classList.toggle('active', active);
          b.setAttribute('aria-selected', active ? 'true' : 'false');
        });
        if (mode === 'preview') {
          writePane.classList.add('hidden');
          previewPane.classList.remove('hidden');
          renderLivePreview();
        } else {
          previewPane.classList.add('hidden');
          writePane.classList.remove('hidden');
        }
      });
    });

    document.querySelectorAll('[data-insert-tpl]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const snippet = QUICK_TEMPLATES[btn.dataset.insertTpl];
        if (snippet) {
          insertAtCursor(textarea, snippet);
          updateGmlWarning();
        }
      });
    });

    textarea?.addEventListener('input', () => {
      if (!previewPane.classList.contains('hidden')) {
        renderLivePreview();
      } else {
        updateGmlWarning();
      }
    });

    updateGmlWarning();
  }

  document.getElementById('block-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = document.getElementById('modal-error');
    const saveBtn = document.getElementById('save-blk-btn');
    errBox.innerHTML = '';

    const title = document.getElementById('blk-title').value.trim();
    const orderIndex = Number(document.getElementById('blk-order').value || 1);
    const textContent = blockType === 'text' ? document.getElementById('blk-text').value : '';
    const externalUrl =
      blockType === 'video' ? document.getElementById('blk-video-url').value.trim() : null;
    const fileInput = document.getElementById('blk-file');
    const file = fileInput?.files?.[0] || null;
    const secondaryFileInput = document.getElementById('blk-file-secondary');
    const secondaryFile = secondaryFileInput?.files?.[0] || null;

    if (blockType === 'text') {
      if (!textContent.trim()) {
        errBox.innerHTML = renderAlert(t('blockModal.textRequired'), 'error');
        return;
      }
      const missingExplain = findEmptyGmlExplanations(textContent);
      if (missingExplain.length > 0) {
        errBox.innerHTML = renderAlert(
          t('blockModal.gmlRequired', { indexes: missingExplain.join(', ') }),
          'error'
        );
        return;
      }
    }

    if (blockType === 'video' && !externalUrl && !file && !existing?.storage_path) {
      errBox.innerHTML = renderAlert(t('blockModal.videoRequired'), 'error');
      return;
    }

    if (blockType === 'video' && externalUrl && !parseVideoEmbed(externalUrl)) {
      errBox.innerHTML = renderAlert(
        t('blockModal.videoInvalidUrl'),
        'error'
      );
      return;
    }

    const hintVal = document.getElementById('blk-placeholder-hint')?.value.trim() || '';

    if (blockType === 'pdf' && !file && !existing?.storage_path) {
      errBox.innerHTML = renderAlert(t('blockModal.pdfRequired'), 'error');
      return;
    }

    if (blockType === 'image' && !file && !existing?.storage_path && !hintVal) {
      errBox.innerHTML = renderAlert(t('blockModal.imageRequired'), 'error');
      return;
    }

    if (
      blockType === 'image_compare' &&
      !file &&
      !secondaryFile &&
      !existing?.storage_path &&
      !existing?.secondary_storage_path &&
      !hintVal
    ) {
      errBox.innerHTML = renderAlert(
        t('blockModal.compareRequired'),
        'error'
      );
      return;
    }

    saveBtn.disabled = true;
    saveBtn.textContent = file || secondaryFile ? t('common.uploading') : t('common.saving');

    try {
      let storagePath = existing?.storage_path || null;
      let secondaryStoragePath = existing?.secondary_storage_path || null;

      if (file) {
        const newPath = await uploadMaterialFile(supabase, courseId, topicId, file);
        if (existing?.storage_path) {
          await supabase.storage.from(CONFIG.STORAGE_BUCKET).remove([existing.storage_path]);
        }
        storagePath = newPath;
      }

      if (secondaryFile) {
        const newSecPath = await uploadMaterialFile(supabase, courseId, topicId, secondaryFile);
        if (existing?.secondary_storage_path) {
          await supabase.storage
            .from(CONFIG.STORAGE_BUCKET)
            .remove([existing.secondary_storage_path]);
        }
        secondaryStoragePath = newSecPath;
      }

      const nextMeta = { ...meta };
      if (blockType === 'image') {
        const caption = document.getElementById('blk-caption')?.value.trim() || '';
        if (caption) nextMeta.caption = caption;
        else delete nextMeta.caption;
      }
      if (blockType === 'image_compare') {
        nextMeta.before_label =
          document.getElementById('blk-before-label')?.value.trim() || t('common.before');
        nextMeta.after_label =
          document.getElementById('blk-after-label')?.value.trim() || t('common.after');
      }
      if (blockType === 'image' || blockType === 'image_compare') {
        if (hintVal) nextMeta.placeholder_hint = hintVal;
        else delete nextMeta.placeholder_hint;
      }

      const payload = {
        topic_id: topicId,
        block_type: blockType,
        title,
        text_content: textContent,
        storage_path: storagePath,
        secondary_storage_path: blockType === 'image_compare' ? secondaryStoragePath : null,
        external_url: externalUrl || null,
        meta: nextMeta,
        order_index: orderIndex,
      };

      const { error } = isEdit
        ? await supabase.from('content_blocks').update(payload).eq('id', existing.id)
        : await supabase.from('content_blocks').insert(payload);

      if (error) throw error;
      closeModal();
      showToast(t('blockModal.savedToast'), 'success');
      await onSaved?.();
    } catch (err) {
      errBox.innerHTML = renderAlert(err?.message || t('blockModal.saveError'), 'error');
      saveBtn.disabled = false;
      saveBtn.textContent = t('blockModal.saveBtn');
    }
  });
}
