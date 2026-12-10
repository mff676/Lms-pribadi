import { requireAuth } from '../auth.js';
import { onLanguageChange, t } from '../i18n.js';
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
  courses: [],
  meetings: [],
  enrollments: [],
  students: [],
};

async function loadData() {
  const container = document.getElementById('courses-container');
  const alertEl = document.getElementById('page-alert');
  alertEl.innerHTML = '';
  container.innerHTML = renderLoadingState(t('teacher.courses.loading'));

  try {
    const { supabase } = ctx;
    const [coursesRes, meetingsRes, enrollRes, studentsRes] = await Promise.all([
      supabase.from('courses').select('*').order('created_at', { ascending: false }),
      supabase.from('meetings').select('id, course_id'),
      supabase.from('enrollments').select('id, course_id, student_id'),
      supabase
        .from('profiles')
        .select('id, username, full_name, is_active')
        .eq('role', 'student')
        .order('username', { ascending: true }),
    ]);

    if (coursesRes.error) throw coursesRes.error;
    if (meetingsRes.error) throw meetingsRes.error;
    if (enrollRes.error) throw enrollRes.error;
    if (studentsRes.error) throw studentsRes.error;

    state.courses = coursesRes.data ?? [];
    state.meetings = meetingsRes.data ?? [];
    state.enrollments = enrollRes.data ?? [];
    state.students = studentsRes.data ?? [];

    renderCourses();
  } catch (err) {
    alertEl.innerHTML = renderAlert(err?.message || t('teacher.courses.loadError'), 'error');
    container.innerHTML = '';
  }
}

function renderCourses() {
  const container = document.getElementById('courses-container');

  if (state.courses.length === 0) {
    container.innerHTML = renderEmptyState(
      t('teacher.courses.emptyTitle'),
      t('teacher.courses.emptyDesc'),
      `<button type="button" class="btn btn-primary" id="empty-add-course">${escapeHtml(t('teacher.courses.addBtn'))}</button>`
    );
    document.getElementById('empty-add-course')?.addEventListener('click', () => openCourseFormModal());
    return;
  }

  container.innerHTML = `
    <div class="grid-2">
      ${state.courses
        .map((course) => {
          const meetingCount = state.meetings.filter((m) => m.course_id === course.id).length;
          const studentCount = state.enrollments.filter((e) => e.course_id === course.id).length;
          return `
            <article class="card" style="display: flex; flex-direction: column; gap: 0.75rem;">
              <div style="display: flex; justify-content: space-between; gap: 0.5rem; align-items: flex-start;">
                <div>
                  <span class="badge badge-neutral" style="margin-bottom: 0.4rem;">${escapeHtml(course.level || 'Beginner')}</span>
                  <h3>${escapeHtml(course.title)}</h3>
                </div>
                ${
                  course.is_published
                    ? `<span class="badge badge-success">${escapeHtml(t('common.published'))}</span>`
                    : `<span class="badge badge-warning">${escapeHtml(t('common.draft'))}</span>`
                }
              </div>

              <p class="text-sm text-secondary" style="flex: 1;">
                ${escapeHtml(course.description || t('teacher.courses.noDesc'))}
              </p>

              <div class="text-xs text-muted">
                ${escapeHtml(t('teacher.courses.stats', { meetings: meetingCount, students: studentCount }))}
              </div>

              <div class="divider" style="margin: 0.25rem 0;"></div>

              <div class="inline-actions">
                <a class="btn btn-primary btn-sm" href="./course-editor.html?courseId=${encodeURIComponent(course.id)}">
                  ${escapeHtml(t('teacher.courses.manageBtn'))}
                </a>
                <button type="button" class="btn btn-secondary btn-sm" data-action="students" data-id="${course.id}">
                  ${escapeHtml(t('teacher.courses.studentsBtn', { count: studentCount }))}
                </button>
                <button type="button" class="btn btn-secondary btn-sm" data-action="edit" data-id="${course.id}">
                  ${escapeHtml(t('common.edit'))}
                </button>
                <button type="button" class="btn btn-danger btn-sm" data-action="delete" data-id="${course.id}">
                  ${escapeHtml(t('common.delete'))}
                </button>
              </div>
            </article>
          `;
        })
        .join('')}
    </div>
  `;

  container.querySelectorAll('[data-action]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const course = state.courses.find((c) => c.id === btn.dataset.id);
      if (!course) return;
      const action = btn.dataset.action;

      if (action === 'edit') openCourseFormModal(course);
      if (action === 'students') openAssignStudentsModal(course);
      if (action === 'delete') openDeleteCourseModal(course);
    });
  });
}

