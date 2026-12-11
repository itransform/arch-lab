// ArchLab — 系统架构设计师备考工作台
// Copyright (c) 2026 lutao. All rights reserved.
/**
 * 软著鉴别材料生成脚本（零依赖，Node >= 22）。
 *
 * 按《计算机软件著作权登记办法》鉴别材料通行要求生成文本：
 * - 源程序鉴别材料：源代码前 30 页 + 后 30 页，每页 50 行；
 *   总页数不足 60 页时提交全部。
 * - 文档鉴别材料：用户手册（docs/manual.md）同样分页规则。
 *
 * 用法：
 *   node scripts/soft-copyright-materials.mjs --check        只统计，不写文件
 *   node scripts/soft-copyright-materials.mjs --out <目录>   生成材料到指定目录
 *   可选：--root <仓库根>（默认脚本所在仓库根）
 *         --lines-per-page <n>（默认 50） --pages <n>（默认 30，指单侧页数）
 *
 * 收集范围（源程序）：src/、web/src/、web/index.html、scripts/、
 * vite.config.ts、vitest.config.ts 下的 .ts/.tsx/.css/.html/.mjs 文件。
 * 不含 node_modules、构建产物、测试、内容数据（content/*.json 为数据，
 * 非源程序）与第三方组件源码。文件按路径字典序拼接，每文件前加一行
 * 文件路径标记（计入行数），页与页之间加分页标记行（不计入每页行数）。
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SOURCE_DIRS = ['src', 'web/src', 'scripts'];
const SOURCE_FILES = ['web/index.html', 'vite.config.ts', 'vitest.config.ts'];
const SOURCE_EXTS = new Set(['.ts', '.tsx', '.css', '.html', '.mjs']);
const SKIP_DIRS = new Set(['node_modules', 'dist', 'dist-web', '.git']);

export function collectSourceFiles(root) {
  const found = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) walk(join(dir, entry.name));
      } else if (entry.isFile()) {
        const dot = entry.name.lastIndexOf('.');
        if (dot >= 0 && SOURCE_EXTS.has(entry.name.slice(dot))) found.push(join(dir, entry.name));
      }
    }
  };
  for (const dir of SOURCE_DIRS) {
    const abs = join(root, dir);
    if (existsSync(abs)) walk(abs);
  }
  for (const file of SOURCE_FILES) {
    const abs = join(root, file);
    if (existsSync(abs) && statSync(abs).isFile()) found.push(abs);
  }
  return found
    .map((abs) => relative(root, abs).split('\\').join('/'))
    .sort();
}

/** 把文本拆成行：统一换行，去掉末尾空行产生的伪行。 */
export function splitLines(text) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

/** 源文件拼接为带文件路径标记的行流。 */
export function buildSourceLines(root, files) {
  const lines = [];
  for (const file of files) {
    lines.push(`// ===== 文件: ${file} =====`);
    lines.push(...splitLines(readFileSync(join(root, file), 'utf8')));
  }
  return lines;
}

/**
 * 分页并按「前 N 页 + 后 N 页」截取。
 * 返回 { totalLines, totalPages, submittedPages, text }；
 * text 中每页前有「----- 第 X 页 -----」标记行（不计入每页行数），
 * 中间省略时插入省略说明行。页码为原文连续页码，便于核对位置。
 */
export function paginate(lines, { linesPerPage = 50, pagesPerSide = 30 } = {}) {
  const totalLines = lines.length;
  const totalPages = Math.ceil(totalLines / linesPerPage);
  const pageIndexes = [];
  if (totalPages <= pagesPerSide * 2) {
    for (let i = 0; i < totalPages; i++) pageIndexes.push(i);
  } else {
    for (let i = 0; i < pagesPerSide; i++) pageIndexes.push(i);
    for (let i = totalPages - pagesPerSide; i < totalPages; i++) pageIndexes.push(i);
  }
  const out = [];
  let prev = -1;
  for (const idx of pageIndexes) {
    if (prev >= 0 && idx > prev + 1) {
      out.push(`----- 中间省略第 ${prev + 2}–${idx} 页（共 ${idx - prev - 1} 页）-----`);
    }
    out.push(`----- 第 ${idx + 1} 页 -----`);
    out.push(...lines.slice(idx * linesPerPage, (idx + 1) * linesPerPage));
    prev = idx;
  }
  return {
    totalLines,
    totalPages,
    submittedPages: pageIndexes.length,
    text: out.join('\n') + '\n',
  };
}

