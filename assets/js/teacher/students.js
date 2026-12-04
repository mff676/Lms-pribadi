import { requireAuth } from '../auth.js';
import { callEdgeFunction } from '../supabase-client.js';
import {
  closeModal,
  openModal,
  renderAlert,
  renderConfigWarningBanner,
  renderEmptyState,
  renderLoadingState,
  renderShell,
  showToast,
} from '../ui.js';
import { escapeHtml } from '../utils.js';

const BASE_PATH = '../..';

let ctx = null;
let state = {
  students: [],
  courses: [],
  enrollments: [],
  search: '',
  statusFilter: 'all',
};

async function loadData() {
  const container = document.getElementById('students-container');
  const alertEl = document.getElementById('page-alert');
  alertEl.innerHTML = '';
  container.innerHTML = renderLoadingState('Memuat daftar siswa...');

  try {
    const { supabase } = ctx;
    const [studentsRes, coursesRes, enrollRes] = await Promise.all([
      supabase
        .from('profiles')
        .select('id, username, full_name, is_active, created_at')
        .eq('role', 'student')
        .order('username', { ascending: true }),
      supabase
        .from('courses')
        .select('id, title, is_published')
        .order('created_at', { ascending: false }),
      supabase
        .from('enrollments')
        .select('id, course_id, student_id'),
    ]);

    if (studentsRes.error) throw studentsRes.error;
    if (coursesRes.error) throw coursesRes.error;
    if (enrollRes.error) throw enrollRes.error;

    state.students = studentsRes.data ?? [];
    state.courses = coursesRes.data ?? [];
    state.enrollments = enrollRes.data ?? [];
    renderStudentsTable();
  } catch (err) {
    alertEl.innerHTML = renderAlert(err?.message || 'Gagal memuat daftar siswa.', 'error');
    container.innerHTML = '';
  }
}

function getStudentCourses(studentId) {
  const courseIds = new Set(
    state.enrollments.filter((e) => e.student_id === studentId).map((e) => e.course_id)
  );
  return state.courses.filter((c) => courseIds.has(c.id));
}

function renderStudentsTable() {
  const container = document.getElementById('students-container');
  const query = state.search.toLowerCase();

  const filtered = state.students.filter((s) => {
    const matchText =
      !query ||
      s.username.toLowerCase().includes(query) ||
      s.full_name.toLowerCase().includes(query);
    const matchStatus =
      state.statusFilter === 'all' ||
      (state.statusFilter === 'active' && s.is_active) ||
      (state.statusFilter === 'inactive' && !s.is_active);
    return matchText && matchStatus;
  });

  if (filtered.length === 0) {
    container.innerHTML = renderEmptyState(
      'Belum ada siswa yang sesuai',
      state.students.length === 0
        ? 'Klik tombol "+ Tambah Siswa" untuk membuat akun siswa pertama.'
        : 'Coba ubah kata kunci pencarian atau filter status.'
    );
    return;
  }

  container.innerHTML = `
    <div class="table-wrap">
      <table class="table">
        <thead>
          <tr>
            <th>Username</th>
            <th>Nama Lengkap</th>
            <th>Status</th>
            <th>Course Diikuti</th>
            <th>Aksi</th>
          </tr>
        </thead>
        <tbody>
          ${filtered
            .map((student) => {
              const enrolledCourses = getStudentCourses(student.id);
              return `
                <tr>
                  <td class="font-mono"><strong>${escapeHtml(student.username)}</strong></td>
                  <td>${escapeHtml(student.full_name)}</td>
                  <td>
                    ${
                      student.is_active
                        ? '<span class="badge badge-success">Aktif</span>'
                        : '<span class="badge badge-danger">Nonaktif</span>'
                    }
                  </td>
                  <td>
                    ${
                      enrolledCourses.length === 0
                        ? '<span class="text-muted text-sm">Belum ada course</span>'
                        : `<span class="text-sm">${enrolledCourses.map((c) => escapeHtml(c.title)).join(', ')}</span>`
                    }
                  </td>
                  <td>
                    <div class="table-actions">
                      <button type="button" class="btn btn-secondary btn-sm" data-action="enroll" data-id="${student.id}">Atur Course</button>
                      <button type="button" class="btn btn-secondary btn-sm" data-action="edit" data-id="${student.id}">Edit</button>
                      <button type="button" class="btn btn-secondary btn-sm" data-action="reset-pw" data-id="${student.id}">Reset Password</button>
                      <button
                        type="button"
                        class="btn ${student.is_active ? 'btn-danger' : 'btn-secondary'} btn-sm"
                        data-action="toggle-active"
                        data-id="${student.id}"
                      >
                        ${student.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                      </button>
                    </div>
                  </td>
                </tr>
              `;
            })
            .join('')}
        </tbody>
      </table>
    </div>
  `;

  container.querySelectorAll('[data-action]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const action = btn.dataset.action;
      const student = state.students.find((s) => s.id === btn.dataset.id);
      if (!student) return;

      if (action === 'edit') openEditStudentModal(student);
      if (action === 'reset-pw') openResetPasswordModal(student);
      if (action === 'toggle-active') openToggleActiveModal(student);
      if (action === 'enroll') openEnrollmentModal(student);
    });
  });
}

