import { requireAuth } from '../auth.js';
import { onLanguageChange, t } from '../i18n.js';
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
  container.innerHTML = renderLoadingState(t('teacher.students.loading'));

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
    alertEl.innerHTML = renderAlert(err?.message || t('teacher.students.loadError'), 'error');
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
      t('teacher.students.emptyTitle'),
      state.students.length === 0
        ? t('teacher.students.emptyFirst')
        : t('teacher.students.emptyFiltered')
    );
    return;
  }

  container.innerHTML = `
    <div class="table-wrap">
      <table class="table">
        <thead>
          <tr>
            <th>${escapeHtml(t('teacher.students.colUsername'))}</th>
            <th>${escapeHtml(t('teacher.students.colFullName'))}</th>
            <th>${escapeHtml(t('teacher.students.colStatus'))}</th>
            <th>${escapeHtml(t('teacher.students.colEnrolled'))}</th>
            <th>${escapeHtml(t('teacher.students.colAction'))}</th>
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
                        ? `<span class="badge badge-success">${escapeHtml(t('common.active'))}</span>`
                        : `<span class="badge badge-danger">${escapeHtml(t('common.inactive'))}</span>`
                    }
                  </td>
                  <td>
                    ${
                      enrolledCourses.length === 0
                        ? `<span class="text-muted text-sm">${escapeHtml(t('teacher.students.noCourse'))}</span>`
                        : `<span class="text-sm">${enrolledCourses.map((c) => escapeHtml(c.title)).join(', ')}</span>`
                    }
                  </td>
                  <td>
                    <div class="table-actions">
                      <button type="button" class="btn btn-secondary btn-sm" data-action="enroll" data-id="${student.id}">${escapeHtml(t('teacher.students.btnEnroll'))}</button>
                      <button type="button" class="btn btn-secondary btn-sm" data-action="edit" data-id="${student.id}">${escapeHtml(t('common.edit'))}</button>
                      <button type="button" class="btn btn-secondary btn-sm" data-action="reset-pw" data-id="${student.id}">${escapeHtml(t('teacher.students.btnResetPw'))}</button>
                      <button
                        type="button"
                        class="btn ${student.is_active ? 'btn-danger' : 'btn-secondary'} btn-sm"
                        data-action="toggle-active"
                        data-id="${student.id}"
                      >
                        ${escapeHtml(student.is_active ? t('teacher.students.btnDeactivate') : t('teacher.students.btnActivate'))}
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
    title: t('teacher.students.createModalTitle'),
    bodyHtml: `
      <form id="create-student-form" class="form-stack">
        <div id="modal-error"></div>
        <div class="form-group">
          <label class="form-label" for="new-student-name">${escapeHtml(t('teacher.students.fullNameLabel'))}</label>
          <input class="input" type="text" id="new-student-name" placeholder="${escapeHtml(t('teacher.students.fullNamePlaceholder'))}" required />
          <span class="form-hint">${escapeHtml(t('teacher.students.usernameHint'))}</span>
        </div>
        <div class="form-group">
          <label class="form-label" for="new-student-password">${escapeHtml(t('teacher.students.initialPwLabel'))}</label>
          <div class="password-field">
            <input class="input" type="password" id="new-student-password" placeholder="${escapeHtml(t('student.account.newPlaceholder'))}" required />
            <button type="button" class="password-toggle-btn" data-toggle-password="new-student-password" aria-label="${escapeHtml(t('common.showPassword'))}"></button>
          </div>
        </div>
        <div class="modal-footer" style="padding: 0; border: 0; margin-top: 0.5rem;">
          <button type="button" class="btn btn-secondary" id="cancel-modal-btn">${escapeHtml(t('common.cancel'))}</button>
          <button type="submit" class="btn btn-primary" id="save-student-btn">${escapeHtml(t('teacher.students.createBtn'))}</button>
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
      errBox.innerHTML = renderAlert(t('teacher.students.nameMinError'), 'error');
      return;
    }
    if (password.length < 6) {
      errBox.innerHTML = renderAlert(t('teacher.students.initialPwMinError'), 'error');
      return;
    }

    saveBtn.disabled = true;
    saveBtn.textContent = t('common.saving');

    try {
      const result = await callEdgeFunction('admin-users', {
        action: 'create_student',
        full_name: fullName,
        password,
      });

      closeModal();
      openModal({
        title: t('teacher.students.createdTitle'),
        bodyHtml: `
          <div class="alert alert-success" style="margin-bottom: 1rem;">
            <div>
              ${escapeHtml(t('teacher.students.createdNote'))}<br />
              <strong>${escapeHtml(t('teacher.students.colUsername'))}:</strong> <code style="font-size: 1rem;">${escapeHtml(result.student.username)}</code><br />
              <strong>${escapeHtml(t('teacher.students.createdName'))}</strong> ${escapeHtml(result.student.full_name)}
            </div>
          </div>
          <p class="text-sm text-secondary">${escapeHtml(t('teacher.students.createdLoginHint'))}</p>
        `,
        footerHtml: `<button type="button" class="btn btn-primary" id="done-created-btn">${escapeHtml(t('common.done'))}</button>`,
      });
      document.getElementById('done-created-btn')?.addEventListener('click', closeModal);
      await loadData();
    } catch (err) {
      errBox.innerHTML = renderAlert(err.message, 'error');
      saveBtn.disabled = false;
      saveBtn.textContent = t('teacher.students.createBtn');
    }
  });
}