function parseArgs(argv) {
  const opts = { check: false, out: null, root: null, linesPerPage: 50, pagesPerSide: 30 };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--check') opts.check = true;
    else if (arg === '--out') opts.out = argv[++i];
    else if (arg === '--root') opts.root = argv[++i];
    else if (arg === '--lines-per-page') opts.linesPerPage = Number(argv[++i]);
    else if (arg === '--pages') opts.pagesPerSide = Number(argv[++i]);
    else throw new Error(`未知参数: ${arg}`);
  }
  if (!Number.isInteger(opts.linesPerPage) || opts.linesPerPage <= 0) {
    throw new Error('--lines-per-page 必须是正整数');
  }
  if (!Number.isInteger(opts.pagesPerSide) || opts.pagesPerSide <= 0) {
    throw new Error('--pages 必须是正整数');
  }
  return opts;
}

export function generate(root, opts) {
  const files = collectSourceFiles(root);
  const source = paginate(buildSourceLines(root, files), opts);
  const manualPath = join(root, 'docs/manual.md');
  const document = existsSync(manualPath)
    ? paginate(splitLines(readFileSync(manualPath, 'utf8')), opts)
    : null;
  return { files, source, document };
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const root = resolve(opts.root ?? join(dirname(fileURLToPath(import.meta.url)), '..'));
  const { files, source, document } = generate(root, opts);
  const summary = {
    generatedAt: new Date().toISOString(),
    linesPerPage: opts.linesPerPage,
    pagesPerSide: opts.pagesPerSide,
    sourceFiles: files,
    source: {
      fileCount: files.length,
      totalLines: source.totalLines,
      totalPages: source.totalPages,
      submittedPages: source.submittedPages,
      rule: source.totalPages <= opts.pagesPerSide * 2 ? '不足60页全量提交' : '前30页+后30页',
    },
    document: document
      ? {
          file: 'docs/manual.md',
          totalLines: document.totalLines,
          totalPages: document.totalPages,
          submittedPages: document.submittedPages,
          rule: document.totalPages <= opts.pagesPerSide * 2 ? '不足60页全量提交' : '前30页+后30页',
        }
      : null,
  };
  console.log(
    `源程序: ${files.length} 个文件, ${source.totalLines} 行, 共 ${source.totalPages} 页` +
      `（每页 ${opts.linesPerPage} 行）, 应提交 ${source.submittedPages} 页（${summary.source.rule}）`,
  );
  if (document) {
    console.log(
      `文档(手册): ${document.totalLines} 行, 共 ${document.totalPages} 页, ` +
        `应提交 ${document.submittedPages} 页（${summary.document.rule}）`,
    );
  }
  if (opts.check) {
    console.log('--check 模式: 仅统计，未写出任何文件。');
    return;
  }
  const outDir = resolve(opts.out ?? join(root, 'soft-copyright-materials'));
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'source-program.txt'), source.text, 'utf8');
  if (document) writeFileSync(join(outDir, 'document.txt'), document.text, 'utf8');
  writeFileSync(join(outDir, 'summary.json'), JSON.stringify(summary, null, 2) + '\n', 'utf8');
  console.log(`已生成: ${join(outDir, 'source-program.txt')}`);
  if (document) console.log(`已生成: ${join(outDir, 'document.txt')}`);
  console.log(`已生成: ${join(outDir, 'summary.json')}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (err) {
    console.error(`错误: ${err.message}`);
    process.exit(1);
  }
}
