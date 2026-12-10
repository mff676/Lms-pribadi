import {
  bindLanguageSwitchers,
  onLanguageChange,
  renderLanguageToggle,
  syncStaticI18n,
  t,
} from './i18n.js';
import { escapeHtml } from './utils.js';
import { logout } from './auth.js';

let lastShellOptions = null;
let shellLangSubscribed = false;

export const ICONS = {
  eye: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>`,
  eyeOff: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c6.5 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3.5 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" x2="22" y1="2" y2="22"/></svg>`,
  menu: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="4" x2="20" y1="6" y2="6"/><line x1="4" x2="20" y1="12" y2="12"/><line x1="4" x2="20" y1="18" y2="18"/></svg>`,
  home: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>`,
  users: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
  book: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/></svg>`,
  chart: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3v18h18"/><path d="m19 9-5 5-4-4-3 3"/></svg>`,
  key: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6"/><path d="m15.5 7.5 3 3L22 7l-3-3"/></svg>`,
  logout: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" x2="9" y1="12" y2="12"/></svg>`,
  plus: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="12" x2="12" y1="5" y2="19"/><line x1="5" x2="19" y1="12" y2="12"/></svg>`,
  check: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>`,
  x: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" x2="6" y1="6" y2="18"/><line x1="6" x2="18" y1="6" y2="18"/></svg>`,
  chevronDown: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>`,
  arrowLeft: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 19-7-7 7-7"/><path d="M19 12H5"/></svg>`,
  alert: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/></svg>`,
  lock: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`,
  unlock: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/></svg>`,
};

export function bindPasswordToggles(root = document) {
  const buttons = root.querySelectorAll('[data-toggle-password]');
  buttons.forEach((btn) => {
    if (btn.dataset.bound === 'true') return;
    btn.dataset.bound = 'true';
    btn.innerHTML = ICONS.eye;

    btn.addEventListener('click', () => {
      const targetId = btn.getAttribute('data-toggle-password');
      const input = document.getElementById(targetId);
      if (!input) return;
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.innerHTML = show ? ICONS.eyeOff : ICONS.eye;
      btn.setAttribute('aria-label', show ? t('common.hidePassword') : t('common.showPassword'));
    });
  });
}

export function showToast(message, type = 'default') {
  let container = document.getElementById('toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toast-container';
    container.className = 'toast-container';
    document.body.appendChild(container);
  }

  const toast = document.createElement('div');
  toast.className = `toast ${type === 'success' ? 'toast-success' : type === 'error' ? 'toast-error' : ''}`;
  toast.textContent = message;
  container.appendChild(toast);

  setTimeout(() => {
    toast.remove();
  }, 3500);
}

export function openModal({ title, bodyHtml, footerHtml = '', size = 'md' }) {
  closeModal();

  const backdrop = document.createElement('div');
  backdrop.id = 'app-modal-backdrop';
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `
    <div class="modal-card ${size === 'lg' ? 'modal-lg' : ''}" role="dialog" aria-modal="true" aria-labelledby="app-modal-title">
      <div class="modal-header">
        <h3 id="app-modal-title">${escapeHtml(title)}</h3>
        <button type="button" class="btn btn-ghost btn-icon" id="app-modal-close" aria-label="${escapeHtml(t('common.close'))}">
          ${ICONS.x}
        </button>
      </div>
      <div id="app-modal-body">${bodyHtml}</div>
      ${footerHtml ? `<div class="modal-footer">${footerHtml}</div>` : ''}
    </div>
  `;

  document.body.appendChild(backdrop);

  const closeBtn = document.getElementById('app-modal-close');
  closeBtn?.addEventListener('click', closeModal);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeModal();
  });

  bindPasswordToggles(backdrop);
  return backdrop;
}

export function closeModal() {
  document.getElementById('app-modal-backdrop')?.remove();
}

export function renderAlert(message, type = 'error') {
  return `
    <div class="alert alert-${type}">
      ${ICONS.alert}
      <div>${escapeHtml(message)}</div>
    </div>
  `;
}

export function renderEmptyState(title, description, actionHtml = '') {
  return `
    <div class="empty-state">
      <div class="empty-state-title">${escapeHtml(title)}</div>
      <p class="text-sm">${escapeHtml(description)}</p>
      ${actionHtml ? `<div style="margin-top: 1rem;">${actionHtml}</div>` : ''}
    </div>
  `;
}

export function renderLoadingState(text = t('common.loading')) {
  return `
    <div class="loading-state">
      <span class="spinner" aria-hidden="true"></span>
      <span>${escapeHtml(text)}</span>
    </div>
  `;
}

export function renderConfigWarningBanner(targetEl) {
  if (!targetEl) return;
  targetEl.innerHTML = `
    <div class="alert alert-warning">
      ${ICONS.alert}
      <div>
        <strong>${escapeHtml(t('common.configBannerStrong'))}</strong>
        ${t('common.configBannerBody', {
          url: '<code>SUPABASE_URL</code>',
          key: '<code>SUPABASE_ANON_KEY</code>',
          file: '<code>assets/js/config.js</code>',
        })}
      </div>
    </div>
  `;
}

export function renderShell(options = {}) {
  lastShellOptions = options;
  if (!shellLangSubscribed) {
    shellLangSubscribed = true;
    onLanguageChange(() => {
      syncStaticI18n(document);
      if (lastShellOptions) {
        renderShell(lastShellOptions);
      }
    });
  }

  syncStaticI18n(document);

  const { basePath = '../..', role = 'student', activeNav = '', profile = null, hideSidebar = false } = options;
  const cleanBase = basePath.replace(/\/$/, '');

  const teacherNav = [
    { id: 'dashboard', label: t('nav.teacher.dashboard'), href: `${cleanBase}/pages/teacher/dashboard.html`, icon: ICONS.home },
    { id: 'students', label: t('nav.teacher.students'), href: `${cleanBase}/pages/teacher/students.html`, icon: ICONS.users },
    { id: 'courses', label: t('nav.teacher.courses'), href: `${cleanBase}/pages/teacher/courses.html`, icon: ICONS.book },
    { id: 'progress', label: t('nav.teacher.progress'), href: `${cleanBase}/pages/teacher/progress.html`, icon: ICONS.chart },
  ];

  const studentNav = [
    { id: 'dashboard', label: t('nav.student.dashboard'), href: `${cleanBase}/pages/student/dashboard.html`, icon: ICONS.book },
    { id: 'account', label: t('nav.student.account'), href: `${cleanBase}/pages/student/account.html`, icon: ICONS.key },
  ];

  const navItems = role === 'teacher' ? teacherNav : studentNav;
  const homeHref = navItems[0].href;

  const topbarEl = document.getElementById('app-topbar');
  const sidebarEl = document.getElementById('app-sidebar');
  const backdropEl = document.getElementById('sidebar-backdrop');

  if (topbarEl) {
    topbarEl.innerHTML = `
      <div class="topbar-left">
        ${
          hideSidebar
            ? ''
            : `<button type="button" class="menu-toggle-btn" id="menu-toggle-btn" aria-label="${escapeHtml(t('nav.openMenu'))}">
                ${ICONS.menu}
              </button>`
        }
        <a class="brand-link" href="${homeHref}">
          <img class="brand-logo" src="${cleanBase}/assets/images/logo.svg" alt="GameMaker LMS" />
          <span>${escapeHtml(t('common.appName'))}</span>
        </a>
      </div>
      <div class="topbar-right">
        ${renderLanguageToggle()}
        ${
          profile
            ? `<div class="user-chip" title="${escapeHtml(profile.full_name)}">
                <span class="user-chip-code">${escapeHtml(profile.username)}</span>
                <span class="user-chip-name">${escapeHtml(profile.full_name)}</span>
              </div>`
            : ''
        }
        <button type="button" class="btn btn-secondary btn-sm" id="logout-btn">
          ${ICONS.logout}
          <span>${escapeHtml(t('nav.logout'))}</span>
        </button>
      </div>
    `;
    bindLanguageSwitchers(topbarEl);
  }

  if (sidebarEl) {
    if (hideSidebar) {
      sidebarEl.classList.add('hidden');
      backdropEl?.classList.add('hidden');
    } else {
      sidebarEl.innerHTML = `
        <div class="sidebar-section-label">${escapeHtml(role === 'teacher' ? t('nav.teacherPanel') : t('nav.studentArea'))}</div>
        ${navItems
          .map(
            (item) => `
            <a class="nav-item ${item.id === activeNav ? 'active' : ''}" href="${item.href}">
              ${item.icon}
              <span>${escapeHtml(item.label)}</span>
            </a>
          `
          )
          .join('')}
        <div class="sidebar-footer">
          <div class="text-xs text-muted" style="padding: 0 0.75rem;">
            ${escapeHtml(role === 'teacher' ? t('nav.teacherMode') : t('nav.studentMode'))}
          </div>
        </div>
      `;
    }
  }

  const toggleBtn = document.getElementById('menu-toggle-btn');
  const closeDrawer = () => {
    sidebarEl?.classList.remove('open');
    backdropEl?.classList.remove('open');
  };

  toggleBtn?.addEventListener('click', () => {
    sidebarEl?.classList.toggle('open');
    backdropEl?.classList.toggle('open');
  });

  backdropEl?.addEventListener('click', closeDrawer);

  document.getElementById('logout-btn')?.addEventListener('click', async () => {
    await logout(cleanBase);
  });
}
