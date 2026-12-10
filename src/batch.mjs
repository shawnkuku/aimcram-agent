/**
 * 多科目批量生成
 *
 * 输入一个目录，目录里的每个资料文件视为一个科目：
 *   一年级/语文.jsonl、一年级/数学.jsonl ……
 *
 * 每个文件独立走一遍单科目流水线，产出各自的 kshare-pack/v1 学习库包，
 * 互不影响；某个科目失败不会中断其它科目。
 */

import fs from 'node:fs';
import path from 'node:path';
import { AgentError, errorPayload } from './errors.mjs';
import { resolveConfig } from './config.mjs';
import { runPipeline } from './pipeline.mjs';
import { ensureDir, slugify } from './util.mjs';

/* 结构化题库：按原题直采（import） */
const IMPORT_EXTS = new Set(['.jsonl', '.ndjson', '.json', '.csv', '.tsv', '.xlsx', '.xlsm']);
/* 普通资料：按资料智能生成（sources） */
const DOC_EXTS = new Set([
  '.md', '.markdown', '.txt', '.text', '.html', '.htm',
  '.pdf', '.docx', '.png', '.jpg', '.jpeg', '.webp', '.bmp', '.gif'
]);
const SUPPORTED_EXTS = new Set([...IMPORT_EXTS, ...DOC_EXTS]);

const collator = new Intl.Collator('zh-Hans-CN', { numeric: true, sensitivity: 'base' });

export function isStructuredFile(file) {
  return IMPORT_EXTS.has(path.extname(String(file || '')).toLowerCase());
}

/** 列出目录下可作为科目的文件（不递归，忽略隐藏文件与临时文件）。 */
export function listSubjectFiles(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  return entries
    .filter(entry => entry.isFile())
    .filter(entry => !entry.name.startsWith('.'))
    .filter(entry => !/^(thumbs\.db|desktop\.ini)$/i.test(entry.name))
    .filter(entry => SUPPORTED_EXTS.has(path.extname(entry.name).toLowerCase()))
    .map(entry => path.join(dir, entry.name))
    .sort((a, b) => collator.compare(path.basename(a), path.basename(b)));
}

/** 由文件名推导科目名与 slug；slug 冲突时追加序号保证唯一。 */
export function subjectInfo(file, used = new Set()) {
  const base = path.basename(file, path.extname(file)).trim();
  const name = base.replace(/_+/g, ' ').replace(/\s+/g, ' ').trim() || '未命名科目';
  const root = slugify(name, 'subject');
  let slug = root;
  let n = 2;
  while (used.has(slug)) {
    slug = `${root}-${n}`;
    n += 1;
  }
  used.add(slug);
  return { name, slug };
}

function modeForItem(explicitMode, file) {
  if (explicitMode && explicitMode !== 'auto') return explicitMode;
  return isStructuredFile(file) ? 'import' : 'sources';
}

function scopedReporter(base, item, total) {
  const map = (percent) => {
    const pct = Math.max(0, Math.min(100, Number(percent) || 0));
    if (!total) return pct;
    return Math.round(((item.index - 1 + pct / 100) / total) * 100);
  };
  return {
    stage(stage, percent, message, detail) {
      base.emit({
        stage,
        percent: map(percent),
        message,
        detail,
        subject: item.name,
        item: item.index
      });
    },
    warn(message) {
      base.warn(`[${item.name}] ${message}`);
    },
    info() { /* 批量模式下不输出单项正文 */ },
    error(err) { base.error(err); }
  };
}

/**
 * 对一个目录执行多科目批量生成。
 *
 * @param {{
 *  dir: string, outDir?: string, mode?: string, mock?: boolean,
 *  perSection?: number, questionCount?: number, caseCount?: number,
 *  meta?: object, tags?: string[], force?: boolean,
 *  config?: object, reporter?: any, onEvent?: (ev: object) => void
 * }} opts
 */
