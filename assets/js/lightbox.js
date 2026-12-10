import { t } from './i18n.js';
import { escapeHtml } from './utils.js';

let activeKeyHandler = null;

export function closeLightbox() {
  const existing = document.getElementById('app-lightbox-backdrop');
  if (existing) {
    existing.remove();
  }
  if (activeKeyHandler) {
    document.removeEventListener('keydown', activeKeyHandler);
    activeKeyHandler = null;
  }
}

export function openLightbox({ src, alt = t('lightbox.defaultAlt'), caption = '' }) {
  if (!src) return;
  closeLightbox();

  const backdrop = document.createElement('div');
  backdrop.id = 'app-lightbox-backdrop';
  backdrop.className = 'lightbox-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', caption || alt || t('lightbox.previewAria'));

  backdrop.innerHTML = `
    <div class="lightbox-dialog">
      <button type="button" class="lightbox-close-btn" id="lightbox-close-btn" aria-label="${escapeHtml(t('lightbox.closeAria'))}">×</button>
      <img class="lightbox-img" src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" />
      ${caption ? `<div class="lightbox-caption">${escapeHtml(caption)}</div>` : ''}
    </div>
  `;

  document.body.appendChild(backdrop);

  document.getElementById('lightbox-close-btn')?.addEventListener('click', closeLightbox);
  backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop) {
      closeLightbox();
    }
  });

  activeKeyHandler = (event) => {
    if (event.key === 'Escape') {
      closeLightbox();
    }
  };
  document.addEventListener('keydown', activeKeyHandler);
}

/**
 * Bind click-to-zoom lightbox on any img[data-lightbox] inside rootEl.
 */
export function bindLightbox(rootEl = document) {
  if (!rootEl?.querySelectorAll) return;

  rootEl.querySelectorAll('img[data-lightbox]').forEach((img) => {
    if (img.dataset.lightboxBound === 'true') return;
    img.dataset.lightboxBound = 'true';
    img.classList.add('lesson-zoomable-img');

    img.addEventListener('click', () => {
      openLightbox({
        src: img.currentSrc || img.src,
        alt: img.alt || t('lightbox.defaultAlt'),
        caption: img.dataset.caption || img.alt || '',
      });
    });
  });
}
