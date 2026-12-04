import { closeModal, openModal, renderAlert, showToast } from '../ui.js';
import { parseAndValidateCourseImport, SAMPLE_IMPORT_TEMPLATE } from './import-schema.js';

const GEMINI_PROMPT_TEMPLATE = `Ubah materi PDF ini menjadi JSON terstruktur untuk diimpor ke GameMaker LMS v2.0.
Aturan ketat:
1. Keluarkan HANYA JSON murni (tanpa teks pembuka/penutup atau markdown fence).
2. ABAIKAN bagian "CATATAN UNTUK GURU" / "TEACHER NOTE" agar tidak ikut terbaca oleh siswa.
3. Pecah materi menjadi "meetings" (bisa beri "is_locked": false atau true) dan "topics" berurutan agar nyaman dipelajari bertahap.
4. Pada "contents", gunakan:
   - "type": "text" dengan komponen visual v2:
     * Kartu istilah: :::vocab ... term: ... desc: ... :::
     * Callout: :::mission ... :::, :::tip ... :::, atau :::warning ... :::
     * Tombol keyboard: [[W]], [[Ctrl]] + [[S]], [[F5]]
     * Tabel Markdown: | Kolom 1 | Kolom 2 |
     * Blok kode GML WAJIB memakai format:
       :::gml
       \`\`\`gml
       // kode GML
       \`\`\`
       @explain
       - Penjelasan baris/fungsi kode (WAJIB ADA, tidak boleh kosong)
       :::
   - "type": "image_slot" untuk screenshot/diagram penting dari PDF (isi "title" dan "placeholder_hint" agar guru tinggal upload gambarnya).
   - "type": "image_compare" untuk perbandingan Before vs After (isi "title", "before_label", "after_label", "placeholder_hint").
   - "type": "video" (opsional jika ada link YouTube/Vimeo/Drive).
5. Untuk setiap topic utama, buatkan minimal 1 kuis pilihan ganda (4 opsi: A, B, C, D), "correct" ("A"|"B"|"C"|"D"), "passing_score": 70, dan "explanation" singkat untuk pembahasan siswa.

Format JSON wajib:
${JSON.stringify(SAMPLE_IMPORT_TEMPLATE, null, 2)}`;