function openEditStudentModal(student) {
  openModal({
    title: t('teacher.students.editTitle', { username: student.username }),
    bodyHtml: `
      <form id="edit-student-form" class="form-stack">
        <div id="modal-error"></div>
        <div class="form-group">
          <label class="form-label" for="edit-student-name">${escapeHtml(t('teacher.students.colFullName'))}</label>
          <input class="input" type="text" id="edit-student-name" value="${escapeHtml(student.full_name)}" required />
        </div>
        <div class="modal-footer" style="padding: 0; border: 0; margin-top: 0.5rem;">
          <button type="button" class="btn btn-secondary" id="cancel-modal-btn">${escapeHtml(t('common.cancel'))}</button>
          <button type="submit" class="btn btn-primary" id="save-edit-btn">${escapeHtml(t('common.save'))}</button>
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
      errBox.innerHTML = renderAlert(t('teacher.students.nameMinError'), 'error');
      return;
    }

    saveBtn.disabled = true;
    saveBtn.textContent = t('common.saving');

    try {
      await callEdgeFunction('admin-users', {
        action: 'update_student',
        student_id: student.id,
        full_name: fullName,
      });
      closeModal();
      showToast(t('teacher.students.updatedToast'), 'success');
      await loadData();
    } catch (err) {
      errBox.innerHTML = renderAlert(err.message, 'error');
      saveBtn.disabled = false;
      saveBtn.textContent = t('common.save');
    }
  });
}

function openResetPasswordModal(student) {
  openModal({
    title: t('teacher.students.resetPwTitle', { username: student.username }),
    bodyHtml: `
      <form id="reset-pw-form" class="form-stack">
        <div id="modal-error"></div>
        <p class="text-sm text-secondary">${t('teacher.students.resetPwDesc', { name: escapeHtml(student.full_name) })}</p>
        <div class="form-group">
          <label class="form-label" for="reset-new-pw">${escapeHtml(t('student.account.newLabel'))}</label>
          <div class="password-field">
            <input class="input" type="password" id="reset-new-pw" placeholder="${escapeHtml(t('student.account.newPlaceholder'))}" required />
            <button type="button" class="password-toggle-btn" data-toggle-password="reset-new-pw" aria-label="${escapeHtml(t('common.showPassword'))}"></button>
          </div>
        </div>
        <div class="modal-footer" style="padding: 0; border: 0; margin-top: 0.5rem;">
          <button type="button" class="btn btn-secondary" id="cancel-modal-btn">${escapeHtml(t('common.cancel'))}</button>
          <button type="submit" class="btn btn-primary" id="save-pw-btn">${escapeHtml(t('teacher.students.savePwBtn'))}</button>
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
      errBox.innerHTML = renderAlert(t('auth.passwordMinLength'), 'error');
      return;
    }

    saveBtn.disabled = true;
    saveBtn.textContent = t('common.processing');

    try {
      await callEdgeFunction('admin-users', {
        action: 'reset_password',
        student_id: student.id,
        new_password: newPassword,
      });
      closeModal();
      showToast(t('teacher.students.resetPwToast', { username: student.username }), 'success');
    } catch (err) {
      errBox.innerHTML = renderAlert(err.message, 'error');
      saveBtn.disabled = false;
      saveBtn.textContent = t('teacher.students.savePwBtn');
    }
  });
}

