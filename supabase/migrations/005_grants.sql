-- 005_grants.sql
-- Explicit PostgreSQL privileges for 'authenticated' and 'service_role'.
-- RLS policies still enforce row-level and role-level access control on top of these grants.

grant usage on schema public to authenticated, service_role;

-- Full privileges for Edge Functions (service_role)
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant all on all routines in schema public to service_role;

-- Read-only from client (writes handled securely by Edge Functions using service_role)
grant select on public.profiles to authenticated;
grant select on public.quiz_attempts to authenticated;
grant select on public.quiz_answers to authenticated;

-- Teacher manages CRUD via RLS; Students restricted to SELECT via RLS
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

-- Ensure anon role has no direct table access
revoke all on all tables in schema public from anon;

-- Ensure helper functions are executable by authenticated users
grant execute on function public.is_active_teacher() to authenticated;
grant execute on function public.is_active_student() to authenticated;
grant execute on function public.is_student_enrolled_published(uuid) to authenticated;
grant execute on function public.get_attempt_review(uuid) to authenticated;
