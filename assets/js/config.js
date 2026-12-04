// Konfigurasi koneksi Supabase (aman untuk frontend selama RLS aktif).
// JANGAN PERNAH menaruh service_role key di file ini atau di repository GitHub.

export const CONFIG = {
  SUPABASE_URL: 'https://bxsploynzgnfxmdhbznr.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_jvstGerAzxvrc7PnN-jUbw_kSYJz2Nr',
  STORAGE_BUCKET: 'course-materials',
  INTERNAL_EMAIL_DOMAIN: 'lms.internal',
  DEFAULT_PASSING_SCORE: 70,
};

export function isSupabaseConfigured() {
  const url = String(CONFIG.SUPABASE_URL ?? '').trim();
  const key = String(CONFIG.SUPABASE_ANON_KEY ?? '').trim();

  return (
    url.startsWith('https://') &&
    key.length > 20 &&
    !url.includes('YOUR_' + 'PROJECT_ID') &&
    !key.includes('YOUR_' + 'SUPABASE_ANON_KEY')
  );
}
