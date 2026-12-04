import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { CONFIG, isSupabaseConfigured } from './config.js';

let supabaseInstance = null;

export function getSupabaseClient() {
  if (!isSupabaseConfigured()) {
    return null;
  }
  if (!supabaseInstance) {
    supabaseInstance = createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    });
  }
  return supabaseInstance;
}

export async function callEdgeFunction(functionName, payload) {
  const supabase = getSupabaseClient();
  if (!supabase) {
    throw new Error('Supabase belum dikonfigurasi pada assets/js/config.js.');
  }

  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session?.access_token) {
    throw new Error('Sesi login tidak ditemukan. Silakan login ulang.');
  }

  const endpoint = `${CONFIG.SUPABASE_URL.replace(/\/$/, '')}/functions/v1/${functionName}`;
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: CONFIG.SUPABASE_ANON_KEY,
      Authorization: `Bearer ${session.access_token}`,
    },
    body: JSON.stringify(payload),
  });

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    throw new Error(data?.error || `Permintaan ke server gagal (${response.status}).`);
  }

  return data;
}

export async function createSignedMaterialUrl(storagePath, expiresInSeconds = 3600) {
  const supabase = getSupabaseClient();
  if (!supabase || !storagePath) return null;

  const { data, error } = await supabase.storage
    .from(CONFIG.STORAGE_BUCKET)
    .createSignedUrl(storagePath, expiresInSeconds);

  if (error) {
    throw new Error(error.message || 'Gagal membuka file materi.');
  }
  return data?.signedUrl || null;
}