export async function runBatch(opts = {}) {
  const rawDir = String(opts.dir || '').trim();
  if (!rawDir) {
    throw new AgentError('LA012', 'batch 需要指定科目目录', {
      hint: '用法：node cli.mjs batch <目录>，目录下每个文件视为一个科目'
    });
  }
  const dir = path.resolve(rawDir);
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    throw new AgentError('LA001', `科目目录不存在：${rawDir}`);
  }
  const files = listSubjectFiles(dir);
  if (!files.length) {
    throw new AgentError('LA001', `目录里没有可识别的科目文件：${rawDir}`, {
      hint: '支持 jsonl / json / csv / xlsx / pdf / docx / md / txt / html / 图片，每个文件作为一个科目'
    });
  }

  const config = resolveConfig({
    ...(opts.config || {}),
    outDir: opts.outDir || opts.config?.outDir,
    ...(opts.perSection != null ? { questionsPerSection: opts.perSection } : {})
  });
  const outDir = config.outDir;
  ensureDir(outDir);

  const version = String(opts.meta?.version || '1.0.0');
  const category = String(opts.meta?.category || '').trim();
  const extraTags = (opts.tags || []).map(t => String(t).trim()).filter(Boolean);
  const explicitMode = String(opts.mode || 'auto').trim().toLowerCase();
  if (!['auto', 'import', 'sources', 'combined'].includes(explicitMode)) {
    throw new AgentError('LA012', `batch 不支持模式：${opts.mode}`, {
      hint: '可选 auto / import / sources / combined'
    });
  }
  const emit = typeof opts.onEvent === 'function' ? opts.onEvent : () => {};

  const used = new Set();
  const items = files.map((file, i) => {
    const info = subjectInfo(file, used);
    const ext = path.extname(file).toLowerCase();
    return {
      index: i + 1,
      file,
      name: info.name,
      slug: info.slug,
      mode: modeForItem(explicitMode, file),
      structured: IMPORT_EXTS.has(ext),
      ok: false,
      counts: null,
      paths: null,
      error: null,
      result: null
    };
  });

  emit({
    type: 'batch',
    event: 'start',
    dir,
    total: items.length,
    items: items.map(it => ({
      index: it.index,
      file: it.file,
      name: it.name,
      slug: it.slug,
      mode: it.mode
    }))
  });

  for (const item of items) {
    emit({
      type: 'batch',
      event: 'item-start',
      index: item.index,
      name: item.name,
      slug: item.slug,
      mode: item.mode,
      total: items.length
    });
    const tags = Array.from(new Set([
      ...(category ? [category] : []),
      item.name,
      ...extraTags
    ])).filter(Boolean).slice(0, 12);
    try {
      const result = await runPipeline({
        topic: item.name,
        inputs: [item.file],
        mode: item.mode,
        config,
        reporter: opts.reporter ? scopedReporter(opts.reporter, item, items.length) : null,
        mock: Boolean(opts.mock),
        meta: {
          ...(opts.meta || {}),
          slug: item.slug,
          title: item.name,
          subject: item.name,
          category: category || opts.meta?.category || '',
          tags
        },
        outDir,
        force: Boolean(opts.force),
        questionCount: opts.questionCount || 0,
        caseCount: opts.caseCount || 0
      });
      item.ok = true;
      item.result = result;
      item.counts = result.stats || null;
      item.paths = result.paths || null;
    } catch (err) {
      const payload = errorPayload(err);
      item.ok = false;
      item.error = payload;
    }
    emit({
      type: 'batch',
      event: 'item-done',
      index: item.index,
      name: item.name,
      slug: item.slug,
      mode: item.mode,
      total: items.length,
      ok: item.ok,
      version,
      counts: item.counts,
      paths: item.paths,
      error: item.error
    });
  }

  const succeeded = items.filter(it => it.ok);
  const failed = items.filter(it => !it.ok);
  return {
    ok: succeeded.length > 0,
    batch: true,
    dir,
    outDir,
    total: items.length,
    succeeded: succeeded.length,
    failed: failed.length,
    version,
    items: items.map(it => ({
      index: it.index,
      file: it.file,
      name: it.name,
      slug: it.slug,
      mode: it.mode,
      ok: it.ok,
      version,
      counts: it.counts,
      paths: it.paths,
      error: it.error
    }))
  };
}
