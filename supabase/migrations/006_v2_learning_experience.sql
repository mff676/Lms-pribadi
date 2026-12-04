-- 006_v2_learning_experience.sql
-- GameMaker LMS v2.0 non-destructive, idempotent schema & RLS upgrade

-- 1. Add lock toggle to meetings (default unlocked so existing meetings remain accessible)
alter table public.meetings
  add column if not exists is_locked boolean not null default false;

-- 2. Extend content_blocks for image_compare & block metadata
alter table public.content_blocks
  add column if not exists secondary_storage_path text;

alter table public.content_blocks
  add column if not exists meta jsonb not null default '{}'::jsonb;

-- Safely update block_type check constraint to allow 'image_compare'
do $$
declare
  v_constraint record;
begin
  for v_constraint in
    select c.conname
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'content_blocks'
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%block_type%'
  loop
    execute format('alter table public.content_blocks drop constraint if exists %I', v_constraint.conname);
  end loop;
end $$;

alter table public.content_blocks
  add constraint content_blocks_block_type_check
  check (block_type in ('text', 'image', 'image_compare', 'pdf', 'video'));

-- 3. Create topic_completions table for tracking "Tandai Selesai Dibaca"
create table if not exists public.topic_completions (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  topic_id uuid not null references public.topics(id) on delete cascade,
  completed_at timestamptz not null default now(),
  unique (student_id, topic_id)
);

create index if not exists idx_topic_completions_student
  on public.topic_completions(student_id, topic_id);

alter table public.topic_completions enable row level security;

-- Explicit privileges for topic_completions (matching 005_grants.sql pattern)
grant select, insert, delete on public.topic_completions to authenticated;
grant all on public.topic_completions to service_role;
revoke all on public.topic_completions from anon;

-- 4. RLS policies for topic_completions
drop policy if exists "topic_completions_teacher_select" on public.topic_completions;
create policy "topic_completions_teacher_select"
  on public.topic_completions for select
  to authenticated
  using (public.is_active_teacher());

drop policy if exists "topic_completions_student_select" on public.topic_completions;
create policy "topic_completions_student_select"
  on public.topic_completions for select
  to authenticated
  using (public.is_active_student() and student_id = auth.uid());

drop policy if exists "topic_completions_student_insert" on public.topic_completions;
create policy "topic_completions_student_insert"
  on public.topic_completions for insert
  to authenticated
  with check (
    public.is_active_student()
    and student_id = auth.uid()
    and exists (
      select 1
      from public.topics t
      join public.meetings m on m.id = t.meeting_id
      where t.id = topic_completions.topic_id
        and m.is_locked = false
        and public.is_student_enrolled_published(m.course_id)
    )
  );

drop policy if exists "topic_completions_student_delete" on public.topic_completions;
create policy "topic_completions_student_delete"
  on public.topic_completions for delete
  to authenticated
  using (
    public.is_active_student()
    and student_id = auth.uid()
    and exists (
      select 1
      from public.topics t
      join public.meetings m on m.id = t.meeting_id
      where t.id = topic_completions.topic_id
        and m.is_locked = false
        and public.is_student_enrolled_published(m.course_id)
    )
  );

-- 5. Update student SELECT policies to block locked meetings (while meetings_student_select remains unlocked so titles show)
drop policy if exists "topics_student_select" on public.topics;
create policy "topics_student_select"
  on public.topics for select
  to authenticated
  using (
    exists (
      select 1 from public.meetings m
      where m.id = topics.meeting_id
        and m.is_locked = false
        and public.is_student_enrolled_published(m.course_id)
    )
  );

drop policy if exists "content_blocks_student_select" on public.content_blocks;
create policy "content_blocks_student_select"
  on public.content_blocks for select
  to authenticated
  using (
    exists (
      select 1
      from public.topics t
      join public.meetings m on m.id = t.meeting_id
      where t.id = content_blocks.topic_id
        and m.is_locked = false
        and public.is_student_enrolled_published(m.course_id)
    )
  );

drop policy if exists "quizzes_student_select" on public.quizzes;
create policy "quizzes_student_select"
  on public.quizzes for select
  to authenticated
  using (
    is_published = true
    and exists (
      select 1
      from public.topics t
      join public.meetings m on m.id = t.meeting_id
      where t.id = quizzes.topic_id
        and m.is_locked = false
        and public.is_student_enrolled_published(m.course_id)
    )
  );

drop policy if exists "quiz_questions_student_select" on public.quiz_questions;
create policy "quiz_questions_student_select"
  on public.quiz_questions for select
  to authenticated
  using (
    exists (
      select 1
      from public.quizzes qz
      join public.topics t on t.id = qz.topic_id
      join public.meetings m on m.id = t.meeting_id
      where qz.id = quiz_questions.quiz_id
        and qz.is_published = true
        and m.is_locked = false
        and public.is_student_enrolled_published(m.course_id)
    )
  );

drop policy if exists "quiz_options_student_select" on public.quiz_options;
create policy "quiz_options_student_select"
  on public.quiz_options for select
  to authenticated
  using (
    exists (
      select 1
      from public.quiz_questions qq
      join public.quizzes qz on qz.id = qq.quiz_id
      join public.topics t on t.id = qz.topic_id
      join public.meetings m on m.id = t.meeting_id
      where qq.id = quiz_options.question_id
        and qz.is_published = true
        and m.is_locked = false
        and public.is_student_enrolled_published(m.course_id)
    )
  );