function openToggleActiveModal(student) {
  const nextActive = !student.is_active;
  openModal({
    title: nextActive ? t('teacher.students.activateTitle') : t('teacher.students.deactivateTitle'),
    bodyHtml: `
      <div id="modal-error" style="margin-bottom: 0.75rem;"></div>
      <p>
        ${
          nextActive
            ? t('teacher.students.activateConfirm', {
                name: escapeHtml(student.full_name),
                username: escapeHtml(student.username),
              })
            : t('teacher.students.deactivateConfirm', {
                name: escapeHtml(student.full_name),
                username: escapeHtml(student.username),
              })
        }
      </p>
    `,
    footerHtml: `
      <button type="button" class="btn btn-secondary" id="cancel-modal-btn">${escapeHtml(t('common.cancel'))}</button>
      <button type="button" class="btn ${nextActive ? 'btn-primary' : 'btn-danger'}" id="confirm-toggle-btn">
        ${escapeHtml(nextActive ? t('teacher.students.btnActivate') : t('teacher.students.btnDeactivate'))}
      </button>
    `,
  });

  document.getElementById('cancel-modal-btn')?.addEventListener('click', closeModal);
  document.getElementById('confirm-toggle-btn')?.addEventListener('click', async () => {
    const btn = document.getElementById('confirm-toggle-btn');
    const errBox = document.getElementById('modal-error');
    btn.disabled = true;
    btn.textContent = t('common.processing');

    try {
      await callEdgeFunction('admin-users', {
        action: 'set_active',
        student_id: student.id,
        is_active: nextActive,
      });
      closeModal();
      showToast(
        t('teacher.students.statusChangedToast', {
          username: student.username,
          status: nextActive ? t('teacher.students.statusActivated') : t('teacher.students.statusDeactivated'),
        }),
        'success'
      );
      await loadData();
    } catch (err) {
      errBox.innerHTML = renderAlert(err.message, 'error');
      btn.disabled = false;
      btn.textContent = nextActive ? t('teacher.students.btnActivate') : t('teacher.students.btnDeactivate');
    }
  });
}

function openEnrollmentModal(student) {
  const currentIds = new Set(
    state.enrollments.filter((e) => e.student_id === student.id).map((e) => e.course_id)
  );

  openModal({
    title: t('teacher.students.enrollTitle', { name: student.full_name }),
    bodyHtml:
      state.courses.length === 0
        ? `<p class="text-secondary">${escapeHtml(t('teacher.students.noCoursesAvailable'))}</p>`
        : `
      <form id="enroll-form" class="form-stack">
        <div id="modal-error"></div>
        <p class="text-sm text-secondary">${t('teacher.students.enrollHint', { username: escapeHtml(student.username) })}</p>
        <div style="display: flex; flex-direction: column; gap: 0.5rem;">
          ${state.courses
            .map(
              (c) => `
              <label class="quiz-option-label" style="margin-top: 0;">
                <input type="checkbox" name="courseIds" value="${c.id}" ${currentIds.has(c.id) ? 'checked' : ''} />
                <span>
                  <strong>${escapeHtml(c.title)}</strong>
                  ${c.is_published ? '' : `<span class="badge badge-neutral" style="margin-left: 0.35rem;">${escapeHtml(t('common.draft'))}</span>`}
                </span>
              </label>
            `
            )
            .join('')}
        </div>
        <div class="modal-footer" style="padding: 0; border: 0; margin-top: 0.5rem;">
          <button type="button" class="btn btn-secondary" id="cancel-modal-btn">${escapeHtml(t('common.cancel'))}</button>
          <button type="submit" class="btn btn-primary" id="save-enroll-btn">${escapeHtml(t('teacher.students.saveAccessBtn'))}</button>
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
    saveBtn.textContent = t('common.saving');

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
      showToast(t('teacher.students.enrollSavedToast'), 'success');
      await loadData();
    } catch (err) {
      errBox.innerHTML = renderAlert(err?.message || t('teacher.students.enrollSaveError'), 'error');
      saveBtn.disabled = false;
      saveBtn.textContent = t('teacher.students.saveAccessBtn');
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

  onLanguageChange(() => {
    if (ctx.notConfigured) {
      renderConfigWarningBanner(alertEl);
      container.innerHTML = renderEmptyState(
        t('common.configRequiredTitle'),
        t('teacher.students.configDesc')
      );
      return;
    }
    renderStudentsTable();
  });

  if (ctx.notConfigured) {
    renderConfigWarningBanner(alertEl);
    addBtn.disabled = true;
    container.innerHTML = renderEmptyState(
      t('common.configRequiredTitle'),
      t('teacher.students.configDesc')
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
