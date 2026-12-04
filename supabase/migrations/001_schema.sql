-- 001_schema.sql
-- GameMaker LMS core relational schema (non-destructive, idempotent)

create extension if not exists pgcrypto;

-- 1. Profiles (linked 1:1 with auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique,
  full_name text not null,
  role text not null check (role in ('teacher', 'student')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Atomic counter for student usernames (STD<YEAR><4-DIGIT>)
create table if not exists public.username_counters (
  prefix text primary key,
  last_number integer not null default 0
);

-- 3. Courses
create table if not exists public.courses (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text not null default '',
  level text not null default 'Beginner',
  is_published boolean not null default false,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 4. Enrollments (assigning courses to students)
create table if not exists public.enrollments (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  enrolled_at timestamptz not null default now(),
  unique (course_id, student_id)
);

-- 5. Meetings inside a Course
create table if not exists public.meetings (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  title text not null,
  description text not null default '',
  order_index integer not null default 1,
  created_at timestamptz not null default now()
);

-- 6. Topics inside a Meeting
create table if not exists public.topics (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meetings(id) on delete cascade,
  title text not null,
  description text not null default '',
  order_index integer not null default 1,
  created_at timestamptz not null default now()
);

-- 7. Content Blocks inside a Topic (text, image, pdf, video)
create table if not exists public.content_blocks (
  id uuid primary key default gen_random_uuid(),
  topic_id uuid not null references public.topics(id) on delete cascade,
  block_type text not null check (block_type in ('text', 'image', 'pdf', 'video')),
  title text not null default '',
  text_content text not null default '',
  storage_path text,
  external_url text,
  order_index integer not null default 1,
  created_at timestamptz not null default now()
);

-- 8. Quizzes connected to a Topic (1 Topic can have multiple quizzes)
create table if not exists public.quizzes (
  id uuid primary key default gen_random_uuid(),
  topic_id uuid not null references public.topics(id) on delete cascade,
  title text not null,
  description text not null default '',
  passing_score integer not null default 70 check (passing_score between 0 and 100),
  is_published boolean not null default true,
  order_index integer not null default 1,
  created_at timestamptz not null default now()
);

-- 9. Quiz Questions
create table if not exists public.quiz_questions (
  id uuid primary key default gen_random_uuid(),
  quiz_id uuid not null references public.quizzes(id) on delete cascade,
  question_text text not null,
  image_path text,
  order_index integer not null default 1,
  created_at timestamptz not null default now()
);

-- 10. Quiz Options (never stores correctness flag)
create table if not exists public.quiz_options (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.quiz_questions(id) on delete cascade,
  option_label text not null,
  option_text text not null,
  order_index integer not null default 1
);

-- 11. Quiz Answer Keys & Explanation (private: blocked from student RLS)
create table if not exists public.quiz_answer_keys (
  question_id uuid primary key references public.quiz_questions(id) on delete cascade,
  correct_option_id uuid not null references public.quiz_options(id) on delete cascade,
  explanation text not null default ''
);

-- 12. Quiz Attempts (created exclusively by submit-quiz Edge Function)
create table if not exists public.quiz_attempts (
  id uuid primary key default gen_random_uuid(),
  quiz_id uuid not null references public.quizzes(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  score integer not null check (score between 0 and 100),
  correct_count integer not null default 0,
  total_questions integer not null default 0,
  passed boolean not null default false,
  submitted_at timestamptz not null default now()
);

-- 13. Quiz Answers per Attempt
create table if not exists public.quiz_answers (
  id uuid primary key default gen_random_uuid(),
  attempt_id uuid not null references public.quiz_attempts(id) on delete cascade,
  question_id uuid not null references public.quiz_questions(id) on delete cascade,
  selected_option_id uuid references public.quiz_options(id) on delete set null,
  is_correct boolean not null default false
);

-- Helpful indexes
create index if not exists idx_enrollments_student on public.enrollments(student_id);
create index if not exists idx_enrollments_course on public.enrollments(course_id);
create index if not exists idx_meetings_course on public.meetings(course_id, order_index);
create index if not exists idx_topics_meeting on public.topics(meeting_id, order_index);
create index if not exists idx_content_blocks_topic on public.content_blocks(topic_id, order_index);
create index if not exists idx_quizzes_topic on public.quizzes(topic_id, order_index);
create index if not exists idx_quiz_questions_quiz on public.quiz_questions(quiz_id, order_index);
create index if not exists idx_quiz_options_question on public.quiz_options(question_id, order_index);
create index if not exists idx_quiz_attempts_student_quiz on public.quiz_attempts(student_id, quiz_id, submitted_at desc);
create index if not exists idx_quiz_answers_attempt on public.quiz_answers(attempt_id);

-- Automatic updated_at trigger
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

drop trigger if exists trg_courses_updated_at on public.courses;
create trigger trg_courses_updated_at
  before update on public.courses
  for each row execute function public.set_updated_at();
