# Product Requirement Document (PRD) — GameMaker LMS v2.0

**Nama Proyek:** GameMaker LMS (Learning Experience Upgrade v2.0)  
**Strategi Pengembangan:** Upgrade *In-Place* di repositori `Lms-pribadi` (mempertahankan arsitektur HTML/CSS/Vanilla JS + Supabase PostgreSQL, RLS, Edge Functions, dan Private Storage Bucket yang sudah berjalan).  
**Referensi Desain:** Terinspirasi dari struktur navigasi & komponen mikro-pembelajaran *Timedoor Academy*, dengan identitas visual *soft green* dan maskot `gamemaker-bot.svg` milik GameMaker LMS.

---

## 1. Tujuan & Ruang Lingkup Produk

| Kategori | Fitur | Status di v2.0 |
| :--- | :--- | :--- |
| **Navigasi Siswa (Model A)** | Alur 2 tingkat: Daftar Course → Halaman Daftar Meeting → Halaman Baca Fokus 1 Meeting (sidebar *Topic Content* ringkas bergaya *vertical stepper*) | **In-Scope** |
| **Kontrol & Progres** | Toggle **Lock / Unlock Meeting** oleh Teacher + tombol **"Tandai Selesai Dibaca"** pada topic siswa (progres gabungan bacaan & kuis) | **In-Scope** |
| **Komponen Materi Visual** | Kartu **Vocabulary** (maskot `gamemaker-bot.svg`), **Tabel Komparasi**, Visual **Tuts Shortcut Keyboard**, **Blok Kode GML Anti-Copy + Penjelasan Wajib**, **Lightbox Zoom** gambar, dan layout **Before vs After** | **In-Scope** |
| **Workflow Guru** | **JSON Importer v2** (mendukung seluruh sintaks komponen visual + *slot gambar otomatis*), **Live Preview** persis tampilan siswa, dan upload 1-klik di setiap slot gambar | **In-Scope** |
| **Pengembangan Lanjutan** | Halaman **Report** (rapor orang tua/cetak PDF) dan **Project Submission** (upload file `.zip` proyek GameMaker) | **Future Features (v3.0)** |

---

## 2. Spesifikasi Komponen Visual & Sintaks Markdown (`assets/js/content-renderer.js`)

Modul **`content-renderer.js`** bersifat *pure*, aman dari XSS (tanpa raw HTML), ringan di Vanilla JS, dan dipakai bersama oleh halaman **Siswa** serta **Live Preview Guru**.

### 2.1. Kartu Vocabulary (dengan Maskot `gamemaker-bot.svg`)
* **Sintaks Markdown:**
  ```markdown
  :::vocab
  term: POINT_DIRECTION
  desc: Menghitung sudut arah (0°–359°) dari titik asal ke titik tujuan agar meriam atau peluru menghadap target.
  :::
  ```
* **Tampilan:** Kotak berbingkai kuning hangat (`#fffdf2`), ikon maskot `assets/images/gamemaker-bot.svg`, badge label `Vocabulary`, judul istilah huruf kapital tebal, dan definisi singkat 1–2 kalimat.

### 2.2. Tabel Komparasi (Markdown Table)
* **Sintaks Markdown:**
  ```markdown
  | Tombol | Aksi | Rumus Koordinat |
  | --- | --- | --- |
  | [[W]] | Naik ke atas | `y += -4` |
  | [[S]] | Turun ke bawah | `y += 4` |
  ```
* **Tampilan:** Tabel responsif (*horizontal scroll* di tablet), header hijau lembut/netral, *zebra striping* tipis, dan padding sel yang nyaman dibaca.

### 2.3. Visual Tuts Shortcut Keyboard
* **Sintaks Inline:** Kurung siku ganda `[[...]]`, contoh: `[[Ctrl]] + [[S]]`, `[[F5]]`, atau `[[W]] [[A]] [[S]] [[D]]`.
* **Tampilan:** Elemen `<kbd class="keycap">` menyerupai tuts fisik keyboard dengan border bawah sedikit lebih tebal dan font monospace.

### 2.4. Blok Kode GML — Syntax Highlighting + Anti-Copy + Penjelasan Wajib
* **Sintaks Markdown:**
  ````markdown
  :::gml
  ```gml
  if (!instance_place(x, y - 4, obj_wall)) {
      y += -4;
  }
  ```
  @explain
  - `instance_place(...)`: Mengintip apakah ada `obj_wall` 4 piksel di atas tank.
  - `!`: Operator TIDAK — tank hanya boleh bergerak jika tidak ada tembok.
  - `y += -4`: Menggeser posisi tank 4 piksel ke atas.
  :::
  ````
