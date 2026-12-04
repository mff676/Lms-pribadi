-- 004_bootstrap_teacher_example.sql
-- Jalankan SQL ini SETELAH membuat user pertama di Supabase Dashboard -> Authentication -> Users:
--   Email   : tch0001@lms.internal
--   Password: (password teacher yang Anda tentukan)
--   Auto Confirm User: ON (dicentang)
--
-- Ganti <UUID_USER_DARI_AUTH> dengan User UID dari auth.users, lalu jalankan:

insert into public.profiles (id, username, full_name, role, is_active)
select
  id,
  'TCH0001',
  'Guru GameMaker',
  'teacher',
  true
from auth.users
where email = 'tch0001@lms.internal'
on conflict (id) do nothing;