function openCreateStudentModal() {
  openModal({
    title: 'Tambah Akun Siswa Baru',
    bodyHtml: `
      <form id="create-student-form" class="form-stack">
        <div id="modal-error"></div>
        <div class="form-group">
          <label class="form-label" for="new-student-name">Nama Lengkap Siswa</label>
          <input class="input" type="text" id="new-student-name" placeholder="Contoh: Andi Pratama" required />
          <span class="form-hint">Username (seperti STD20260001) dibuat otomatis oleh sistem.</span>
        </div>
        <div class="form-group">
          <label class="form-label" for="new-student-password">Password Awal</label>
          <div class="password-field">
            <input class="input" type="password" id="new-student-password" placeholder="Minimal 6 karakter" required />
            <button type="button" class="password-toggle-btn" data-toggle-password="new-student-password" aria-label="Tampilkan password"></button>
          </div>
        </div>
        <div class="modal-footer" style="padding: 0; border: 0; margin-top: 0.5rem;">
          <button type="button" class="btn btn-secondary" id="cancel-modal-btn">Batal</button>
          <button type="submit" class="btn btn-primary" id="save-student-btn">Buat Akun</button>
        </div>
      </form>
    `,
  });

  document.getElementById('cancel-modal-btn')?.addEventListener('click', closeModal);
  const form = document.getElementById('create-student-form');

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = document.getElementById('modal-error');
    const saveBtn = document.getElementById('save-student-btn');
    const fullName = document.getElementById('new-student-name').value.trim();
    const password = document.getElementById('new-student-password').value;

    errBox.innerHTML = '';
    if (fullName.length < 2) {
      errBox.innerHTML = renderAlert('Nama lengkap minimal 2 karakter.', 'error');
      return;
    }
    if (password.length < 6) {
      errBox.innerHTML = renderAlert('Password awal minimal 6 karakter.', 'error');
      return;
    }

    saveBtn.disabled = true;
    saveBtn.textContent = 'Menyimpan...';

    try {
      const result = await callEdgeFunction('admin-users', {
        action: 'create_student',
        full_name: fullName,
        password,
      });

      closeModal();
      openModal({
        title: 'Akun Siswa Berhasil Dibuat',
        bodyHtml: `
          <div class="alert alert-success" style="margin-bottom: 1rem;">
            <div>
              Catat username berikut untuk diberikan ke siswa:<br />
              <strong>Username:</strong> <code style="font-size: 1rem;">${escapeHtml(result.student.username)}</code><br />
              <strong>Nama:</strong> ${escapeHtml(result.student.full_name)}
            </div>
          </div>
          <p class="text-sm text-secondary">Siswa dapat login menggunakan username tersebut dan mengganti password setelah masuk.</p>
        `,
        footerHtml: `<button type="button" class="btn btn-primary" id="done-created-btn">Selesai</button>`,
      });
      document.getElementById('done-created-btn')?.addEventListener('click', closeModal);
      await loadData();
    } catch (err) {
      errBox.innerHTML = renderAlert(err.message, 'error');
      saveBtn.disabled = false;
      saveBtn.textContent = 'Buat Akun';
    }
  });
}

