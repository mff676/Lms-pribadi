-- 003_storage.sql
-- Private Supabase Storage bucket and RLS policies for course materials

insert into storage.buckets (id, name, public)
values ('course-materials', 'course-materials', false)
on conflict (id) do update set public = false;

-- Teachers have full access to files inside course-materials
drop policy if exists "storage_teacher_all" on storage.objects;
create policy "storage_teacher_all"
  on storage.objects for all
  to authenticated
  using (
    bucket_id = 'course-materials'
    and public.is_active_teacher()
  )
  with check (
    bucket_id = 'course-materials'
    and public.is_active_teacher()
  );

-- Students can only read/sign files inside courses/<course_id>/... where they are enrolled and course is published
drop policy if exists "storage_student_select" on storage.objects;
create policy "storage_student_select"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'course-materials'
    and public.is_active_student()
    and (storage.foldername(name))[1] = 'courses'
    and exists (
      select 1
      from public.enrollments e
      join public.courses c on c.id = e.course_id
      where e.student_id = auth.uid()
        and c.is_published = true
        and c.id::text = (storage.foldername(name))[2]
    )
  );
