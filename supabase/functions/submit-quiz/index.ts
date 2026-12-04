import { corsHeaders, jsonResponse } from '../_shared/cors.ts';
import { getAuthenticatedProfile } from '../_shared/supabase.ts';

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

    if (auth.profile.role !== 'student') {
      return jsonResponse({ error: 'Hanya student yang dapat mengirim jawaban kuis.' }, 403);
    }

    const body = await req.json();
    const quizId = String(body?.quiz_id ?? '').trim();
    const submittedAnswers = (body?.answers ?? {}) as Record<string, string>;

    if (!quizId) {
      return jsonResponse({ error: 'ID kuis wajib diisi.' }, 400);
    }

    const { supabaseAdmin, profile } = auth;

    // Fetch quiz -> topic -> meeting -> course to verify published & enrollment
    const { data: quiz, error: quizErr } = await supabaseAdmin
      .from('quizzes')
      .select(`
        id,
        title,
        passing_score,
        is_published,
        topics!inner (
          id,
          meetings!inner (
            id,
            course_id,
            courses!inner (
              id,
              is_published
            )
          )
        )
      `)
      .eq('id', quizId)
      .maybeSingle();

    if (quizErr || !quiz || !quiz.is_published) {
      return jsonResponse({ error: 'Kuis tidak ditemukan atau belum dipublikasikan.' }, 404);
    }

    const topicObj = Array.isArray(quiz.topics) ? quiz.topics[0] : quiz.topics;
    const meetingObj = Array.isArray(topicObj?.meetings) ? topicObj.meetings[0] : topicObj?.meetings;
    const courseObj = Array.isArray(meetingObj?.courses) ? meetingObj.courses[0] : meetingObj?.courses;
    const courseId = meetingObj?.course_id;

    if (!courseId || !courseObj?.is_published) {
      return jsonResponse({ error: 'Course belum dipublikasikan.' }, 403);
    }

    const { data: enrollment } = await supabaseAdmin
      .from('enrollments')
      .select('id')
      .eq('course_id', courseId)
      .eq('student_id', profile.id)
      .maybeSingle();

    if (!enrollment) {
      return jsonResponse({ error: 'Anda tidak terdaftar pada course ini.' }, 403);
    }

    // Fetch questions, options, and private answer keys
    const { data: questions, error: qErr } = await supabaseAdmin
      .from('quiz_questions')
      .select('id, question_text, order_index')
      .eq('quiz_id', quizId)
      .order('order_index', { ascending: true });

    if (qErr || !questions || questions.length === 0) {
      return jsonResponse({ error: 'Kuis belum memiliki soal.' }, 400);
    }

    const questionIds = questions.map((q) => q.id);

    const [{ data: options, error: optErr }, { data: answerKeys, error: keyErr }] = await Promise.all([
      supabaseAdmin
        .from('quiz_options')
        .select('id, question_id, option_label, option_text, order_index')
        .in('question_id', questionIds)
        .order('order_index', { ascending: true }),
      supabaseAdmin
        .from('quiz_answer_keys')
        .select('question_id, correct_option_id, explanation')
        .in('question_id', questionIds),
    ]);

    if (optErr || keyErr) {
      return jsonResponse({ error: 'Gagal memuat data soal kuis.' }, 500);
    }

    const optionsByQuestion = new Map<string, Array<{ id: string; option_label: string; option_text: string }>>();
    for (const opt of options ?? []) {
      const list = optionsByQuestion.get(opt.question_id) ?? [];
      list.push(opt);
      optionsByQuestion.set(opt.question_id, list);
    }

    const keyByQuestion = new Map<string, { correct_option_id: string; explanation: string }>();
    for (const k of answerKeys ?? []) {
      keyByQuestion.set(k.question_id, {
        correct_option_id: k.correct_option_id,
        explanation: k.explanation ?? '',
      });
    }

    let correctCount = 0;
    const totalQuestions = questions.length;
    const gradedRows: Array<{
      question_id: string;
      selected_option_id: string | null;
      is_correct: boolean;
      correct_option_id: string | null;
      explanation: string;
      question_text: string;
      order_index: number;
      options: Array<{ id: string; option_label: string; option_text: string }>;
    }> = [];

    for (const q of questions) {
      const qOptions = optionsByQuestion.get(q.id) ?? [];
      const validOptionIds = new Set(qOptions.map((o) => o.id));
      const rawSelected = submittedAnswers[q.id];
      const selectedOptionId =
        typeof rawSelected === 'string' && validOptionIds.has(rawSelected) ? rawSelected : null;

      const key = keyByQuestion.get(q.id);
      const correctOptionId = key?.correct_option_id ?? null;
      const isCorrect = Boolean(selectedOptionId && correctOptionId && selectedOptionId === correctOptionId);

      if (isCorrect) {
        correctCount += 1;
      }

      gradedRows.push({
        question_id: q.id,
        selected_option_id: selectedOptionId,
        is_correct: isCorrect,
        correct_option_id: correctOptionId,
        explanation: key?.explanation ?? '',
        question_text: q.question_text,
        order_index: q.order_index,
        options: qOptions,
      });
    }

    const score = Math.round((correctCount / totalQuestions) * 100);
    const passed = score >= quiz.passing_score;

    const { data: attempt, error: attemptErr } = await supabaseAdmin
      .from('quiz_attempts')
      .insert({
        quiz_id: quizId,
        student_id: profile.id,
        score,
        correct_count: correctCount,
        total_questions: totalQuestions,
        passed,
      })
      .select('id, quiz_id, score, correct_count, total_questions, passed, submitted_at')
      .single();

    if (attemptErr || !attempt) {
      return jsonResponse({ error: 'Gagal menyimpan hasil kuis.' }, 500);
    }

    const answerInserts = gradedRows.map((row) => ({
      attempt_id: attempt.id,
      question_id: row.question_id,
      selected_option_id: row.selected_option_id,
      is_correct: row.is_correct,
    }));

    const { error: ansInsertErr } = await supabaseAdmin.from('quiz_answers').insert(answerInserts);
    if (ansInsertErr) {
      await supabaseAdmin.from('quiz_attempts').delete().eq('id', attempt.id);
      return jsonResponse({ error: 'Gagal menyimpan detail jawaban kuis.' }, 500);
    }

    return jsonResponse({
      attempt,
      items: gradedRows,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    return jsonResponse({ error: message }, 500);
  }
});