function openEditStudentModal(student) {
  openModal({
    title: `Edit Siswa (${student.username})`,
    bodyHtml: `
      <form id="edit-student-form" class="form-stack">
        <div id="modal-error"></div>
        <div class="form-group">
          <label class="form-label" for="edit-student-name">Nama Lengkap</label>
          <input class="input" type="text" id="edit-student-name" value="${escapeHtml(student.full_name)}" required />
        </div>
        <div class="modal-footer" style="padding: 0; border: 0; margin-top: 0.5rem;">
          <button type="button" class="btn btn-secondary" id="cancel-modal-btn">Batal</button>
          <button type="submit" class="btn btn-primary" id="save-edit-btn">Simpan</button>
        </div>
      </form>
    `,
  });

  document.getElementById('cancel-modal-btn')?.addEventListener('click', closeModal);
  document.getElementById('edit-student-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = document.getElementById('modal-error');
    const saveBtn = document.getElementById('save-edit-btn');
    const fullName = document.getElementById('edit-student-name').value.trim();

    if (fullName.length < 2) {
      errBox.innerHTML = renderAlert('Nama lengkap minimal 2 karakter.', 'error');
      return;
    }

    saveBtn.disabled = true;
    saveBtn.textContent = 'Menyimpan...';

    try {
      await callEdgeFunction('admin-users', {
        action: 'update_student',
        student_id: student.id,
        full_name: fullName,
      });
      closeModal();
      showToast('Data siswa berhasil diperbarui.', 'success');
      await loadData();
    } catch (err) {
      errBox.innerHTML = renderAlert(err.message, 'error');
      saveBtn.disabled = false;
      saveBtn.textContent = 'Simpan';
    }
  });
}

function openResetPasswordModal(student) {
  openModal({
    title: `Reset Password (${student.username})`,
    bodyHtml: `
      <form id="reset-pw-form" class="form-stack">
        <div id="modal-error"></div>
        <p class="text-sm text-secondary">Atur password baru untuk <strong>${escapeHtml(student.full_name)}</strong>.</p>
        <div class="form-group">
          <label class="form-label" for="reset-new-pw">Password Baru</label>
          <div class="password-field">
            <input class="input" type="password" id="reset-new-pw" placeholder="Minimal 6 karakter" required />
            <button type="button" class="password-toggle-btn" data-toggle-password="reset-new-pw" aria-label="Tampilkan password"></button>
          </div>
        </div>
        <div class="modal-footer" style="padding: 0; border: 0; margin-top: 0.5rem;">
          <button type="button" class="btn btn-secondary" id="cancel-modal-btn">Batal</button>
          <button type="submit" class="btn btn-primary" id="save-pw-btn">Simpan Password</button>
        </div>
      </form>
    `,
  });

  document.getElementById('cancel-modal-btn')?.addEventListener('click', closeModal);
  document.getElementById('reset-pw-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = document.getElementById('modal-error');
    const saveBtn = document.getElementById('save-pw-btn');
    const newPassword = document.getElementById('reset-new-pw').value;

    if (newPassword.length < 6) {
      errBox.innerHTML = renderAlert('Password baru minimal 6 karakter.', 'error');
      return;
    }

    saveBtn.disabled = true;
    saveBtn.textContent = 'Memproses...';

    try {
      await callEdgeFunction('admin-users', {
        action: 'reset_password',
        student_id: student.id,
        new_password: newPassword,
      });
      closeModal();
      showToast(`Password untuk ${student.username} berhasil direset.`, 'success');
    } catch (err) {
      errBox.innerHTML = renderAlert(err.message, 'error');
      saveBtn.disabled = false;
      saveBtn.textContent = 'Simpan Password';
    }
  });
}

function openToggleActiveModal(student) {
  const nextActive = !student.is_active;
  openModal({
    title: nextActive ? 'Aktifkan Akun Siswa' : 'Nonaktifkan Akun Siswa',
    bodyHtml: `
      <div id="modal-error" style="margin-bottom: 0.75rem;"></div>
      <p>
        ${
          nextActive
            ? `Aktifkan kembali akun <strong>${escapeHtml(student.full_name)}</strong> (${escapeHtml(student.username)})?`
            : `Nonaktifkan akun <strong>${escapeHtml(student.full_name)}</strong> (${escapeHtml(student.username)})? Siswa tidak akan dapat login selama dinonaktifkan.`
        }
      </p>
    `,
    footerHtml: `
      <button type="button" class="btn btn-secondary" id="cancel-modal-btn">Batal</button>
      <button type="button" class="btn ${nextActive ? 'btn-primary' : 'btn-danger'}" id="confirm-toggle-btn">
        ${nextActive ? 'Aktifkan' : 'Nonaktifkan'}
      </button>
    `,
  });

  document.getElementById('cancel-modal-btn')?.addEventListener('click', closeModal);
  document.getElementById('confirm-toggle-btn')?.addEventListener('click', async () => {
    const btn = document.getElementById('confirm-toggle-btn');
    const errBox = document.getElementById('modal-error');
    btn.disabled = true;
    btn.textContent = 'Memproses...';

    try {
      await callEdgeFunction('admin-users', {
        action: 'set_active',
        student_id: student.id,
        is_active: nextActive,
      });
      closeModal();
      showToast(`Akun ${student.username} ${nextActive ? 'diaktifkan' : 'dinonaktifkan'}.`, 'success');
      await loadData();
    } catch (err) {
      errBox.innerHTML = renderAlert(err.message, 'error');
      btn.disabled = false;
      btn.textContent = nextActive ? 'Aktifkan' : 'Nonaktifkan';
    }
  });
}

