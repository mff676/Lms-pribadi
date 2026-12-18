import test from 'node:test';
import assert from 'node:assert/strict';
import {
  toInternalEmail,
  isValidUsername,
  escapeHtml,
  sanitizeFileName,
  renderRichText,
  parseVideoEmbed,
  computeCourseProgress,
  computeLearningProgress,
  buildCourseSequence,
} from '../assets/js/utils.js';
import {
  parseAndValidateCourseImport,
  SAMPLE_IMPORT_TEMPLATE,
} from '../assets/js/teacher/import-schema.js';
import {
  findEmptyGmlExplanations,
  highlightGml,
  renderRichContent,
} from '../assets/js/content-renderer.js';
import {
  getDateLocale,
  getLang,
  renderLanguageToggle,
  setLang,
  t,
} from '../assets/js/i18n.js';
import {
  buildMeetingReportData,
  formatMeetingReportPlainText,
  pickRepresentativeAttempt,
  renderMeetingReportHtml,
} from '../assets/js/meeting-report.js';

test('toInternalEmail normalizes username to internal email', () => {
  assert.equal(toInternalEmail('TCH0001'), 'tch0001@lms.internal');
  assert.equal(toInternalEmail('  STD20260001 '), 'std20260001@lms.internal');
  assert.equal(toInternalEmail(''), '');
});

test('isValidUsername validates allowed username characters', () => {
  assert.equal(isValidUsername('TCH0001'), true);
  assert.equal(isValidUsername('STD20260001'), true);
  assert.equal(isValidUsername('ab'), false);
  assert.equal(isValidUsername('user@domain.com'), false);
});

test('escapeHtml & renderRichText prevent XSS and format GML code blocks', () => {
  const escaped = escapeHtml('<script>alert("xss")</script>');
  assert.equal(escaped.includes('<script>'), false);

  const html = renderRichText('## Judul\n\n- Poin **penting**\n\n```gml\nx += 4;\n```');
  assert.match(html, /<h3>Judul<\/h3>/);
  assert.match(html, /<li>Poin <strong>penting<\/strong><\/li>/);
  assert.match(html, /<pre><code>x \+= 4;<\/code><\/pre>/);

  const xssHtml = renderRichText('<img src=x onerror=alert(1)>');
  assert.equal(xssHtml.includes('<img'), false);
});

test('sanitizeFileName cleans unsafe characters', () => {
  assert.equal(sanitizeFileName('Modul Pertemuan #1 (Final).PDF'), 'modul-pertemuan-1-final-.pdf');
});

