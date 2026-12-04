// Pure JSON validation & normalization for bulk course import v2 (Node-testable)
import { findEmptyGmlExplanations } from '../content-renderer.js';

const VALID_OPTIONS = ['A', 'B', 'C', 'D'];

export const SAMPLE_IMPORT_TEMPLATE = {
  meetings: [
    {
      title: 'Meeting 1: Setup Proyek, Kontrol Tank & Arena Room1',
      description: 'Membangun fondasi game Top-Down Tank Shooter dari nol.',
      is_locked: false,
      topics: [
        {
          title: 'Kontrol Gerak 4 Arah (WASD)',
          description: 'Memahami koordinat layar dan gerak anti-tembus tembok.',
          contents: [
            {
              type: 'text',
              title: 'Koordinat & Logika WASD',
              body: [
                ':::mission',
                'Buat tank bisa bergerak ke 4 arah tanpa menembus tembok.',
                ':::',
                '',
                ':::vocab',
                'term: RELATIVE',
                'desc: Menambah atau mengurangi nilai posisi saat ini, bukan mengganti koordinat secara langsung.',
                ':::',
                '',
                'Tekan [[W]] [[A]] [[S]] [[D]] untuk menggerakkan tank dan [[F5]] untuk tes game.',
                '',
                '| Tombol | Aksi | Rumus Koordinat |',
                '| --- | --- | --- |',
                '| [[W]] | Naik ke atas | `y += -4` |',
                '| [[S]] | Turun ke bawah | `y += 4` |',
                '',
                ':::gml',
                '```gml',
                'if (!instance_place(x, y - 4, obj_wall)) {',
                '    y += -4;',
                '}',
                '```',
                '@explain',
                '- `instance_place(...)`: Mengecek apakah ada `obj_wall` 4 piksel di atas tank.',
                '- `!`: Operator TIDAK — gerak hanya berjalan jika jalur kosong.',
                '- `y += -4`: Menggeser tank 4 piksel ke atas.',
                ':::',
              ].join('\n'),
            },
            {
              type: 'image_slot',
              title: 'Screenshot 1: Event Key Down - W',
              placeholder_hint: 'Upload file Screenshot Event Key Down W dari GameMaker',
            },
            {
              type: 'image_compare',
              title: 'Perbandingan Origin Sprite Meriam',
              before_label: 'Salah (Top Left)',
              after_label: 'Benar (Middle Left)',
              placeholder_hint: 'Upload gambar perbandingan origin sprite meriam',
            },
          ],
          quizzes: [
            {
              title: 'Kuis Gerak WASD',
              description: 'Kerjakan soal berikut sebelum lanjut ke materi berikutnya.',
              passing_score: 70,
              questions: [
                {
                  question: 'Mengapa tombol W mengurangi nilai y (-4)?',
                  options: {
                    A: 'Karena titik (0,0) ada di pojok kiri atas sehingga sumbu Y membesar ke bawah',
                    B: 'Karena tombol W selalu bernilai negatif',
                    C: 'Karena sumbu Y mengarah ke kiri',
                    D: 'Karena ukuran tank adalah 4 piksel',
                  },
                  correct: 'A',
                  explanation:
                    'Pada layar GameMaker, (0,0) berada di pojok kiri atas sehingga naik ke atas berarti mengurangi nilai Y.',
                },
              ],
            },
          ],
        },
      ],
    },
  ],
};

/**
 * Validate and normalize imported v2 JSON payload into strict DB-ready structure.
 * Throws descriptive Error if structure is invalid.
 */