* **Aturan Fungsional & Pedagogi (Wajib):**
  1. **Syntax Highlighting GML Ringan (Vanilla JS):** Membedakan warna *keywords* (`if`, `else`, `for`, `var`, `exit`, `return`, `with`, `true`, `false`, `noone`), fungsi bawaan GML (`point_direction`, `collision_line`, `instance_create_layer`, `clamp`, `draw_self`, `mp_potential_step_object`, dll.), variabel bawaan (`x`, `y`, `speed`, `direction`, `image_angle`, `image_alpha`, `score`, `alarm`), string, angka, dan komentar `//`.
  2. **Anti-Copy Ketat di Halaman Siswa (`allowCopy: false`):**
     * CSS: `user-select: none; -webkit-user-select: none; -moz-user-select: none;` pada area kode.
     * JS: Blokir event `copy`, `cut`, `contextmenu`, dan `dragstart` pada elemen blok kode.
     * **Dilarang** menampilkan tombol *Copy Code*; ganti dengan badge ramah: **"Ketik sendiri di GameMaker"**.
  3. **Penjelasan Fungsi Kode Wajib:** Setiap blok `:::gml` wajib memiliki bagian `@explain` yang dirender menjadi panel **"Penjelasan Fungsi Kode"** tepat di bawah blok kode. Validator di `import-schema.js` dan `course-editor.js` wajib menolak atau memberi peringatan jika `@explain` kosong.

### 2.5. Lightbox Zoom Gambar & Layout *Before vs After*
* **Lightbox Zoom (`assets/js/lightbox.js`):** Semua gambar materi di halaman siswa memiliki kursor `zoom-in`; saat diklik akan terbuka *fullscreen overlay* dengan caption dan dapat ditutup dengan `Esc`, tombol `×`, atau klik luar.
* **Layout *Before vs After* (`block_type: 'image_compare'`):** Menampilkan 2 gambar berdampingan dengan panah `→` di tengah serta label `before_label` dan `after_label` di bawah masing-masing gambar. Kedua gambar tetap mendukung Lightbox Zoom.

### 2.6. Kotak Callout Edukatif (Pelengkap)
Mendukung `:::mission`, `:::tip`, dan `:::warning` untuk membungkus *Today's Mission*, *Tip*, dan *Quick Fix*.

---

## 3. Alur Navigasi Siswa (Model A — Fokus per Meeting)

1. **`pages/student/dashboard.html` (Course Saya):** Daftar kartu Course yang di-enroll siswa beserta progress bar keseluruhan.
2. **`pages/student/course.html?courseId=...` (Halaman Daftar Meeting):**
   * Header info Course + progress bar total (gabungan kuis lulus + topic selesai dibaca).
   * Daftar kartu **Meeting 1, Meeting 2, dst.** berurutan (`order_index`).
   * **Jika terbuka (`is_locked = false`):** Menampilkan tombol **"Mulai Belajar"** / **"Lanjutkan"** → membuka `meeting.html?courseId=...&meetingId=...`.
   * **Jika terkunci (`is_locked = true`):** Kartu redup dengan ikon gembok, label *"Akan dibuka oleh guru saat sesi dimulai"*, dan tombol dinonaktifkan.
3. **`pages/student/meeting.html?courseId=...&meetingId=...` (Halaman Baca Fokus 1 Meeting):**
   * **Breadcrumb:** `Course Saya » Nama Course » Meeting X`.
   * **Sidebar Kiri (*Topic Content*):** Kartu info Meeting aktif + progress bar Meeting, diikuti daftar Topic & Kuis milik Meeting ini dalam tampilan *vertical stepper* dengan ikon centang hijau otomatis.
   * **Panel Kanan (*Reader*):** Header hijau judul Topic, konten dirender via `content-renderer.js` (`allowCopy: false`) + `lightbox.js`, tombol **"Tandai Selesai Dibaca"** (menyimpan ke `topic_completions`), banner Kuis, serta navigasi bawah **`← Sebelumnya`** dan **`Selanjutnya →`**.

---

## 4. Rancangan Migrasi Database Non-Destruktif (`006_v2_learning_experience.sql`)