function openCourseFormModal(course = null) {
  const isEdit = Boolean(course);
  openModal({
    title: isEdit ? t('teacher.courses.editTitle') : t('teacher.courses.createTitle'),
    bodyHtml: `
      <form id="course-form" class="form-stack">
        <div id="modal-error"></div>
        <div class="form-group">
          <label class="form-label" for="course-title">${escapeHtml(t('teacher.courses.titleLabel'))}</label>
          <input class="input" type="text" id="course-title" value="${escapeHtml(course?.title || '')}" placeholder="${escapeHtml(t('teacher.courses.titlePlaceholder'))}" required />
        </div>
        <div class="form-group">
          <label class="form-label" for="course-level">${escapeHtml(t('teacher.courses.levelLabel'))}</label>
          <select class="select" id="course-level">
            <option value="Beginner" ${course?.level === 'Beginner' ? 'selected' : ''}>Beginner</option>
            <option value="Intermediate" ${course?.level === 'Intermediate' ? 'selected' : ''}>Intermediate</option>
            <option value="Advanced" ${course?.level === 'Advanced' ? 'selected' : ''}>Advanced</option>
          </select>
        </div>
        <div class="form-group">
          <label class="form-label" for="course-desc">${escapeHtml(t('teacher.courses.descLabel'))}</label>
          <textarea class="textarea" id="course-desc" placeholder="${escapeHtml(t('teacher.courses.descPlaceholder'))}">${escapeHtml(course?.description || '')}</textarea>
        </div>
        <label class="quiz-option-label" style="margin-top: 0;">
          <input type="checkbox" id="course-published" ${course?.is_published ? 'checked' : ''} />
          <span>${escapeHtml(t('teacher.courses.publishCheck'))}</span>
        </label>
        <div class="modal-footer" style="padding: 0; border: 0; margin-top: 0.5rem;">
          <button type="button" class="btn btn-secondary" id="cancel-modal-btn">${escapeHtml(t('common.cancel'))}</button>
          <button type="submit" class="btn btn-primary" id="save-course-btn">${escapeHtml(isEdit ? t('teacher.courses.saveChanges') : t('teacher.courses.createSubmit'))}</button>
        </div>
      </form>
    `,
  });

  document.getElementById('cancel-modal-btn')?.addEventListener('click', closeModal);
  document.getElementById('course-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = document.getElementById('modal-error');
    const saveBtn = document.getElementById('save-course-btn');

    const title = document.getElementById('course-title').value.trim();
    const level = document.getElementById('course-level').value;
    const description = document.getElementById('course-desc').value.trim();
    const isPublished = document.getElementById('course-published').checked;

    if (title.length < 3) {
      errBox.innerHTML = renderAlert(t('teacher.courses.titleMinError'), 'error');
      return;
    }

    saveBtn.disabled = true;
    saveBtn.textContent = t('common.saving');

    try {
      const { supabase, profile } = ctx;
      if (isEdit) {
        const { error } = await supabase
          .from('courses')
          .update({ title, level, description, is_published: isPublished })
          .eq('id', course.id);
        if (error) throw error;
        showToast(t('teacher.courses.updatedToast'), 'success');
      } else {
        const { error } = await supabase.from('courses').insert({
          title,
          level,
          description,
          is_published: isPublished,
          created_by: profile.id,
        });
        if (error) throw error;
        showToast(t('teacher.courses.createdToast'), 'success');
      }
      closeModal();
      await loadData();
    } catch (err) {
      errBox.innerHTML = renderAlert(err?.message || t('teacher.courses.saveError'), 'error');
      saveBtn.disabled = false;
      saveBtn.textContent = isEdit ? t('teacher.courses.saveChanges') : t('teacher.courses.createSubmit');
    }
  });
}

