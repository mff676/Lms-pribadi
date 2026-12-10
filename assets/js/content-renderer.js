import { t } from './i18n.js';
import { escapeHtml } from './utils.js';

const GML_KEYWORDS = new Set([
  'if', 'else', 'for', 'while', 'do', 'repeat', 'switch', 'case', 'default',
  'break', 'continue', 'var', 'globalvar', 'exit', 'return', 'with',
  'true', 'false', 'noone', 'self', 'other', 'all', 'and', 'or', 'not', 'mod', 'div',
]);

const GML_FUNCTIONS = new Set([
  'point_direction', 'point_distance', 'collision_line', 'collision_circle',
  'collision_rectangle', 'place_meeting', 'instance_place', 'instance_exists',
  'instance_number', 'instance_create_layer', 'instance_create_depth', 'instance_destroy',
  'clamp', 'irandom', 'irandom_range', 'random', 'random_range', 'abs', 'sign',
  'draw_self', 'draw_sprite', 'draw_sprite_ext', 'draw_healthbar', 'draw_set_alpha',
  'draw_set_color', 'draw_set_font', 'draw_set_halign', 'draw_set_valign',
  'draw_text', 'draw_text_transformed', 'draw_roundrect_ext',
  'display_get_gui_width', 'display_get_gui_height', 'mp_potential_step_object',
  'room_goto', 'room_goto_next', 'room_restart', 'audio_play_sound', 'audio_is_playing',
  'effect_create_above', 'keyboard_check', 'keyboard_check_pressed',
  'mouse_check_button', 'mouse_check_button_pressed', 'string',
  'lengthdir_x', 'lengthdir_y', 'show_debug_message',
]);

const GML_VARIABLES = new Set([
  'x', 'y', 'xprevious', 'yprevious', 'xstart', 'ystart',
  'speed', 'hspeed', 'vspeed', 'direction',
  'image_angle', 'image_alpha', 'image_blend', 'image_index', 'image_speed',
  'image_xscale', 'image_yscale', 'sprite_index', 'visible', 'solid',
  'score', 'lives', 'health', 'alarm', 'room', 'mouse_x', 'mouse_y',
  'c_white', 'c_black', 'c_red', 'c_yellow', 'c_orange', 'c_green', 'c_blue',
  'fa_left', 'fa_center', 'fa_middle', 'fa_top', 'ef_explosion',
]);

const GML_TOKEN_REGEX =
  /\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|\$[0-9a-fA-F]+\b|\b\d+(?:\.\d+)?\b|\b[a-zA-Z_][a-zA-Z0-9_]*\b/g;

/**
 * Lightweight single-pass Vanilla JS syntax highlighter for GML code.
 * Escapes all HTML safely before wrapping tokens.
 */
export function highlightGml(code) {
  const src = String(code ?? '');
  let result = '';
  let lastIndex = 0;

  for (const match of src.matchAll(GML_TOKEN_REGEX)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      result += escapeHtml(src.slice(lastIndex, idx));
    }

    const token = match[0];
    const safeToken = escapeHtml(token);

    if (token.startsWith('//') || token.startsWith('/*')) {
      result += `<span class="gml-comment">${safeToken}</span>`;
    } else if (token.startsWith('"')) {
      result += `<span class="gml-string">${safeToken}</span>`;
    } else if (token.startsWith('$') || /^\d/.test(token)) {
      result += `<span class="gml-number">${safeToken}</span>`;
    } else if (GML_KEYWORDS.has(token)) {
      result += `<span class="gml-keyword">${safeToken}</span>`;
    } else if (GML_FUNCTIONS.has(token)) {
      result += `<span class="gml-function">${safeToken}</span>`;
    } else if (GML_VARIABLES.has(token)) {
      result += `<span class="gml-variable">${safeToken}</span>`;
    } else {
      result += safeToken;
    }

    lastIndex = idx + token.length;
  }

  if (lastIndex < src.length) {
    result += escapeHtml(src.slice(lastIndex));
  }

  return result;
}