Semua tabel pada `001_schema.sql` dan kebijakan RLS pada `002_rls_and_functions.sql` tetap dipertahankan. Migrasi baru (`006_v2_learning_experience.sql`) bersifat *idempotent*:

1. **Tabel `public.meetings`:**
   * Tambah kolom `is_locked boolean not null default false`.
   * Perbarui RLS `topics_student_select`, `content_blocks_student_select`, dan `quizzes_student_select` agar menolak akses jika `meetings.is_locked = true`.
   * Pertahankan `meetings_student_select` agar siswa tetap dapat melihat daftar judul Meeting yang terkunci di halaman daftar Meeting.
2. **Tabel baru `public.topic_completions`:**
   * Kolom: `id uuid primary key default gen_random_uuid()`, `student_id uuid references public.profiles(id) on delete cascade`, `topic_id uuid references public.topics(id) on delete cascade`, `completed_at timestamptz default now()`, `unique (student_id, topic_id)`.
   * RLS: Student hanya dapat `SELECT` / `INSERT` / `DELETE` miliknya sendiri (pada course yang di-enroll & meeting tidak terkunci); Teacher dapat `SELECT` semua.
3. **Tabel `public.content_blocks`:**
   * Perbarui check constraint `block_type` menjadi `('text', 'image', 'image_compare', 'pdf', 'video')`.
   * Tambah kolom `secondary_storage_path text` (untuk gambar *After* pada `image_compare`).
   * Tambah kolom `meta jsonb not null default '{}'::jsonb` (menyimpan `before_label`, `after_label`, `caption`, dan `placeholder_hint`).

---

## 5. Kontrak Format JSON Import v2

```json
{
  "meetings": [
    {
      "title": "Meeting 1: Setup Proyek, Kontrol Tank 2 Objek & Arena Room1",
      "description": "Membangun fondasi game Top-Down Tank Shooter dari nol.",
      "is_locked": false,
      "topics": [
        {
          "title": "Kontrol Gerak 4 Arah (WASD)",
          "description": "Memahami koordinat layar dan gerak anti-tembus tembok.",
          "contents": [
            {
              "type": "text",
              "title": "Koordinat & Logika WASD",
              "body": ":::vocab\nterm: RELATIVE\ndesc: Menambah atau mengurangi nilai dari posisi koordinat saat ini, bukan mengganti angka secara langsung.\n:::\n\nTekan [[W]] [[A]] [[S]] [[D]] untuk menggerakkan tank dan [[F5]] untuk tes game.\n\n| Tombol | Arah | Perubahan |\n| --- | --- | --- |\n| [[W]] | Atas | `y += -4` |\n| [[S]] | Bawah | `y += 4` |\n\n:::gml\n```gml\nif (!instance_place(x, y - 4, obj_wall)) {\n    y += -4;\n}\n```\n@explain\n- `instance_place(...)`: Mengecek apakah ada `obj_wall` 4 piksel di atas tank.\n- `!`: Operator TIDAK — gerak hanya berjalan jika jalur kosong.\n- `y += -4`: Menggeser tank 4 piksel ke atas.\n:::"
            },
            {
              "type": "image_slot",
              "title": "Screenshot 1: Event Key Down - W",
              "placeholder_hint": "Upload file Meeting1/05_screenshot1_player_wasd.png"
            },
            {
              "type": "image_compare",
              "title": "Perbandingan Origin Sprite",
              "before_label": "Salah (Top Left)",
              "after_label": "Benar (Middle Left)",
              "placeholder_hint": "Upload gambar perbandingan origin meriam"
            }
          ],
          "quizzes": [
            {
              "title": "Kuis Gerak WASD",
              "description": "Kerjakan sebelum lanjut ke topic berikutnya.",
              "passing_score": 70,
              "questions": [
                {
                  "question": "Mengapa tombol W mengurangi nilai y (-4)?",
                  "options": {
                    "A": "Karena titik (0,0) ada di pojok kiri atas sehingga sumbu Y membesar ke bawah",
                    "B": "Karena tombol W selalu bernilai negatif",
                    "C": "Karena sumbu Y mengarah ke kiri",
                    "D": "Karena ukuran tank adalah 4 piksel"
                  },
                  "correct": "A",
                  "explanation": "Pada layar GameMaker, (0,0) berada di pojok kiri atas sehingga naik ke atas berarti mengurangi Y."
                }
              ]
            }
          ]
        }
      ]
    }
  ]
}
```

---

