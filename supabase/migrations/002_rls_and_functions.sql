-- 002_rls_and_functions.sql
-- Row Level Security policies and secure database helpers

-- Helper: check if current user is an active teacher
create or replace function public.is_active_teacher()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role = 'teacher'
      and is_active = true
  );
$$;

-- Helper: check if current user is an active student
create or replace function public.is_active_student()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role = 'student'
      and is_active = true
  );
$$;

-- Helper: check if active student is enrolled in a published course
create or replace function public.is_student_enrolled_published(p_course_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_active_student()
    and exists (
      select 1
      from public.enrollments e
      join public.courses c on c.id = e.course_id
      where e.course_id = p_course_id
        and e.student_id = auth.uid()
        and c.is_published = true
    );
$$;

-- Helper: atomic student username generator (STD<YEAR><4-DIGIT>, e.g. STD20260001)
create or replace function public.generate_student_username(p_year integer default extract(year from now())::integer)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_prefix text;
  v_num integer;
begin
  v_prefix := 'STD' || p_year::text;

  insert into public.username_counters (prefix, last_number)
  values (v_prefix, 1)
  on conflict (prefix)
  do update set last_number = public.username_counters.last_number + 1
  returning last_number into v_num;

  return v_prefix || lpad(v_num::text, 4, '0');
end;
$$;

revoke all on function public.generate_student_username(integer) from public, anon, authenticated;
grant execute on function public.generate_student_username(integer) to service_role;

-- Helper RPC: allow a student (or teacher) to review a SUBMITTED quiz attempt,
-- including correct answers and explanations, ONLY if the attempt already exists and belongs to them.
create or replace function public.get_attempt_review(p_attempt_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_attempt public.quiz_attempts%rowtype;
  v_items jsonb;
begin
  select * into v_attempt
  from public.quiz_attempts
  where id = p_attempt_id;

  if not found then
    raise exception 'Attempt tidak ditemukan.';
  end if;

  if not (
    public.is_active_teacher()
    or (public.is_active_student() and v_attempt.student_id = auth.uid())
  ) then
    raise exception 'Anda tidak memiliki akses ke hasil kuis ini.';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'question_id', q.id,
        'question_text', q.question_text,
        'order_index', q.order_index,
        'selected_option_id', ans.selected_option_id,
        'correct_option_id', ak.correct_option_id,
        'is_correct', coalesce(ans.is_correct, false),
        'explanation', coalesce(ak.explanation, ''),
        'options', (
          select coalesce(
            jsonb_agg(
              jsonb_build_object(
                'id', opt.id,
                'option_label', opt.option_label,
                'option_text', opt.option_text
              )
              order by opt.order_index asc
            ),
            '[]'::jsonb
          )
          from public.quiz_options opt
          where opt.question_id = q.id
        )
      )
      order by q.order_index asc
    ),
    '[]'::jsonb
  )
  into v_items
  from public.quiz_questions q
  left join public.quiz_answers ans
    on ans.question_id = q.id and ans.attempt_id = v_attempt.id
  left join public.quiz_answer_keys ak
    on ak.question_id = q.id
  where q.quiz_id = v_attempt.quiz_id;

  return jsonb_build_object(
    'attempt', jsonb_build_object(
      'id', v_attempt.id,
      'quiz_id', v_attempt.quiz_id,
      'score', v_attempt.score,
      'correct_count', v_attempt.correct_count,
      'total_questions', v_attempt.total_questions,
      'passed', v_attempt.passed,
      'submitted_at', v_attempt.submitted_at
    ),
    'items', v_items
  );
end;
$$;

revoke all on function public.get_attempt_review(uuid) from public, anon;
grant execute on function public.get_attempt_review(uuid) to authenticated;

-- Explicit table & schema grants for authenticated & service_role (enforced together with RLS below)
grant usage on schema public to authenticated, service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant all on all routines in schema public to service_role;
grant select on public.profiles, public.quiz_attempts, public.quiz_answers to authenticated;
grant select, insert, update, delete on
  public.courses,
  public.enrollments,
  public.meetings,
  public.topics,
  public.content_blocks,
  public.quizzes,
  public.quiz_questions,
  public.quiz_options,
  public.quiz_answer_keys
to authenticated;
revoke all on all tables in schema public from anon;

-- Enable RLS on all tables
alter table public.profiles enable row level security;
alter table public.username_counters enable row level security;
alter table public.courses enable row level security;
alter table public.enrollments enable row level security;
alter table public.meetings enable row level security;
alter table public.topics enable row level security;
alter table public.content_blocks enable row level security;
alter table public.quizzes enable row level security;
alter table public.quiz_questions enable row level security;
alter table public.quiz_options enable row level security;
alter table public.quiz_answer_keys enable row level security;
alter table public.quiz_attempts enable row level security;
alter table public.quiz_answers enable row level security;

-- PROFILES
drop policy if exists "profiles_select_self" on public.profiles;
create policy "profiles_select_self"
  on public.profiles for select
  to authenticated
  using (id = auth.uid());