function openEnrollmentModal(student) {
  const currentIds = new Set(
    state.enrollments.filter((e) => e.student_id === student.id).map((e) => e.course_id)
  );

  openModal({
    title: `Atur Course — ${student.full_name}`,
    bodyHtml:
      state.courses.length === 0
        ? '<p class="text-secondary">Belum ada course yang dibuat. Buat course terlebih dahulu di menu Course & Materi.</p>'
        : `
      <form id="enroll-form" class="form-stack">
        <div id="modal-error"></div>
        <p class="text-sm text-secondary">Pilih course yang dapat diakses oleh <strong>${escapeHtml(student.username)}</strong>:</p>
        <div style="display: flex; flex-direction: column; gap: 0.5rem;">
          ${state.courses
            .map(
              (c) => `
              <label class="quiz-option-label" style="margin-top: 0;">
                <input type="checkbox" name="courseIds" value="${c.id}" ${currentIds.has(c.id) ? 'checked' : ''} />
                <span>
                  <strong>${escapeHtml(c.title)}</strong>
                  ${c.is_published ? '' : '<span class="badge badge-neutral" style="margin-left: 0.35rem;">Draft</span>'}
                </span>
              </label>
            `
            )
            .join('')}
        </div>
        <div class="modal-footer" style="padding: 0; border: 0; margin-top: 0.5rem;">
          <button type="button" class="btn btn-secondary" id="cancel-modal-btn">Batal</button>
          <button type="submit" class="btn btn-primary" id="save-enroll-btn">Simpan Akses</button>
        </div>
      </form>
    `,
  });

  document.getElementById('cancel-modal-btn')?.addEventListener('click', closeModal);
  document.getElementById('enroll-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = document.getElementById('modal-error');
    const saveBtn = document.getElementById('save-enroll-btn');
    const checkedIds = new Set(
      Array.from(document.querySelectorAll('input[name="courseIds"]:checked')).map((el) => el.value)
    );

    const toInsert = [...checkedIds].filter((id) => !currentIds.has(id)).map((course_id) => ({
      course_id,
      student_id: student.id,
    }));
    const toDelete = [...currentIds].filter((id) => !checkedIds.has(id));

    saveBtn.disabled = true;
    saveBtn.textContent = 'Menyimpan...';

    try {
      const { supabase } = ctx;
      if (toInsert.length > 0) {
        const { error } = await supabase.from('enrollments').insert(toInsert);
        if (error) throw error;
      }
      if (toDelete.length > 0) {
        const { error } = await supabase
          .from('enrollments')
          .delete()
          .eq('student_id', student.id)
          .in('course_id', toDelete);
        if (error) throw error;
      }
      closeModal();
      showToast('Akses course siswa berhasil disimpan.', 'success');
      await loadData();
    } catch (err) {
      errBox.innerHTML = renderAlert(err?.message || 'Gagal menyimpan enrollment.', 'error');
      saveBtn.disabled = false;
      saveBtn.textContent = 'Simpan Akses';
    }
  });
}

async function init() {
  ctx = await requireAuth({ role: 'teacher', basePath: BASE_PATH });
  if (!ctx) return;

  renderShell({
    basePath: BASE_PATH,
    role: 'teacher',
    activeNav: 'students',
    profile: ctx.profile,
  });

  const addBtn = document.getElementById('add-student-btn');
  const alertEl = document.getElementById('page-alert');
  const container = document.getElementById('students-container');

  if (ctx.notConfigured) {
    renderConfigWarningBanner(alertEl);
    addBtn.disabled = true;
    container.innerHTML = renderEmptyState(
      'Menunggu Konfigurasi Supabase',
      'Isi assets/js/config.js terlebih dahulu untuk mengelola akun siswa.'
    );
    return;
  }

  addBtn.addEventListener('click', openCreateStudentModal);

  document.getElementById('student-search')?.addEventListener('input', (e) => {
    state.search = e.target.value;
    renderStudentsTable();
  });

  document.getElementById('student-status-filter')?.addEventListener('change', (e) => {
    state.statusFilter = e.target.value;
    renderStudentsTable();
  });

  await loadData();
}

init();