/**
 * Format inline markdown (**bold**, `code`, [[keycap]]) safely without raw HTML.
 */
export function formatInlineRichText(rawLine) {
  const parts = String(rawLine ?? '').split(/(`[^`]+`)/g);
  return parts
    .map((part) => {
      if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
        return `<code>${escapeHtml(part.slice(1, -1))}</code>`;
      }
      return escapeHtml(part)
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/\[\[([^\]]+)\]\]/g, (_, key) => `<kbd class="keycap">${key.trim()}</kbd>`);
    })
    .join('');
}

function isTableRow(line) {
  const trimmed = line.trim();
  return trimmed.startsWith('|') && trimmed.endsWith('|') && trimmed.length >= 3;
}

function isTableSeparator(line) {
  if (!isTableRow(line)) return false;
  const cells = splitTableCells(line);
  return cells.length > 0 && cells.every((c) => /^:?-{3,}:?$/.test(c));
}

function splitTableCells(line) {
  const trimmed = line.trim().slice(1, -1);
  return trimmed.split('|').map((cell) => cell.trim());
}

function renderBasicLines(lines) {
  const htmlParts = [];
  let listItems = [];
  let idx = 0;

  const flushList = () => {
    if (listItems.length > 0) {
      htmlParts.push(`<ul>${listItems.join('')}</ul>`);
      listItems = [];
    }
  };

  while (idx < lines.length) {
    const rawLine = lines[idx];
    const line = rawLine.trim();

    if (!line) {
      flushList();
      idx += 1;
      continue;
    }

    // Markdown Table: header row + separator row
    if (isTableRow(line) && idx + 1 < lines.length && isTableSeparator(lines[idx + 1])) {
      flushList();
      const headers = splitTableCells(line);
      idx += 2;
      const bodyRows = [];
      while (idx < lines.length && isTableRow(lines[idx])) {
        bodyRows.push(splitTableCells(lines[idx]));
        idx += 1;
      }

      htmlParts.push(`
        <div class="lesson-table-wrap">
          <table class="lesson-table">
            <thead>
              <tr>${headers.map((h) => `<th>${formatInlineRichText(h)}</th>`).join('')}</tr>
            </thead>
            <tbody>
              ${bodyRows
                .map(
                  (row) =>
                    `<tr>${headers
                      .map((_, colIdx) => `<td>${formatInlineRichText(row[colIdx] ?? '')}</td>`)
                      .join('')}</tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
      `);
      continue;
    }

    if (line.startsWith('### ')) {
      flushList();
      htmlParts.push(`<h4>${formatInlineRichText(line.slice(4))}</h4>`);
    } else if (line.startsWith('## ')) {
      flushList();
      htmlParts.push(`<h3>${formatInlineRichText(line.slice(3))}</h3>`);
    } else if (line.startsWith('- ') || line.startsWith('* ')) {
      listItems.push(`<li>${formatInlineRichText(line.slice(2))}</li>`);
    } else {
      flushList();
      htmlParts.push(`<p>${formatInlineRichText(line)}</p>`);
    }

    idx += 1;
  }

  flushList();
  return htmlParts.join('');
}

function renderVocabBlock(innerLines, basePath) {
  let term = '';
  const descLines = [];
  let inDesc = false;

  for (const raw of innerLines) {
    const line = raw.trim();
    if (!line) continue;
    if (/^term\s*:/i.test(line)) {
      term = line.replace(/^term\s*:/i, '').trim();
      inDesc = false;
    } else if (/^desc\s*:/i.test(line)) {
      descLines.push(line.replace(/^desc\s*:/i, '').trim());
      inDesc = true;
    } else if (inDesc) {
      descLines.push(line);
    }
  }

  const cleanBase = String(basePath ?? '../..').replace(/\/$/, '');
  const descText = descLines.join(' ').trim();

  return `
    <div class="vocab-card">
      <img class="vocab-mascot" src="${escapeHtml(cleanBase)}/assets/images/gamemaker-bot.svg" alt="GameMaker Bot" />
      <div class="vocab-body">
        <span class="vocab-badge">${escapeHtml(t('renderer.vocabBadge'))}</span>
        <div class="vocab-term">${escapeHtml((term || t('renderer.vocabDefaultTerm')).toUpperCase())}</div>
        <p class="vocab-desc">${formatInlineRichText(descText)}</p>
      </div>
    </div>
  `;
}