drop policy if exists "profiles_select_teacher" on public.profiles;
create policy "profiles_select_teacher"
  on public.profiles for select
  to authenticated
  using (public.is_active_teacher());

-- COURSES
drop policy if exists "courses_teacher_all" on public.courses;
create policy "courses_teacher_all"
  on public.courses for all
  to authenticated
  using (public.is_active_teacher())
  with check (public.is_active_teacher());

drop policy if exists "courses_student_select" on public.courses;
create policy "courses_student_select"
  on public.courses for select
  to authenticated
  using (public.is_student_enrolled_published(id));

-- ENROLLMENTS
drop policy if exists "enrollments_teacher_all" on public.enrollments;
create policy "enrollments_teacher_all"
  on public.enrollments for all
  to authenticated
  using (public.is_active_teacher())
  with check (public.is_active_teacher());

drop policy if exists "enrollments_student_select" on public.enrollments;
create policy "enrollments_student_select"
  on public.enrollments for select
  to authenticated
  using (public.is_active_student() and student_id = auth.uid());

-- MEETINGS
drop policy if exists "meetings_teacher_all" on public.meetings;
create policy "meetings_teacher_all"
  on public.meetings for all
  to authenticated
  using (public.is_active_teacher())
  with check (public.is_active_teacher());

drop policy if exists "meetings_student_select" on public.meetings;
create policy "meetings_student_select"
  on public.meetings for select
  to authenticated
  using (public.is_student_enrolled_published(course_id));

-- TOPICS
drop policy if exists "topics_teacher_all" on public.topics;
create policy "topics_teacher_all"
  on public.topics for all
  to authenticated
  using (public.is_active_teacher())
  with check (public.is_active_teacher());

drop policy if exists "topics_student_select" on public.topics;
create policy "topics_student_select"
  on public.topics for select
  to authenticated
  using (
    exists (
      select 1 from public.meetings m
      where m.id = topics.meeting_id
        and public.is_student_enrolled_published(m.course_id)
    )
  );

-- CONTENT BLOCKS
drop policy if exists "content_blocks_teacher_all" on public.content_blocks;
create policy "content_blocks_teacher_all"
  on public.content_blocks for all
  to authenticated
  using (public.is_active_teacher())
  with check (public.is_active_teacher());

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
        and public.is_student_enrolled_published(m.course_id)
    )
  );

-- QUIZZES
drop policy if exists "quizzes_teacher_all" on public.quizzes;
create policy "quizzes_teacher_all"
  on public.quizzes for all
  to authenticated
  using (public.is_active_teacher())
  with check (public.is_active_teacher());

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
        and public.is_student_enrolled_published(m.course_id)
    )
  );

-- QUIZ QUESTIONS
drop policy if exists "quiz_questions_teacher_all" on public.quiz_questions;
create policy "quiz_questions_teacher_all"
  on public.quiz_questions for all
  to authenticated
  using (public.is_active_teacher())
  with check (public.is_active_teacher());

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
        and public.is_student_enrolled_published(m.course_id)
    )
  );

-- QUIZ OPTIONS
drop policy if exists "quiz_options_teacher_all" on public.quiz_options;
create policy "quiz_options_teacher_all"
  on public.quiz_options for all
  to authenticated
  using (public.is_active_teacher())
  with check (public.is_active_teacher());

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
        and public.is_student_enrolled_published(m.course_id)
    )
  );

-- QUIZ ANSWER KEYS (Teacher ONLY - Students have zero direct access)
drop policy if exists "quiz_answer_keys_teacher_all" on public.quiz_answer_keys;
create policy "quiz_answer_keys_teacher_all"
  on public.quiz_answer_keys for all
  to authenticated
  using (public.is_active_teacher())
  with check (public.is_active_teacher());

-- QUIZ ATTEMPTS (Inserted only by service_role in submit-quiz Edge Function)
drop policy if exists "quiz_attempts_teacher_select" on public.quiz_attempts;
create policy "quiz_attempts_teacher_select"
  on public.quiz_attempts for select
  to authenticated
  using (public.is_active_teacher());

drop policy if exists "quiz_attempts_student_select" on public.quiz_attempts;
create policy "quiz_attempts_student_select"
  on public.quiz_attempts for select
  to authenticated
  using (public.is_active_student() and student_id = auth.uid());

-- QUIZ ANSWERS (Inserted only by service_role in submit-quiz Edge Function)
drop policy if exists "quiz_answers_teacher_select" on public.quiz_answers;
create policy "quiz_answers_teacher_select"
  on public.quiz_answers for select
  to authenticated
  using (public.is_active_teacher());

drop policy if exists "quiz_answers_student_select" on public.quiz_answers;
create policy "quiz_answers_student_select"
  on public.quiz_answers for select
  to authenticated
  using (
    public.is_active_student()
    and exists (
      select 1 from public.quiz_attempts qa
      where qa.id = quiz_answers.attempt_id
        and qa.student_id = auth.uid()
    )
  );