export function openCourseImportModal({ supabase, courseId, existingMeetingsCount, onImported }) {
  openModal({
    title: 'Import Materi & Kuis dari JSON (v2)',
    size: 'lg',
    bodyHtml: `
      <div class="form-stack">
        <div id="import-error"></div>

        <div class="alert alert-info">
          <div>
            <strong>Format Import v2 siap pakai:</strong> mendukung <code>is_locked</code> per meeting,
            <code>:::vocab</code>, <code>:::gml</code> + wajib <code>@explain</code>, tabel, <code>[[Shortcut]]</code>,
            <code>:::mission</code>/<code>:::tip</code>, serta slot gambar otomatis (<code>image_slot</code> &amp; <code>image_compare</code>).
          </div>
        </div>

        <details style="background: var(--bg-subtle); border: 1px solid var(--border-subtle); border-radius: var(--radius-md); padding: 0.65rem 0.9rem;">
          <summary style="cursor: pointer; font-weight: 700; font-size: 0.875rem;">Lihat Panduan Singkat Tipe Konten JSON v2</summary>
          <div class="text-xs text-secondary" style="margin-top: 0.55rem; line-height: 1.55;">
            <div>• <code>"type": "text"</code> → isi <code>body</code> (mendukung <code>:::vocab</code>, <code>:::mission</code>, <code>| Tabel |</code>, <code>[[F5]]</code>, dan <code>:::gml</code> yang <strong>wajib</strong> memiliki <code>@explain</code>).</div>
            <div>• <code>"type": "image_slot"</code> → isi <code>title</code> &amp; <code>placeholder_hint</code> (otomatis jadi kartu slot kuning siap upload 1-klik).</div>
            <div>• <code>"type": "image_compare"</code> → isi <code>title</code>, <code>before_label</code>, <code>after_label</code>, &amp; <code>placeholder_hint</code>.</div>
            <div>• <code>"type": "video"</code> → isi <code>title</code> &amp; <code>url</code> (YouTube Unlisted / Vimeo / Drive).</div>
          </div>
        </details>

        <div style="display: flex; gap: 0.5rem; flex-wrap: wrap;">
          <button type="button" class="btn btn-secondary btn-sm" id="copy-gemini-prompt-btn">Salin Prompt Gemini v2</button>
          <button type="button" class="btn btn-secondary btn-sm" id="fill-sample-json-btn">Isi Contoh JSON v2</button>
          <label class="btn btn-secondary btn-sm" style="cursor: pointer;">
            Pilih File .json
            <input type="file" id="import-json-file" accept=".json,application/json" class="sr-only" />
          </label>
        </div>

        <div class="form-group">
          <label class="form-label" for="import-json-text">Tempel JSON di Sini</label>
          <textarea
            class="textarea font-mono"
            id="import-json-text"
            style="min-height: 230px; font-size: 0.8125rem;"
            placeholder='{ "meetings": [ ... ] }'
          ></textarea>
        </div>

        <div id="import-progress-text" class="text-sm text-secondary hidden"></div>

        <div class="modal-footer" style="padding: 0; border: 0; margin-top: 0.25rem;">
          <button type="button" class="btn btn-secondary" id="import-cancel-btn">Batal</button>
          <button type="button" class="btn btn-primary" id="import-submit-btn">Validasi &amp; Import</button>
        </div>
      </div>
    `,
  });

  const textarea = document.getElementById('import-json-text');
  const errBox = document.getElementById('import-error');
  const progressEl = document.getElementById('import-progress-text');
  const submitBtn = document.getElementById('import-submit-btn');

  document.getElementById('import-cancel-btn')?.addEventListener('click', closeModal);

  document.getElementById('copy-gemini-prompt-btn')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(GEMINI_PROMPT_TEMPLATE);
      showToast('Prompt Gemini v2 berhasil disalin ke clipboard.', 'success');
    } catch {
      textarea.value = GEMINI_PROMPT_TEMPLATE;
      showToast('Clipboard diblokir browser; prompt ditampilkan di kotak teks.', 'default');
    }
  });

  document.getElementById('fill-sample-json-btn')?.addEventListener('click', () => {
    textarea.value = JSON.stringify(SAMPLE_IMPORT_TEMPLATE, null, 2);
  });

  document.getElementById('import-json-file')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    textarea.value = await file.text();
  });

  submitBtn?.addEventListener('click', async () => {
    errBox.innerHTML = '';
    const raw = textarea.value.trim();
    if (!raw) {
      errBox.innerHTML = renderAlert('Tempel JSON atau pilih file .json terlebih dahulu.', 'error');
      return;
    }

    let parsed;
    try {
      parsed = parseAndValidateCourseImport(raw);
    } catch (err) {
      errBox.innerHTML = renderAlert(err.message, 'error');
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = 'Mengimpor...';
    progressEl.classList.remove('hidden');

    try {
      const summary = {
        meetings: 0,
        topics: 0,
        contents: 0,
        imageSlots: 0,
        quizzes: 0,
        questions: 0,
      };

      for (let mIdx = 0; mIdx < parsed.meetings.length; mIdx += 1) {
        const m = parsed.meetings[mIdx];
        progressEl.textContent = `Mengimpor meeting ${mIdx + 1}/${parsed.meetings.length}: ${m.title}...`;

        const { data: insertedMeeting, error: mErr } = await supabase
          .from('meetings')
          .insert({
            course_id: courseId,
            title: m.title,
            description: m.description,
            is_locked: m.is_locked,
            order_index: existingMeetingsCount + mIdx + 1,
          })
          .select('id')
          .single();
        if (mErr) throw mErr;
        summary.meetings += 1;

        for (const t of m.topics) {
          const { data: insertedTopic, error: tErr } = await supabase
            .from('topics')
            .insert({
              meeting_id: insertedMeeting.id,
              title: t.title,
              description: t.description,
              order_index: t.order_index,
            })
            .select('id')
            .single();
          if (tErr) throw tErr;
          summary.topics += 1;

          if (t.contents.length > 0) {
            const { error: cErr } = await supabase.from('content_blocks').insert(
              t.contents.map((c) => ({
                topic_id: insertedTopic.id,
                block_type: c.block_type,
                title: c.title,
                text_content: c.text_content,
                storage_path: c.storage_path,
                secondary_storage_path: c.secondary_storage_path,
                external_url: c.external_url,
                meta: c.meta,
                order_index: c.order_index,
              }))
            );
            if (cErr) throw cErr;
            summary.contents += t.contents.length;
            summary.imageSlots += t.contents.filter(
              (c) => c.block_type === 'image' || c.block_type === 'image_compare'
            ).length;
          }

          for (const qz of t.quizzes) {
            const { data: insertedQuiz, error: qzErr } = await supabase
              .from('quizzes')
              .insert({
                topic_id: insertedTopic.id,
                title: qz.title,
                description: qz.description,
                passing_score: qz.passing_score,
                is_published: qz.is_published,
                order_index: qz.order_index,
              })
              .select('id')
              .single();
            if (qzErr) throw qzErr;
            summary.quizzes += 1;

            for (const q of qz.questions) {
              const { data: insertedQ, error: qErr } = await supabase
                .from('quiz_questions')
                .insert({
                  quiz_id: insertedQuiz.id,
                  question_text: q.question_text,
                  order_index: q.order_index,
                })
                .select('id')
                .single();
              if (qErr) throw qErr;

              const { data: insertedOpts, error: optErr } = await supabase
                .from('quiz_options')
                .insert(
                  q.options.map((opt) => ({
                    question_id: insertedQ.id,
                    option_label: opt.option_label,
                    option_text: opt.option_text,
                    order_index: opt.order_index,
                  }))
                )
                .select('id, option_label');
              if (optErr) throw optErr;

              const correctOpt = insertedOpts.find((o) => o.option_label === q.correct_label);
              if (correctOpt) {
                const { error: keyErr } = await supabase.from('quiz_answer_keys').insert({
                  question_id: insertedQ.id,
                  correct_option_id: correctOpt.id,
                  explanation: q.explanation,
                });
                if (keyErr) throw keyErr;
              }
              summary.questions += 1;
            }
          }
        }
      }

      closeModal();
      const slotNote =
        summary.imageSlots > 0 ? `, ${summary.imageSlots} slot gambar siap upload` : '';
      showToast(
        `Berhasil impor ${summary.meetings} meeting, ${summary.topics} topic, ${summary.quizzes} kuis (${summary.questions} soal)${slotNote}.`,
        'success'
      );
      await onImported?.();
    } catch (err) {
      errBox.innerHTML = renderAlert(err?.message || 'Gagal mengimpor JSON.', 'error');
      submitBtn.disabled = false;
      submitBtn.textContent = 'Validasi & Import';
      progressEl.classList.add('hidden');
    }
  });
}

export function getGeminiPromptText() {
  return GEMINI_PROMPT_TEMPLATE;
}