function renderGmlBlock(innerLines, allowCopy) {
  const codeLines = [];
  const explainLines = [];
  let state = 'before_code';

  for (const raw of innerLines) {
    const trimmed = raw.trim();
    if (state === 'before_code') {
      if (trimmed.startsWith('```')) {
        state = 'in_code';
      } else if (trimmed === '@explain') {
        state = 'in_explain';
      }
      continue;
    }

    if (state === 'in_code') {
      if (trimmed.startsWith('```')) {
        state = 'after_code';
      } else {
        codeLines.push(raw);
      }
      continue;
    }

    if (state === 'after_code') {
      if (trimmed === '@explain') {
        state = 'in_explain';
      }
      continue;
    }

    if (state === 'in_explain') {
      explainLines.push(raw);
    }
  }

  return renderGmlCardHtml(codeLines.join('\n').trim(), explainLines, allowCopy);
}

function renderGmlCardHtml(code, explainLines, allowCopy) {
  const antiCopyAttrs = allowCopy ? '' : 'data-anti-copy="true"';
  const badgeHtml = allowCopy
    ? `<span class="gml-badge-copy">${escapeHtml(t('renderer.teacherPreviewBadge'))}</span>`
    : '';

  const explainHtml =
    explainLines && explainLines.some((l) => l.trim().length > 0)
      ? renderBasicLines(explainLines)
      : `<p class="text-muted text-sm">${escapeHtml(t('renderer.gmlExplainEmpty'))}</p>`;

  return `
    <div class="gml-card ${allowCopy ? '' : 'gml-anti-copy'}" ${antiCopyAttrs}>
      <div class="gml-card-header">
        <span class="gml-card-lang">${escapeHtml(t('renderer.gmlLang'))}</span>
        ${badgeHtml}
      </div>
      <pre class="gml-pre"><code class="gml-code">${highlightGml(code)}</code></pre>
      ${
        explainLines !== null
          ? `<div class="gml-explain-panel">
              <div class="gml-explain-title">${escapeHtml(t('renderer.gmlExplainTitle'))}</div>
              <div class="gml-explain-body">${explainHtml}</div>
            </div>`
          : ''
      }
    </div>
  `;
}

function renderCalloutBlock(kind, innerLines) {
  const defaults = {
    mission: t('renderer.callout.mission'),
    tip: t('renderer.callout.tip'),
    warning: t('renderer.callout.warning'),
  };

  let title = defaults[kind] || t('renderer.callout.default');
  const bodyLines = [];

  for (const raw of innerLines) {
    const trimmed = raw.trim();
    if (bodyLines.length === 0 && /^title\s*:/i.test(trimmed)) {
      const custom = trimmed.replace(/^title\s*:/i, '').trim();
      if (custom) title = custom;
    } else {
      bodyLines.push(raw);
    }
  }

  return `
    <div class="callout-box callout-${escapeHtml(kind)}">
      <div class="callout-title">${escapeHtml(title)}</div>
      <div class="callout-body">${renderBasicLines(bodyLines)}</div>
    </div>
  `;
}

/**
 * Inspect :::gml blocks in markdown text and return indexes of blocks missing @explain text.
 */
