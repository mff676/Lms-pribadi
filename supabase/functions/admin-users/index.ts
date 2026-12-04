import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { getAuthenticatedProfile } from '../_shared/supabase.ts';

function toInternalEmail(username: string): string {
  return `${username.trim().toLowerCase()}@lms.internal`;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method tidak diizinkan.' }, 405);
  }

  try {
    const auth = await getAuthenticatedProfile(req);
    if ('error' in auth) {
      return jsonResponse({ error: auth.error }, auth.status);
    }

    if (auth.profile.role !== 'teacher') {
      return jsonResponse({ error: 'Hanya teacher yang dapat mengelola akun siswa.' }, 403);
    }

    const body = await req.json();
    const action = String(body?.action ?? '').trim();
    const { supabaseAdmin } = auth;

    if (action === 'create_student') {
      const fullName = String(body?.full_name ?? '').trim();
      const password = String(body?.password ?? '');

      if (fullName.length < 2) {
        return jsonResponse({ error: 'Nama lengkap siswa minimal 2 karakter.' }, 400);
      }
      if (password.length < 6) {
        return jsonResponse({ error: 'Password awal minimal 6 karakter.' }, 400);
      }

      const { data: username, error: genError } = await supabaseAdmin.rpc('generate_student_username');
      if (genError || !username) {
        return jsonResponse({ error: 'Gagal membuat username otomatis.' }, 500);
      }

      const internalEmail = toInternalEmail(username);
      const { data: createdAuth, error: authErr } = await supabaseAdmin.auth.admin.createUser({
        email: internalEmail,
        password,
        email_confirm: true,
        user_metadata: {
          username,
          full_name: fullName,
          role: 'student',
        },
      });

      if (authErr || !createdAuth?.user) {
        return jsonResponse({ error: authErr?.message ?? 'Gagal membuat akun auth siswa.' }, 400);
      }

      const { data: studentProfile, error: profErr } = await supabaseAdmin
        .from('profiles')
        .insert({
          id: createdAuth.user.id,
          username,
          full_name: fullName,
          role: 'student',
          is_active: true,
        })
        .select('id, username, full_name, role, is_active, created_at')
        .single();

      if (profErr) {
        await supabaseAdmin.auth.admin.deleteUser(createdAuth.user.id);
        return jsonResponse({ error: 'Gagal menyimpan profil siswa.' }, 500);
      }

      return jsonResponse({ student: studentProfile }, 201);
    }

    if (action === 'update_student') {
      const studentId = String(body?.student_id ?? '').trim();
      const fullName = String(body?.full_name ?? '').trim();

      if (!studentId || fullName.length < 2) {
        return jsonResponse({ error: 'ID siswa dan nama lengkap valid wajib diisi.' }, 400);
      }

      const { data: target, error: targetErr } = await supabaseAdmin
        .from('profiles')
        .select('id, role')
        .eq('id', studentId)
        .maybeSingle();

      if (targetErr || !target || target.role !== 'student') {
        return jsonResponse({ error: 'Akun siswa tidak ditemukan.' }, 404);
      }

      const { data: updated, error: updErr } = await supabaseAdmin
        .from('profiles')
        .update({ full_name: fullName })
        .eq('id', studentId)
        .select('id, username, full_name, role, is_active, created_at')
        .single();

      if (updErr) {
        return jsonResponse({ error: 'Gagal memperbarui nama siswa.' }, 500);
      }

      return jsonResponse({ student: updated });
    }

    if (action === 'reset_password') {
      const studentId = String(body?.student_id ?? '').trim();
      const newPassword = String(body?.new_password ?? '');

      if (!studentId || newPassword.length < 6) {
        return jsonResponse({ error: 'Password baru minimal 6 karakter.' }, 400);
      }

      const { data: target } = await supabaseAdmin
        .from('profiles')
        .select('id, role')
        .eq('id', studentId)
        .maybeSingle();

      if (!target || target.role !== 'student') {
        return jsonResponse({ error: 'Akun siswa tidak ditemukan.' }, 404);
      }

      const { error: resetErr } = await supabaseAdmin.auth.admin.updateUserById(studentId, {
        password: newPassword,
      });

      if (resetErr) {
        return jsonResponse({ error: 'Gagal mereset password siswa.' }, 500);
      }

      return jsonResponse({ success: true });
    }

    if (action === 'set_active') {
      const studentId = String(body?.student_id ?? '').trim();
      const isActive = Boolean(body?.is_active);

      if (!studentId) {
        return jsonResponse({ error: 'ID siswa wajib diisi.' }, 400);
      }

      const { data: target } = await supabaseAdmin
        .from('profiles')
        .select('id, role')
        .eq('id', studentId)
        .maybeSingle();

      if (!target || target.role !== 'student') {
        return jsonResponse({ error: 'Akun siswa tidak ditemukan.' }, 404);
      }

      const { error: banErr } = await supabaseAdmin.auth.admin.updateUserById(studentId, {
        ban_duration: isActive ? 'none' : '876000h',
      });

      if (banErr) {
        return jsonResponse({ error: 'Gagal memperbarui status autentikasi siswa.' }, 500);
      }

      const { data: updated, error: profErr } = await supabaseAdmin
        .from('profiles')
        .update({ is_active: isActive })
        .eq('id', studentId)
        .select('id, username, full_name, role, is_active, created_at')
        .single();

      if (profErr) {
        return jsonResponse({ error: 'Gagal memperbarui status profil siswa.' }, 500);
      }

      return jsonResponse({ student: updated });
    }

    return jsonResponse({ error: 'Aksi tidak dikenali.' }, 400);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return jsonResponse({ error: message }, 500);
  }
});