export function parseAndValidateCourseImport(rawInput) {
  let data;
  if (typeof rawInput === 'string') {
    try {
      data = JSON.parse(rawInput);
    } catch (err) {
      throw new Error(`Format JSON tidak valid: ${err.message}`);
    }
  } else {
    data = rawInput;
  }

  if (!data || typeof data !== 'object' || !Array.isArray(data.meetings) || data.meetings.length === 0) {
    throw new Error('JSON harus memiliki array "meetings" dengan minimal 1 meeting.');
  }

  const normalizedMeetings = data.meetings.map((m, mIdx) => {
    const mTitle = String(m?.title ?? '').trim();
    if (!mTitle) {
      throw new Error(`Meeting ke-${mIdx + 1} wajib memiliki "title".`);
    }

    const isLocked = Boolean(m?.is_locked);
    const rawTopics = Array.isArray(m.topics) ? m.topics : [];
    const topics = rawTopics.map((t, tIdx) => {
      const tTitle = String(t?.title ?? '').trim();
      if (!tTitle) {
        throw new Error(`Topic ke-${tIdx + 1} pada "${mTitle}" wajib memiliki "title".`);
      }

      const rawContents = Array.isArray(t.contents) ? t.contents : [];
      const contents = rawContents.map((c, cIdx) => {
        const type = String(c?.type ?? 'text').trim().toLowerCase();
        const cTitle = String(c?.title ?? '').trim();

        if (type === 'text') {
          const body = String(c?.body ?? '').trim();
          if (!body) {
            throw new Error(`Konten teks ke-${cIdx + 1} pada topic "${tTitle}" wajib memiliki "body".`);
          }
          const missingExplain = findEmptyGmlExplanations(body);
          if (missingExplain.length > 0) {
            throw new Error(
              `Konten ke-${cIdx + 1} pada topic "${tTitle}" memiliki blok :::gml ke-${missingExplain.join(', ')} tanpa bagian @explain. Setiap blok :::gml wajib menyertakan penjelasan fungsi kode.`
            );
          }
          return {
            block_type: 'text',
            title: cTitle,
            text_content: body,
            storage_path: null,
            secondary_storage_path: null,
            external_url: null,
            meta: {},
            order_index: cIdx + 1,
          };
        }

        if (type === 'image_slot') {
          const placeholderHint = String(c?.placeholder_hint ?? '').trim();
          return {
            block_type: 'image',
            title: cTitle,
            text_content: '',
            storage_path: null,
            secondary_storage_path: null,
            external_url: null,
            meta: {
              placeholder_hint: placeholderHint || 'Upload gambar untuk slot materi ini.',
            },
            order_index: cIdx + 1,
          };
        }

        if (type === 'image_compare') {
          const beforeLabel = String(c?.before_label ?? 'Sebelum').trim() || 'Sebelum';
          const afterLabel = String(c?.after_label ?? 'Sesudah').trim() || 'Sesudah';
          const placeholderHint = String(c?.placeholder_hint ?? '').trim();
          return {
            block_type: 'image_compare',
            title: cTitle,
            text_content: '',
            storage_path: null,
            secondary_storage_path: null,
            external_url: null,
            meta: {
              before_label: beforeLabel,
              after_label: afterLabel,
              placeholder_hint:
                placeholderHint || `Upload gambar Before (${beforeLabel}) dan After (${afterLabel}).`,
            },
            order_index: cIdx + 1,
          };
        }

        if (type === 'video') {
          const url = String(c?.url ?? '').trim();
          if (!url) {
            throw new Error(`Konten video ke-${cIdx + 1} pada topic "${tTitle}" wajib memiliki "url".`);
          }
          return {
            block_type: 'video',
            title: cTitle,
            text_content: '',
            storage_path: null,
            secondary_storage_path: null,
            external_url: url,
            meta: {},
            order_index: cIdx + 1,
          };
        }

        throw new Error(
          `Konten ke-${cIdx + 1} pada topic "${tTitle}" memakai type "${type}" yang tidak didukung. Gunakan "text", "image_slot", "image_compare", atau "video".`
        );
      });

      const rawQuizzes = Array.isArray(t.quizzes) ? t.quizzes : [];
      const quizzes = rawQuizzes.map((qz, qzIdx) => {
        const qzTitle = String(qz?.title ?? '').trim();
        if (!qzTitle) {
          throw new Error(`Kuis ke-${qzIdx + 1} pada topic "${tTitle}" wajib memiliki "title".`);
        }

        const passingScoreRaw = qz?.passing_score ?? 70;
        const passingScore = Number(passingScoreRaw);
        if (!Number.isFinite(passingScore) || passingScore < 0 || passingScore > 100) {
          throw new Error(`"passing_score" pada kuis "${qzTitle}" harus antara 0 sampai 100.`);
        }

        const rawQuestions = Array.isArray(qz.questions) ? qz.questions : [];
        const questions = rawQuestions.map((q, qIdx) => {
          const qText = String(q?.question ?? '').trim();
          if (!qText) {
            throw new Error(`Soal ke-${qIdx + 1} pada kuis "${qzTitle}" wajib memiliki "question".`);
          }

          if (!q?.options || typeof q.options !== 'object') {
            throw new Error(`Soal ke-${qIdx + 1} pada kuis "${qzTitle}" wajib memiliki objek "options" (A, B, C, D).`);
          }

          const options = VALID_OPTIONS.map((label, optIdx) => {
            const optText = String(q.options[label] ?? '').trim();
            if (!optText) {
              throw new Error(
                `Pilihan "${label}" pada soal ke-${qIdx + 1} kuis "${qzTitle}" tidak boleh kosong.`
              );
            }
            return {
              option_label: label,
              option_text: optText,
              order_index: optIdx + 1,
            };
          });

          const correct = String(q?.correct ?? '').trim().toUpperCase();
          if (!VALID_OPTIONS.includes(correct)) {
            throw new Error(
              `Kunci "correct" pada soal ke-${qIdx + 1} kuis "${qzTitle}" harus salah satu dari A, B, C, atau D.`
            );
          }

          return {
            question_text: qText,
            options,
            correct_label: correct,
            explanation: String(q?.explanation ?? '').trim(),
            order_index: qIdx + 1,
          };
        });

        return {
          title: qzTitle,
          description: String(qz?.description ?? '').trim(),
          passing_score: Math.round(passingScore),
          is_published: qz?.is_published !== false,
          order_index: qzIdx + 1,
          questions,
        };
      });

      return {
        title: tTitle,
        description: String(t?.description ?? '').trim(),
        order_index: tIdx + 1,
        contents,
        quizzes,
      };
    });

    return {
      title: mTitle,
      description: String(m?.description ?? '').trim(),
      is_locked: isLocked,
      topics,
    };
  });

  return { meetings: normalizedMeetings };
}
