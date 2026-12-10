import { isSupabaseConfigured } from './config.js';
import { getHomeUrlForRole, loginWithUsername, redirectIfAuthenticated } from './auth.js';
import {
  bindLanguageSwitchers,
  onLanguageChange,
  renderLanguageToggle,
  syncStaticI18n,
  t,
} from './i18n.js';
import { bindPasswordToggles, renderAlert, renderConfigWarningBanner } from './ui.js';

const form = document.getElementById('login-form');
const usernameInput = document.getElementById('username');
const passwordInput = document.getElementById('password');
const submitBtn = document.getElementById('login-submit-btn');
const errorBox = document.getElementById('login-error');
const configWarning = document.getElementById('config-warning');
const langSlot = document.getElementById('login-lang-slot');

let lastErrorKey = null;
let lastRawError = '';

function renderLoginLangAndTexts() {
  if (langSlot) {
    langSlot.innerHTML = renderLanguageToggle();
    bindLanguageSwitchers(langSlot);
  }
  syncStaticI18n(document);
  if (!isSupabaseConfigured()) {
    configWarning.classList.remove('hidden');
    renderConfigWarningBanner(configWarning);
  }
  if (lastErrorKey) {
    errorBox.innerHTML = renderAlert(t(lastErrorKey), 'error');
  } else if (lastRawError) {
    errorBox.innerHTML = renderAlert(lastRawError, 'error');
  }
}

bindPasswordToggles();
renderLoginLangAndTexts();
onLanguageChange(renderLoginLangAndTexts);

if (isSupabaseConfigured()) {
  redirectIfAuthenticated('.');
}

function showError(message, key = null) {
  lastErrorKey = key;
  lastRawError = key ? '' : message;
  errorBox.innerHTML = renderAlert(key ? t(key) : message, 'error');
  errorBox.classList.remove('hidden');
}

function clearError() {
  lastErrorKey = null;
  lastRawError = '';
  errorBox.innerHTML = '';
  errorBox.classList.add('hidden');
}

form?.addEventListener('submit', async (event) => {
  event.preventDefault();
  clearError();

  const username = usernameInput.value.trim();
  const password = passwordInput.value;

  if (!username || !password) {
    showError('', 'login.requiredError');
    return;
  }

  submitBtn.disabled = true;
  submitBtn.textContent = t('common.processing');

  try {
    const { profile } = await loginWithUsername(username, password);
    window.location.href = getHomeUrlForRole(profile.role, '.');
  } catch (err) {
    showError(err?.message || t('auth.invalidCredentials'));
    submitBtn.disabled = false;
    submitBtn.textContent = t('login.submit');
  }
});
