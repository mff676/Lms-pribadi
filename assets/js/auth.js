import { CONFIG, isSupabaseConfigured } from './config.js';
import { getSupabaseClient } from './supabase-client.js';
import { toInternalEmail, isValidUsername } from './utils.js';

export function getHomeUrlForRole(role, basePath = '.') {
  const cleanBase = basePath.replace(/\/$/, '');
  if (role === 'teacher') {
    return `${cleanBase}/pages/teacher/dashboard.html`;
  }
  return `${cleanBase}/pages/student/dashboard.html`;
}

export function getLoginUrl(basePath = '.') {
  const cleanBase = basePath.replace(/\/$/, '');
  return `${cleanBase}/index.html`;
}

export async function fetchCurrentProfile(supabase, userId) {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, username, full_name, role, is_active, created_at')
    .eq('id', userId)
    .maybeSingle();

  if (error) {
    throw new Error('Gagal memuat profil pengguna.');
  }
  return data;
}

export async function loginWithUsername(username, password) {
  if (!isSupabaseConfigured()) {
    throw new Error('Supabase belum dikonfigurasi. Isi URL dan Anon Key di assets/js/config.js.');
  }

  const cleanUsername = String(username ?? '').trim();
  if (!isValidUsername(cleanUsername) || !password) {
    throw new Error('Username atau password salah.');
  }

  const supabase = getSupabaseClient();
  const internalEmail = toInternalEmail(cleanUsername, CONFIG.INTERNAL_EMAIL_DOMAIN);

  const { data, error } = await supabase.auth.signInWithPassword({
    email: internalEmail,
    password,
  });

  if (error || !data?.user) {
    throw new Error('Username atau password salah.');
  }

  const profile = await fetchCurrentProfile(supabase, data.user.id);
  if (!profile || !profile.is_active) {
    await supabase.auth.signOut();
    throw new Error('Akun tidak aktif atau tidak dapat digunakan. Hubungi teacher Anda.');
  }

  return { session: data.session, profile };
}

export async function logout(basePath = '.') {
  const supabase = getSupabaseClient();
  if (supabase) {
    await supabase.auth.signOut();
  }
  window.location.href = getLoginUrl(basePath);
}

/**
 * Protect authenticated pages. Verifies session, active profile, and required role.
 */
export async function requireAuth({ role, basePath = '../..' } = {}) {
  if (!isSupabaseConfigured()) {
    return { notConfigured: true, supabase: null, session: null, profile: null };
  }

  const supabase = getSupabaseClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session?.user) {
    window.location.href = getLoginUrl(basePath);
    return null;
  }

  let profile = null;
  try {
    profile = await fetchCurrentProfile(supabase, session.user.id);
  } catch {
    profile = null;
  }

  if (!profile || !profile.is_active) {
    await supabase.auth.signOut();
    window.location.href = getLoginUrl(basePath);
    return null;
  }

  if (role && profile.role !== role) {
    window.location.href = getHomeUrlForRole(profile.role, basePath);
    return null;
  }

  return { supabase, session, profile, notConfigured: false };
}

export async function redirectIfAuthenticated(basePath = '.') {
  if (!isSupabaseConfigured()) return false;

  const supabase = getSupabaseClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session?.user) return false;

  try {
    const profile = await fetchCurrentProfile(supabase, session.user.id);
    if (profile && profile.is_active) {
      window.location.href = getHomeUrlForRole(profile.role, basePath);
      return true;
    }
    await supabase.auth.signOut();
  } catch {
    // Stay on login page if profile check fails
  }

  return false;
}

export async function changeOwnPassword(username, currentPassword, newPassword) {
  const supabase = getSupabaseClient();
  if (!supabase) {
    throw new Error('Supabase belum dikonfigurasi.');
  }

  if (String(newPassword ?? '').length < 6) {
    throw new Error('Password baru minimal 6 karakter.');
  }

  const internalEmail = toInternalEmail(username, CONFIG.INTERNAL_EMAIL_DOMAIN);
  const { error: verifyErr } = await supabase.auth.signInWithPassword({
    email: internalEmail,
    password: currentPassword,
  });

  if (verifyErr) {
    throw new Error('Password saat ini tidak sesuai.');
  }

  const { error: updateErr } = await supabase.auth.updateUser({
    password: newPassword,
  });

  if (updateErr) {
    throw new Error(updateErr.message || 'Gagal mengganti password.');
  }

  return true;
}