function openAssignStudentsModal(course) {
  const enrolledIds = new Set(
    state.enrollments.filter((e) => e.course_id === course.id).map((e) => e.student_id)
  );

  openModal({
    title: t('teacher.courses.assignTitle', { title: course.title }),
    bodyHtml:
      state.students.length === 0
        ? `<p class="text-secondary">${escapeHtml(t('teacher.courses.noStudents'))}</p>`
        : `
      <form id="assign-students-form" class="form-stack">
        <div id="modal-error"></div>
        <p class="text-sm text-secondary">${escapeHtml(t('teacher.courses.assignHint'))}</p>
        <div style="display: flex; flex-direction: column; gap: 0.5rem;">
          ${state.students
            .map(
              (s) => `
              <label class="quiz-option-label" style="margin-top: 0;">
                <input type="checkbox" name="studentIds" value="${s.id}" ${enrolledIds.has(s.id) ? 'checked' : ''} />
                <span>
                  <strong class="font-mono">${escapeHtml(s.username)}</strong> — ${escapeHtml(s.full_name)}
                  ${s.is_active ? '' : `<span class="badge badge-danger" style="margin-left: 0.35rem;">${escapeHtml(t('common.inactive'))}</span>`}
                </span>
              </label>
            `
            )
            .join('')}
        </div>
        <div class="modal-footer" style="padding: 0; border: 0; margin-top: 0.5rem;">
          <button type="button" class="btn btn-secondary" id="cancel-modal-btn">${escapeHtml(t('common.cancel'))}</button>
          <button type="submit" class="btn btn-primary" id="save-assign-btn">${escapeHtml(t('common.save'))}</button>
        </div>
      </form>
    `,
  });

  document.getElementById('cancel-modal-btn')?.addEventListener('click', closeModal);
  document.getElementById('assign-students-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = document.getElementById('modal-error');
    const saveBtn = document.getElementById('save-assign-btn');

    const selected = new Set(
      Array.from(document.querySelectorAll('input[name="studentIds"]:checked')).map((el) => el.value)
    );

    const toInsert = [...selected].filter((id) => !enrolledIds.has(id)).map((student_id) => ({
      course_id: course.id,
      student_id,
    }));
    const toDelete = [...enrolledIds].filter((id) => !selected.has(id));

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
          .eq('course_id', course.id)
          .in('student_id', toDelete);
        if (error) throw error;
      }
      closeModal();
      showToast(t('teacher.courses.assignSavedToast'), 'success');
      await loadData();
    } catch (err) {
      errBox.innerHTML = renderAlert(err?.message || t('teacher.courses.assignSaveError'), 'error');
      saveBtn.disabled = false;
      saveBtn.textContent = t('common.save');
    }
  });
}

function openDeleteCourseModal(course) {
  openModal({
    title: t('teacher.courses.deleteTitle'),
    bodyHtml: `
      <div id="modal-error" style="margin-bottom: 0.75rem;"></div>
      <p>${t('teacher.courses.deleteConfirm', { title: escapeHtml(course.title) })}</p>
    `,
    footerHtml: `
      <button type="button" class="btn btn-secondary" id="cancel-modal-btn">${escapeHtml(t('common.cancel'))}</button>
      <button type="button" class="btn btn-danger" id="confirm-del-btn">${escapeHtml(t('teacher.courses.deleteConfirmBtn'))}</button>
    `,
  });

  document.getElementById('cancel-modal-btn')?.addEventListener('click', closeModal);
  document.getElementById('confirm-del-btn')?.addEventListener('click', async () => {
    const btn = document.getElementById('confirm-del-btn');
    const errBox = document.getElementById('modal-error');
    btn.disabled = true;
    btn.textContent = t('common.deleting');

    try {
      const { error } = await ctx.supabase.from('courses').delete().eq('id', course.id);
      if (error) throw error;
      closeModal();
      showToast(t('teacher.courses.deletedToast'), 'success');
      await loadData();
    } catch (err) {
      errBox.innerHTML = renderAlert(err?.message || t('teacher.courses.deleteError'), 'error');
      btn.disabled = false;
      btn.textContent = t('teacher.courses.deleteConfirmBtn');
    }
  });
}

async function init() {
  ctx = await requireAuth({ role: 'teacher', basePath: BASE_PATH });
  if (!ctx) return;

  renderShell({
    basePath: BASE_PATH,
    role: 'teacher',
    activeNav: 'courses',
    profile: ctx.profile,
  });

  const addBtn = document.getElementById('add-course-btn');
  const alertEl = document.getElementById('page-alert');
  const container = document.getElementById('courses-container');

  onLanguageChange(() => {
    if (ctx.notConfigured) {
      renderConfigWarningBanner(alertEl);
      container.innerHTML = renderEmptyState(
        t('common.configRequiredTitle'),
        t('teacher.courses.configDesc')
      );
      return;
    }
    renderCourses();
  });

  if (ctx.notConfigured) {
    renderConfigWarningBanner(alertEl);
    addBtn.disabled = true;
    container.innerHTML = renderEmptyState(
      t('common.configRequiredTitle'),
      t('teacher.courses.configDesc')
    );
    return;
  }

  addBtn.addEventListener('click', () => openCourseFormModal());
  await loadData();
}

init();
