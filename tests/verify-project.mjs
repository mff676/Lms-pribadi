import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { execSync } from 'node:child_process';

function walk(dir) {
  let out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out = out.concat(walk(full));
    else out.push(full);
  }
  return out;
}

// 1. Check syntax for all frontend JS files
const jsFiles = walk('assets/js').filter((f) => f.endsWith('.js'));
for (const file of jsFiles) {
  execSync(`node --check "${file}"`, { stdio: 'inherit' });
}
console.log(`JS syntax OK: ${jsFiles.length} files`);

// 2. Check all relative href/src references in HTML files resolve to real files
const htmlFiles = ['index.html', ...walk('pages').filter((f) => f.endsWith('.html'))];
const missing = [];

for (const htmlFile of htmlFiles) {
  const content = fs.readFileSync(htmlFile, 'utf8');
  const dir = path.dirname(htmlFile);
  for (const match of content.matchAll(/(?:href|src)="([^"]+)"/g)) {
    const ref = match[1];
    if (ref.startsWith('http://') || ref.startsWith('https://')) continue;
    const cleanRef = ref.split('?')[0];
    const resolved = path.resolve(dir, cleanRef);
    if (!fs.existsSync(resolved)) {
      missing.push({ htmlFile, ref });
    }
  }
}

if (missing.length > 0) {
  console.error('Missing relative paths:', missing);
  process.exit(1);
}
console.log(`HTML relative links OK: ${htmlFiles.length} pages`);

// 3. Verify no service_role key string or secret is leaked in frontend files
for (const file of [...jsFiles, ...htmlFiles]) {
  const content = fs.readFileSync(file, 'utf8');
  if (content.includes('SUPABASE_SERVICE_ROLE_KEY')) {
    console.error(`Security check failed: SUPABASE_SERVICE_ROLE_KEY referenced in ${file}`);
    process.exit(1);
  }
}
console.log('Frontend security scan OK');

// 4. Local HTTP server smoke test for all pages and assets
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
};

const server = http.createServer((req, res) => {
  const reqPath = (req.url || '/').split('?')[0];
  const rel = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
  const full = path.resolve('.', rel);
  if (!fs.existsSync(full) || fs.statSync(full).isDirectory()) {
    res.statusCode = 404;
    res.end('Not found');
    return;
  }
  res.setHeader('Content-Type', mime[path.extname(full)] || 'application/octet-stream');
  fs.createReadStream(full).pipe(res);
});

await new Promise((resolve, reject) => {
  server.listen(0, '127.0.0.1', async () => {
    try {
      const { port } = server.address();
      const routes = [
        '/',
        '/assets/css/tokens.css',
        '/assets/css/base.css',
        '/assets/css/layout.css',
        '/assets/css/components.css',
        '/assets/css/lesson-blocks.css',
        '/assets/images/logo.svg',
        '/assets/images/gamemaker-bot.svg',
        '/assets/js/login.js',
        '/pages/teacher/dashboard.html',
        '/pages/teacher/students.html',
        '/pages/teacher/courses.html',
        '/pages/teacher/course-editor.html',
        '/pages/teacher/progress.html',
        '/pages/student/dashboard.html',
        '/pages/student/course.html',
        '/pages/student/meeting.html',
        '/pages/student/account.html',
      ];
      for (const r of routes) {
        const resp = await fetch(`http://127.0.0.1:${port}${r}`);
        if (resp.status !== 200) {
          throw new Error(`HTTP ${resp.status} on ${r}`);
        }
      }
      console.log(`Local HTTP smoke test OK: ${routes.length} routes returned 200`);
      server.close(resolve);
    } catch (err) {
      server.close(() => reject(err));
    }
  });
});
