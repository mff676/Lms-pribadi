import { isSupabaseConfigured } from './config.js';
import { getHomeUrlForRole, loginWithUsername, redirectIfAuthenticated } from './auth.js';
import { bindPasswordToggles, renderAlert, renderConfigWarningBanner } from './ui.js';

const form = document.getElementById('login-form');
const usernameInput = document.getElementById('username');
const passwordInput = document.getElementById('password');
const submitBtn = document.getElementById('login-submit-btn');
const errorBox = document.getElementById('login-error');
const configWarning = document.getElementById('config-warning');

bindPasswordToggles();

if (!isSupabaseConfigured()) {
  configWarning.classList.remove('hidden');
  renderConfigWarningBanner(configWarning);
} else {
  redirectIfAuthenticated('.');
}

function showError(message) {
  errorBox.innerHTML = renderAlert(message, 'error');
  errorBox.classList.remove('hidden');
}

function clearError() {
  errorBox.innerHTML = '';
  errorBox.classList.add('hidden');
}

form?.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearError();

  const username = usernameInput.value.trim();
  const password = passwordInput.value;

  if (!username || !password) {
    showError('Username dan password wajib diisi.');
    return;
  }

  submitBtn.disabled = true;
  submitBtn.textContent = 'Memproses...';

  try {
    const { profile } = await loginWithUsername(username, password);
    window.location.href = getHomeUrlForRole(profile.role, '.');
  } catch (err) {
    showError(err?.message || 'Username atau password salah.');
    submitBtn.disabled = false;
    submitBtn.textContent = 'Masuk';
  }
});
