# GameMaker LMS

Learning Management System (LMS) ringan untuk pembelajaran GameMaker menggunakan **HTML**, **CSS**, **Vanilla JavaScript (ES Modules)**, **Supabase** (PostgreSQL + Auth + RLS + Storage + Edge Functions), dan **GitHub Pages**.

## Struktur Project

```text
gamemaker-lms/
├── index.html                      # Halaman login (username + password)
├── pages/
│   ├── teacher/
│   │   ├── dashboard.html          # Ringkasan pengajar
│   │   ├── students.html           # Manajemen siswa & enrollment course
│   │   ├── courses.html            # Daftar & pembuatan course
│   │   ├── course-editor.html      # Editor Meeting → Topic → Content / Quiz
│   │   └── progress.html           # Monitoring progres & nilai kuis siswa
│   └── student/
│       ├── dashboard.html          # Daftar course siswa & progres kelulusan
│       ├── course.html             # Viewer materi & pengerjaan kuis
│       └── account.html            # Ganti password siswa
├── assets/
│   ├── css/                        # tokens.css, base.css, layout.css, components.css
│   ├── js/                         # config.js, supabase-client.js, auth.js, utils.js, ui.js, teacher/, student/
│   └── images/                     # logo.svg
├── supabase/
│   ├── migrations/                 # 001_schema.sql, 002_rls_and_functions.sql, 003_storage.sql, 004_bootstrap_teacher_example.sql
│   └── functions/                  # Edge Functions: admin-users & submit-quiz
├── tests/                          # Unit test logika inti (Node built-in test runner)
└── README.md
```

## Konfigurasi Supabase

1. **Jalankan SQL Migration secara berurutan** di Supabase Dashboard → SQL Editor:
   - `supabase/migrations/001_schema.sql`
   - `supabase/migrations/002_rls_and_functions.sql`
   - `supabase/migrations/003_storage.sql`
2. **Buat akun Teacher pertama (`TCH0001`)**:
   - Buka **Authentication → Users → Add user** di Supabase Dashboard.
   - Isi email: `tch0001@lms.internal` dan password pilihan Anda, lalu aktifkan **Auto Confirm User**.
   - Jalankan `supabase/migrations/004_bootstrap_teacher_example.sql` di SQL Editor.
3. **Deploy Edge Functions** menggunakan Supabase CLI:
   ```bash
   npx supabase login
   npx supabase link --project-ref <PROJECT_REF>
   npx supabase functions deploy admin-users
   npx supabase functions deploy submit-quiz
   ```
4. **Isi konfigurasi frontend** pada `assets/js/config.js`:
   - Masukkan `SUPABASE_URL` dan `SUPABASE_ANON_KEY` (dari Project Settings → API).
   - Jangan pernah menaruh `service_role` key di frontend.

## Menjalankan Secara Lokal

1. Buka folder project di VS Code.
2. Klik kanan `index.html` → **Open with Live Server** (atau jalankan server statis lokal seperti `npx serve .`).
3. Login dengan username `TCH0001` dan password yang sudah dibuat.

## Pengujian Unit Lokal

Jalankan test bawaan Node.js:

```bash
node --test tests/utils.test.mjs
```

## Deployment ke GitHub Pages

1. Push repository ke GitHub.
2. Buka **Settings → Pages** pada repository GitHub.
3. Pilih **Deploy from a branch** → branch `main` → folder `/ (root)`.
4. Aplikasi siap diakses melalui URL GitHub Pages Anda.
