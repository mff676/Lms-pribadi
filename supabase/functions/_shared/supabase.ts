import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

export function createAdminClient() {
  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

  if (!url || !serviceKey) {
    throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY environment variable.');
  }

  return createClient(url, serviceKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

export async function getAuthenticatedProfile(req: Request) {
  const authHeader = req.headers.get('Authorization') ?? '';
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();

  if (!token) {
    return { error: 'Token autentikasi tidak ditemukan.', status: 401 };
  }

  const supabaseAdmin = createAdminClient();
  const { data: userData, error: userError } = await supabaseAdmin.auth.getUser(token);

  if (userError || !userData?.user) {
    return { error: 'Sesi tidak valid atau sudah kedaluwarsa.', status: 401 };
  }

  const { data: profile, error: profileError } = await supabaseAdmin
    .from('profiles')
    .select('id, username, full_name, role, is_active')
    .eq('id', userData.user.id)
    .maybeSingle();

  if (profileError) {
    return { error: `Gagal memeriksa profil pengguna: ${profileError.message}`, status: 500 };
  }

  if (!profile) {
    return { error: 'Profil pengguna tidak ditemukan.', status: 403 };
  }

  if (!profile.is_active) {
    return { error: 'Akun Anda sedang dinonaktifkan.', status: 403 };
  }

  return { supabaseAdmin, user: userData.user, profile };
}
