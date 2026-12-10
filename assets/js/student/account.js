import { changeOwnPassword, requireAuth } from '../auth.js';
import { onLanguageChange, t } from '../i18n.js';
import {
  bindPasswordToggles,
  renderAlert,
  renderConfigWarningBanner,
  renderShell,
  showToast,
} from '../ui.js';
import { escapeHtml } from '../utils.js';

const BASE_PATH = '../..';

function renderAccountInfo(ctx) {
  const alertEl = document.getElementById('page-alert');
  const infoCard = document.getElementById('account-info-card');
  const saveBtn = document.getElementById('save-password-btn');

  if (ctx.notConfigured) {
    renderConfigWarningBanner(alertEl);
    infoCard.innerHTML = `<p class="text-secondary">${escapeHtml(t('student.account.waitConfig'))}</p>`;
    saveBtn.disabled = true;
    return;
  }

  infoCard.innerHTML = `
    <h2 style="margin-bottom: 0.75rem;">${escapeHtml(t('student.account.infoTitle'))}</h2>
    <div class="form-row">
      <div>
        <div class="text-xs text-muted">${escapeHtml(t('teacher.students.colUsername'))}</div>
        <div class="font-mono" style="font-weight: 600; margin-top: 0.2rem;">${escapeHtml(ctx.profile.username)}</div>
      </div>
      <div>
        <div class="text-xs text-muted">${escapeHtml(t('student.account.fullName'))}</div>
        <div style="font-weight: 600; margin-top: 0.2rem;">${escapeHtml(ctx.profile.full_name)}</div>
      </div>
    </div>
  `;
}

async function init() {
  const ctx = await requireAuth({ role: 'student', basePath: BASE_PATH });
  if (!ctx) return;

  renderShell({
    basePath: BASE_PATH,
    role: 'student',
    activeNav: 'account',
    profile: ctx.profile,
  });

  bindPasswordToggles();
  renderAccountInfo(ctx);
  onLanguageChange(() => {
    renderAccountInfo(ctx);
  });

  const pwAlert = document.getElementById('password-alert');
  const form = document.getElementById('change-password-form');
  const saveBtn = document.getElementById('save-password-btn');

  if (ctx.notConfigured) return;

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    pwAlert.innerHTML = '';

    const currentPassword = document.getElementById('current-password').value;
    const newPassword = document.getElementById('new-password').value;
    const confirmPassword = document.getElementById('confirm-password').value;

    if (newPassword.length < 6) {
      pwAlert.innerHTML = renderAlert(t('auth.passwordMinLength'), 'error');
      return;
    }
    if (newPassword !== confirmPassword) {
      pwAlert.innerHTML = renderAlert(t('student.account.mismatchError'), 'error');
      return;
    }

    saveBtn.disabled = true;
    saveBtn.textContent = t('common.saving');

    try {
      await changeOwnPassword(ctx.profile.username, currentPassword, newPassword);
      form.reset();
      pwAlert.innerHTML = renderAlert(t('student.account.updatedAlert'), 'success');
      showToast(t('student.account.updatedToast'), 'success');
    } catch (err) {
      pwAlert.innerHTML = renderAlert(err?.message || t('auth.changePasswordError'), 'error');
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = t('student.account.saveBtn');
    }
  });
}

init();