test('parseVideoEmbed supports YouTube unlisted, youtu.be, Vimeo, Google Drive, and rejects javascript:', () => {
  const ytWatch = parseVideoEmbed('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.equal(ytWatch?.provider, 'youtube');
  assert.equal(ytWatch?.mode, 'embed');
  assert.equal(ytWatch?.embedUrl, 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');

  const ytShort = parseVideoEmbed('https://youtu.be/dQw4w9WgXcQ');
  assert.equal(ytShort?.embedUrl, 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');

  const vimeo = parseVideoEmbed('https://vimeo.com/123456789');
  assert.equal(vimeo?.provider, 'vimeo');
  assert.equal(vimeo?.embedUrl, 'https://player.vimeo.com/video/123456789');

  const gdrive = parseVideoEmbed('https://drive.google.com/file/d/abcDEF123_45/view');
  assert.equal(gdrive?.provider, 'gdrive');
  assert.equal(gdrive?.embedUrl, 'https://drive.google.com/file/d/abcDEF123_45/preview');

  assert.equal(parseVideoEmbed('javascript:alert(1)'), null);
  assert.equal(parseVideoEmbed('not a url'), null);
});

test('computeCourseProgress uses highest score across unlimited attempts with passing threshold', () => {
  const quizzes = [
    { id: 'q1', passing_score: 70 },
    { id: 'q2', passing_score: 70 },
    { id: 'q3', passing_score: 70 },
  ];

  const attempts = [
    { quiz_id: 'q1', score: 50 },
    { quiz_id: 'q1', score: 85 }, // highest is 85 -> passed
    { quiz_id: 'q2', score: 65 }, // highest is 65 -> not passed
    { quiz_id: 'q3', score: 70 }, // exact 70 -> passed
    { quiz_id: 'q3', score: 40 }, // later lower attempt must NOT lower progress
  ];

  const progress = computeCourseProgress(quizzes, attempts);
  assert.equal(progress.totalQuizzes, 3);
  assert.equal(progress.passedQuizzes, 2);
  assert.equal(progress.percentage, 67);
  assert.equal(progress.detailsByQuizId.q1.bestScore, 85);
  assert.equal(progress.detailsByQuizId.q1.passed, true);
  assert.equal(progress.detailsByQuizId.q2.passed, false);
  assert.equal(progress.detailsByQuizId.q3.bestScore, 70);
  assert.equal(progress.detailsByQuizId.q3.passed, true);
});

test('computeCourseProgress handles empty quiz list cleanly', () => {
  const progress = computeCourseProgress([], []);
  assert.equal(progress.totalQuizzes, 0);
  assert.equal(progress.passedQuizzes, 0);
  assert.equal(progress.percentage, 0);
});

test('buildCourseSequence orders topics and quizzes linearly across meetings', () => {
  const meetings = [
    { id: 'm2', order_index: 2 },
    { id: 'm1', order_index: 1 },
  ];
  const topics = [
    { id: 't1', meeting_id: 'm1', title: 'Topik 1', order_index: 1 },
    { id: 't2', meeting_id: 'm1', title: 'Topik 2', order_index: 2 },
    { id: 't3', meeting_id: 'm2', title: 'Topik 3', order_index: 1 },
  ];
  const quizzes = [
    { id: 'q1', topic_id: 't1', title: 'Kuis 1', order_index: 1 },
    { id: 'q2', topic_id: 't1', title: 'Kuis 2', order_index: 2 },
  ];

  const seq = buildCourseSequence(meetings, topics, quizzes);
  assert.deepEqual(
    seq.map((s) => s.label),
    ['Topik 1', 'Kuis: Kuis 1', 'Kuis: Kuis 2', 'Topik 2', 'Topik 3']
  );
});

test('parseAndValidateCourseImport validates template and rejects invalid quiz keys', () => {
  const parsed = parseAndValidateCourseImport(JSON.stringify(SAMPLE_IMPORT_TEMPLATE));
  assert.equal(parsed.meetings.length, 1);
  assert.equal(parsed.meetings[0].topics[0].quizzes[0].questions[0].correct_label, 'A');

  assert.throws(
    () =>
      parseAndValidateCourseImport({
        meetings: [
          {
            title: 'M1',
            topics: [
              {
                title: 'T1',
                quizzes: [
                  {
                    title: 'Q1',
                    questions: [
                      {
                        question: 'Apa ini?',
                        options: { A: '1', B: '2', C: '3', D: '4' },
                        correct: 'E',
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      }),
    /harus salah satu dari A, B, C, atau D/
  );
});

test('content-renderer renders vocab card, keycaps, markdown table, and callouts safely', () => {
  const md = [
    ':::vocab',
    'term: point_direction',
    'desc: Menghitung sudut arah ke target.',
    ':::',
    '',
    'Tekan [[Ctrl]] + [[S]] lalu [[F5]], dan perhatikan `[[literal]]`.',
    '',
    '| Tombol | Aksi | Rumus |',
    '| --- | --- | --- |',
    '| [[W]] | Naik **ke atas** | `y += -4` |',
    '',
    ':::mission',
    'Selesaikan arena Room1.',
    ':::',
    ':::tip',
    'title: Trik Cepat',
    'Simpan proyek berkala.',
    ':::',
    ':::warning',
    'Jangan lupa cek collision.',
    ':::',
  ].join('\n');

  const html = renderRichContent(md, { basePath: '../..' });
  assert.match(html, /class="vocab-card"/);
  assert.match(html, /src="\.\.\/\.\.\/assets\/images\/gamemaker-bot\.svg"/);
  assert.match(html, />POINT_DIRECTION</);
  assert.match(html, /<kbd class="keycap">Ctrl<\/kbd>/);
  assert.match(html, /<kbd class="keycap">F5<\/kbd>/);
  assert.match(html, /<code>\[\[literal\]\]<\/code>/);
  assert.match(html, /<table class="lesson-table">/);
  assert.match(html, /<strong>ke atas<\/strong>/);
  assert.match(html, /class="callout-box callout-mission"/);
  assert.match(html, /Trik Cepat/);
  assert.match(html, /class="callout-box callout-warning"/);
});

test('content-renderer highlights GML, enforces anti-copy by default, and renders @explain', () => {
  const md = [
    ':::gml',
    '```gml',
    '// Gerak atas',
    'if (!instance_place(x, y - 4, obj_wall)) {',
    '    y += -4;',
    '    show_debug_message("ok");',
    '}',
    '```',
    '@explain',
    '- `instance_place(...)`: Mengecek tembok di atas.',
    ':::',
  ].join('\n');

  const studentHtml = renderRichContent(md, { allowCopy: false });
  assert.match(studentHtml, /data-anti-copy="true"/);
  assert.equal(/Ketik sendiri di GameMaker/i.test(studentHtml), false);
  assert.equal(/Copy Code/i.test(studentHtml), false);
  assert.match(studentHtml, /class="gml-comment"/);
  assert.match(studentHtml, /class="gml-keyword">if<\/span>/);
  assert.match(studentHtml, /class="gml-function">instance_place<\/span>/);
  assert.match(studentHtml, /class="gml-variable">y<\/span>/);
  assert.match(studentHtml, /class="gml-number">4<\/span>/);
  assert.match(studentHtml, /class="gml-string">&quot;ok&quot;<\/span>/);
  assert.match(studentHtml, /Penjelasan Fungsi Kode/);
  assert.match(studentHtml, /Mengecek tembok di atas\./);

  const teacherHtml = renderRichContent(md, { allowCopy: true });
  assert.equal(teacherHtml.includes('data-anti-copy="true"'), false);
  assert.match(teacherHtml, /Mode Pratinjau Pengajar/);
});

test('content-renderer prevents XSS and findEmptyGmlExplanations detects missing @explain', () => {
  const xss = [
    '## <script>alert(1)</script>',
    '| <img src=x onerror=alert(1)> | B |',
    '| --- | --- |',
    '| [[<svg onload=alert(1)>]] | `x` |',
  ].join('\n');
  const html = renderRichContent(xss);
  assert.equal(html.includes('<script>'), false);
  assert.equal(html.includes('<img'), false);
  assert.equal(html.includes('<svg'), false);

  const highlighted = highlightGml('var s = "<script>x</script>";');
  assert.equal(highlighted.includes('<script>'), false);

  const missing = findEmptyGmlExplanations(
    ':::gml\n```gml\nx += 1;\n```\n:::\n:::gml\n```gml\ny += 1;\n```\n@explain\n- Geser Y\n:::'
  );
  assert.deepEqual(missing, [1]);
});

test('computeLearningProgress combines passed quizzes and completed non-quiz topics', () => {
  const topics = [
    { id: 't1', title: 'Topic dengan kuis' },
    { id: 't2', title: 'Topic bacaan saja 1' },
    { id: 't3', title: 'Topic bacaan saja 2' },
  ];
  const quizzes = [
    { id: 'q1', topic_id: 't1', passing_score: 70 },
  ];
  const attempts = [
    { quiz_id: 'q1', score: 80 },
  ];
  const completedTopicIds = new Set(['t1', 't2']);

  const progress = computeLearningProgress({
    topics,
    quizzes,
    attempts,
    completedTopicIds,
  });

  // t1 has quiz q1 (so t1 is tracked via q1=passed), t2 & t3 are non-quiz topics (t2=done, t3=not done)
  // total = 1 quiz + 2 non-quiz topics = 3; completed = 1 + 1 = 2 -> 67%
  assert.equal(progress.totalItems, 3);
  assert.equal(progress.completedItems, 2);
  assert.equal(progress.passedQuizzes, 1);
  assert.equal(progress.completedNonQuizTopics, 1);
  assert.equal(progress.percentage, 67);
});

test('parseAndValidateCourseImport v2 supports is_locked, image_slot, image_compare, and rejects :::gml without @explain', () => {
  const parsedSample = parseAndValidateCourseImport(JSON.stringify(SAMPLE_IMPORT_TEMPLATE));
  const m0 = parsedSample.meetings[0];
  assert.equal(m0.is_locked, false);

  const contents = m0.topics[0].contents;
  assert.equal(contents[0].block_type, 'text');
  assert.equal(contents[1].block_type, 'image');
  assert.equal(contents[1].storage_path, null);
  assert.match(contents[1].meta.placeholder_hint, /Screenshot/);

  assert.equal(contents[2].block_type, 'image_compare');
  assert.equal(contents[2].storage_path, null);
  assert.equal(contents[2].secondary_storage_path, null);
  assert.equal(contents[2].meta.before_label, 'Salah (Top Left)');
  assert.equal(contents[2].meta.after_label, 'Benar (Middle Left)');

  const lockedMeeting = parseAndValidateCourseImport({
    meetings: [
      {
        title: 'Meeting 2',
        is_locked: true,
        topics: [{ title: 'Topic A', contents: [{ type: 'text', body: 'Halo' }] }],
      },
    ],
  });
  assert.equal(lockedMeeting.meetings[0].is_locked, true);

  assert.throws(
    () =>
      parseAndValidateCourseImport({
        meetings: [
          {
            title: 'M1',
            topics: [
              {
                title: 'T1',
                contents: [
                  {
                    type: 'text',
                    body: ':::gml\n```gml\nx += 4;\n```\n:::',
                  },
                ],
              },
            ],
          },
        ],
      }),
    /tanpa bagian @explain/
  );

  assert.throws(
    () =>
      parseAndValidateCourseImport({
        meetings: [
          {
            title: 'M1',
            topics: [
              {
                title: 'T1',
                contents: [{ type: 'audio', title: 'BGM' }],
              },
            ],
          },
        ],
      }),
    /tidak didukung/
  );
});

test('i18n switches between Indonesian and English with localStorage persistence and updates renderer/utils', () => {
  const store = new Map();
  const prevWindow = globalThis.window;
  globalThis.window = {
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    },
  };

  try {
    assert.equal(getLang(), 'id');
    assert.equal(getDateLocale(), 'id-ID');
    assert.equal(t('student.meeting.markCompleteBtn'), 'Tandai Selesai Dibaca');

    setLang('en');
    assert.equal(getLang(), 'en');
    assert.equal(store.get('gm_lms_lang'), 'en');
    assert.equal(getDateLocale(), 'en-US');
    assert.equal(t('student.meeting.markCompleteBtn'), 'Mark as Read');
    assert.match(renderLanguageToggle(), /data-set-lang="en"[^>]*aria-pressed="true"/);

    const gmlHtmlEn = renderRichContent(
      ':::gml\n```gml\nx += 4;\n```\n@explain\n- Move right\n:::',
      { allowCopy: false }
    );
    assert.match(gmlHtmlEn, /Code Function Explanation/);

    const seqEn = buildCourseSequence(
      [{ id: 'm1', order_index: 1 }],
      [{ id: 't1', meeting_id: 'm1', title: 'Movement', order_index: 1 }],
      [{ id: 'q1', topic_id: 't1', title: 'Check', order_index: 1 }]
    );
    assert.equal(seqEn[1].label, 'Quiz: Check');

    // Invalid lang falls back to Indonesian
    setLang('fr');
    assert.equal(getLang(), 'id');
    assert.equal(t('nav.logout'), 'Keluar');
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
  }
});

test('meeting-report builds comprehension analysis, gentle evaluation, HTML, and plain text in ID and EN', () => {
  const student = { full_name: 'Andi Pratama', username: 'STD20260001' };
  const course = { id: 'c1', title: 'GameMaker Beginner', level: 'Beginner' };
  const meeting = { id: 'm1', title: 'Meeting 1: Kontrol Tank' };
  const topics = [
    { id: 't1', title: 'Gerak WASD', description: 'Mengatur posisi x dan y tank', order_index: 1 },
    { id: 't2', title: 'Arena Room1', description: 'Menyusun tembok arena', order_index: 2 },
  ];
  const quizzes = [{ id: 'q1', topic_id: 't1', title: 'Kuis Gerak WASD', passing_score: 70, order_index: 1 }];
  const attempts = [
    { id: 'a1', quiz_id: 'q1', score: 60, passed: false, submitted_at: '2026-12-18T08:00:00Z' },
    { id: 'a2', quiz_id: 'q1', score: 85, passed: true, submitted_at: '2026-12-18T08:10:00Z' },
  ];
  const reviewByQuizId = {
    q1: {
      items: [
        {
          question_text: 'Mengapa tombol W mengurangi y?',
          is_correct: true,
          explanation: 'Sumbu Y membesar ke bawah.',
        },
        {
          question_text: 'Apa fungsi instance_place?',
          is_correct: false,
          explanation: 'Mengecek tabrakan objek di posisi tertentu.',
        },
      ],
    },
  };

  const rep = pickRepresentativeAttempt(attempts);
  assert.equal(rep?.id, 'a2');

  const reportId = buildMeetingReportData({
    student,
    course,
    meeting,
    topics,
    quizzes,
    attempts,
    completedTopicIds: new Set(['t1', 't2']),
    reviewByQuizId,
    lang: 'id',
  });

  assert.equal(reportId.progress.percentage, 100);
  assert.equal(reportId.masteryTier, 'proficient');
  assert.equal(reportId.stats.avgBestScore, 85);
  assert.equal(reportId.strengths.length, 1);
  assert.equal(reportId.gentleGrowthAreas.length, 1);

  const htmlId = renderMeetingReportHtml(reportId, { viewerRole: 'student' });
  assert.match(htmlId, /Apa yang Sudah Dikerjakan/);
  assert.match(htmlId, /Gambaran Pemahaman Materi/);
  assert.match(htmlId, /Evaluasi Halus &amp; Saran Belajar/);
  assert.match(htmlId, /Apa fungsi instance_place\?/);

  const plainEn = formatMeetingReportPlainText(
    buildMeetingReportData({
      student,
      course,
      meeting,
      topics,
      quizzes,
      attempts,
      completedTopicIds: new Set(['t1', 't2']),
      reviewByQuizId,
      lang: 'en',
    }),
    { viewerRole: 'teacher' }
  );
  assert.match(plainEn, /Learning Progress Report/);
  assert.match(plainEn, /Andi Pratama/);
  assert.match(plainEn, /Gentle Evaluation/);
});