export function findEmptyGmlExplanations(rawText) {
  const lines = String(rawText ?? '').replace(/\r\n/g, '\n').split('\n');
  const missing = [];
  let gmlCount = 0;
  let i = 0;

  while (i < lines.length) {
    if (lines[i].trim() === ':::gml') {
      gmlCount += 1;
      i += 1;
      let inExplain = false;
      let hasExplainContent = false;
      while (i < lines.length && lines[i].trim() !== ':::') {
        const trimmed = lines[i].trim();
        if (trimmed === '@explain') {
          inExplain = true;
        } else if (inExplain && trimmed.length > 0) {
          hasExplainContent = true;
        }
        i += 1;
      }
      if (!hasExplainContent) {
        missing.push(gmlCount);
      }
    }
    i += 1;
  }

  return missing;
}

/**
 * Render v2 educational rich content safely (XSS-free).
 * Options:
 * - allowCopy (boolean, default false): disables copy/selection on code blocks for students
 * - basePath (string, default '../..'): path prefix to reach assets/images/gamemaker-bot.svg
 */
export function renderRichContent(rawText, options = {}) {
  const allowCopy = options.allowCopy === true;
  const basePath = options.basePath ?? '../..';

  const normalized = String(rawText ?? '').replace(/\r\n/g, '\n').trim();
  if (!normalized) {
    return `<p class="text-muted">${escapeHtml(t('renderer.emptyText'))}</p>`;
  }

  const lines = normalized.split('\n');
  const htmlBlocks = [];
  let plainBuffer = [];
  let i = 0;

  const flushPlain = () => {
    if (plainBuffer.length > 0) {
      const rendered = renderBasicLines(plainBuffer);
      if (rendered) htmlBlocks.push(rendered);
      plainBuffer = [];
    }
  };

  while (i < lines.length) {
    const trimmed = lines[i].trim();

    if (
      trimmed === ':::vocab' ||
      trimmed === ':::gml' ||
      trimmed === ':::mission' ||
      trimmed === ':::tip' ||
      trimmed === ':::warning'
    ) {
      flushPlain();
      const kind = trimmed.slice(3);
      i += 1;
      const inner = [];
      while (i < lines.length && lines[i].trim() !== ':::') {
        inner.push(lines[i]);
        i += 1;
      }

      if (kind === 'vocab') {
        htmlBlocks.push(renderVocabBlock(inner, basePath));
      } else if (kind === 'gml') {
        htmlBlocks.push(renderGmlBlock(inner, allowCopy));
      } else {
        htmlBlocks.push(renderCalloutBlock(kind, inner));
      }

      i += 1;
      continue;
    }

    // Standalone fenced code block (backwards compatible with v1 content)
    if (trimmed.startsWith('```')) {
      flushPlain();
      i += 1;
      const codeLines = [];
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      htmlBlocks.push(renderGmlCardHtml(codeLines.join('\n').trim(), null, allowCopy));
      i += 1;
      continue;
    }

    plainBuffer.push(lines[i]);
    i += 1;
  }

  flushPlain();
  return `<div class="rich-text lesson-rich-content">${htmlBlocks.join('')}</div>`;
}

/**
 * Attach DOM anti-copy event guards (copy, cut, contextmenu, dragstart) on all [data-anti-copy="true"] blocks.
 */
export function bindAntiCopyGuards(rootEl) {
  if (!rootEl) return;

  const targets = [];
  if (rootEl.matches?.('[data-anti-copy="true"]')) {
    targets.push(rootEl);
  }
  if (rootEl.querySelectorAll) {
    targets.push(...rootEl.querySelectorAll('[data-anti-copy="true"]'));
  }

  const blockedEvents = ['copy', 'cut', 'contextmenu', 'dragstart'];
  for (const el of targets) {
    if (el.dataset.antiCopyBound === 'true') continue;
    el.dataset.antiCopyBound = 'true';
    for (const evtName of blockedEvents) {
      el.addEventListener(evtName, (event) => {
        event.preventDefault();
      });
    }
  }
}
