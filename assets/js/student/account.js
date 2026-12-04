import { changeOwnPassword, requireAuth } from '../auth.js';
import {
  bindPasswordToggles,
  renderAlert,
  renderConfigWarningBanner,
  renderShell,
  showToast,
} from '../ui.js';
import { escapeHtml } from '../utils.js';

const BASE_PATH = '../..';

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

  const alertEl = document.getElementById('page-alert');
  const infoCard = document.getElementById('account-info-card');
  const pwAlert = document.getElementById('password-alert');
  const form = document.getElementById('change-password-form');
  const saveBtn = document.getElementById('save-password-btn');

  if (ctx.notConfigured) {
    renderConfigWarningBanner(alertEl);
    infoCard.innerHTML = '<p class="text-secondary">Menunggu konfigurasi Supabase.</p>';
    saveBtn.disabled = true;
    return;
  }

  infoCard.innerHTML = `
    <h2 style="margin-bottom: 0.75rem;">Informasi Akun</h2>
    <div class="form-row">
      <div>
        <div class="text-xs text-muted">Username</div>
        <div class="font-mono" style="font-weight: 600; margin-top: 0.2rem;">${escapeHtml(ctx.profile.username)}</div>
      </div>
      <div>
        <div class="text-xs text-muted">Nama Lengkap</div>
        <div style="font-weight: 600; margin-top: 0.2rem;">${escapeHtml(ctx.profile.full_name)}</div>
      </div>
    </div>
  `;

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    pwAlert.innerHTML = '';

    const currentPassword = document.getElementById('current-password').value;
    const newPassword = document.getElementById('new-password').value;
    const confirmPassword = document.getElementById('confirm-password').value;

    if (newPassword.length < 6) {
      pwAlert.innerHTML = renderAlert('Password baru minimal 6 karakter.', 'error');
      return;
    }
    if (newPassword !== confirmPassword) {
      pwAlert.innerHTML = renderAlert('Konfirmasi password baru tidak cocok.', 'error');
      return;
    }

    saveBtn.disabled = true;
    saveBtn.textContent = 'Menyimpan...';

    try {
      await changeOwnPassword(ctx.profile.username, currentPassword, newPassword);
      form.reset();
      pwAlert.innerHTML = renderAlert('Password berhasil diperbarui.', 'success');
      showToast('Password berhasil diganti.', 'success');
    } catch (err) {
      pwAlert.innerHTML = renderAlert(err?.message || 'Gagal mengganti password.', 'error');
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = 'Simpan Password Baru';
    }
  });
}

init();
