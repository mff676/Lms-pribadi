import { requireAuth } from '../auth.js';
import {
  renderAlert,
  renderConfigWarningBanner,
  renderEmptyState,
  renderLoadingState,
  renderShell,
} from '../ui.js';
import { escapeHtml, formatDateTime } from '../utils.js';

const BASE_PATH = '../..';

async function init() {
  const auth = await requireAuth({ role: 'teacher', basePath: BASE_PATH });
  if (!auth) return;

  renderShell({
    basePath: BASE_PATH,
    role: 'teacher',
    activeNav: 'dashboard',
    profile: auth.profile,
  });

  const alertEl = document.getElementById('page-alert');
  const contentEl = document.getElementById('dashboard-content');

  if (auth.notConfigured) {
    renderConfigWarningBanner(alertEl);
    contentEl.innerHTML = renderEmptyState(
      'Menunggu Konfigurasi Supabase',
      'Lengkapi assets/js/config.js untuk mulai memuat ringkasan pengajar.'
    );
    return;
  }

  contentEl.innerHTML = renderLoadingState('Memuat ringkasan pengajar...');

  try {
    const { supabase } = auth;
    const [studentsRes, coursesRes, attemptsRes] = await Promise.all([
      supabase
        .from('profiles')
        .select('id, is_active')
        .eq('role', 'student'),
      supabase
        .from('courses')
        .select('id, is_published'),
      supabase
        .from('quiz_attempts')
        .select(`
          id,
          score,
          passed,
          submitted_at,
          profiles ( username, full_name ),
          quizzes ( title )
        `)
        .order('submitted_at', { ascending: false })
        .limit(8),
    ]);

    if (studentsRes.error) throw studentsRes.error;
    if (coursesRes.error) throw coursesRes.error;
    if (attemptsRes.error) throw attemptsRes.error;

    const students = studentsRes.data ?? [];
    const activeStudents = students.filter((s) => s.is_active).length;
    const courses = coursesRes.data ?? [];
    const publishedCourses = courses.filter((c) => c.is_published).length;
    const attempts = attemptsRes.data ?? [];

    contentEl.innerHTML = `
      <div class="grid-3" style="margin-bottom: 1.5rem;">
        <div class="card stat-card">
          <div class="stat-label">Siswa Aktif</div>
          <div class="stat-value">${activeStudents}</div>
          <div class="text-xs text-muted">Total terdaftar: ${students.length} siswa</div>
        </div>
        <div class="card stat-card">
          <div class="stat-label">Course Tersedia</div>
          <div class="stat-value">${courses.length}</div>
          <div class="text-xs text-muted">${publishedCourses} dipublikasikan</div>
        </div>
        <div class="card stat-card">
          <div class="stat-label">Aktivitas Kuis Terbaru</div>
          <div class="stat-value">${attempts.length}</div>
          <div class="text-xs text-muted">Pengiriman kuis terakhir</div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h2>Hasil Kuis Terbaru</h2>
          <a href="./progress.html" class="btn btn-secondary btn-sm">Lihat Semua Progres</a>
        </div>
        ${
          attempts.length === 0
            ? renderEmptyState(
                'Belum ada aktivitas kuis',
                'Hasil kuis siswa akan muncul di sini setelah siswa mulai mengerjakan kuis.'
              )
            : `
          <div class="table-wrap" style="border: 0;">
            <table class="table">
              <thead>
                <tr>
                  <th>Siswa</th>
                  <th>Kuis</th>
                  <th>Nilai</th>
                  <th>Status</th>
                  <th>Waktu</th>
                </tr>
              </thead>
              <tbody>
                ${attempts
                  .map((att) => {
                    const student = Array.isArray(att.profiles) ? att.profiles[0] : att.profiles;
                    const quiz = Array.isArray(att.quizzes) ? att.quizzes[0] : att.quizzes;
                    return `
                      <tr>
                        <td>
                          <div><strong>${escapeHtml(student?.full_name || '-')}</strong></div>
                          <div class="text-xs text-muted font-mono">${escapeHtml(student?.username || '')}</div>
                        </td>
                        <td>${escapeHtml(quiz?.title || '-')}</td>
                        <td><strong>${att.score}</strong></td>
                        <td>
                          ${
                            att.passed
                              ? '<span class="badge badge-success">Lulus</span>'
                              : '<span class="badge badge-warning">Belum Lulus</span>'
                          }
                        </td>
                        <td class="text-secondary text-sm">${escapeHtml(formatDateTime(att.submitted_at))}</td>
                      </tr>
                    `;
                  })
                  .join('')}
              </tbody>
            </table>
          </div>
        `
        }
      </div>
    `;
  } catch (err) {
    alertEl.innerHTML = renderAlert(err?.message || 'Gagal memuat data dashboard.', 'error');
    contentEl.innerHTML = '';
  }
}

init();
