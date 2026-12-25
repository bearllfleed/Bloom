#!/usr/bin/env tsx
/**
 * 多语言资源静态检查脚本（接入 npm run check）：
 * 1. 校验 zh-Hans / zh-Hant / en 所有 namespace 的 key 集合 100% 对称；
 * 2. 校验每条文案的插值占位符 {{var}} 一致；
 * 3. 检查 zh-Hant 中疑似未繁化的高频大陆用词（告警提示）；
 * 4. 可选 --strict-hardcode：扫描业务源码中残留的裸中文 UI 字符串。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const resourcesDir = path.join(root, 'src/i18n/resources');

const LOCALES = ['zh-Hans', 'zh-Hant', 'en'] as const;
const SOURCE_LOCALE = 'zh-Hans';

type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

function flatten(obj: Record<string, JsonValue>, prefix = ''): Map<string, string | string[]> {
  const out = new Map<string, string | string[]>();
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string') {
      out.set(full, v);
    } else if (Array.isArray(v)) {
      if (v.every((item) => typeof item === 'string')) {
        out.set(full, v as string[]);
      } else {
        throw new Error(`Unsupported non-string array at key "${full}"`);
      }
    } else if (v !== null && typeof v === 'object') {
      for (const [ck, cv] of flatten(v as Record<string, JsonValue>, full)) {
        out.set(ck, cv);
      }
    } else {
      throw new Error(`Unsupported value type at key "${full}": ${typeof v}`);
    }
  }
  return out;
}

function extractPlaceholders(text: string): string[] {
  const matches = new Set<string>();
  const re = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    matches.add(m[1]);
  }
  return [...matches].sort();
}

const ALLOW_EMPTY_IN_EN = new Set(['stats.json:unitCount', 'stats.json:unitTimes']);

const TRADITIONAL_SUSPECTS: readonly [RegExp, string][] = [
  [/默认/, '默认 -> 預設'],
  [/设置/, '设置 -> 設定'],
  [/网络/, '网络 -> 網路'],
  [/信息/, '信息 -> 資訊'],
  [/相册/, '相册 -> 相簿'],
  [/屏幕/, '屏幕 -> 螢幕'],
  [/软件/, '软件 -> 軟體'],
  [/数据/, '数据 -> 資料'],
  [/点击/, '点击 -> 點擊'],
  [/支持/, '支持 -> 支援'],
  [/文件/, '文件 -> 檔案'],
  [/闹钟/, '闹钟 -> 鬧鐘'],
];

function checkResources(): { errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];

  const sourceDir = path.join(resourcesDir, SOURCE_LOCALE);
  const namespaces = fs
    .readdirSync(sourceDir)
    .filter((f) => f.endsWith('.json'))
    .sort();

  for (const locale of LOCALES) {
    const dir = path.join(resourcesDir, locale);
    if (!fs.existsSync(dir)) {
      errors.push(`Missing locale directory: ${locale}`);
      continue;
    }
    const files = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.json'))
      .sort();
    for (const f of namespaces) {
      if (!files.includes(f)) errors.push(`[${locale}] Missing namespace file: ${f}`);
    }
    for (const f of files) {
      if (!namespaces.includes(f)) errors.push(`[${locale}] Extra namespace file not in ${SOURCE_LOCALE}: ${f}`);
    }
  }

  for (const nsFile of namespaces) {
    const parsedByLocale = new Map<string, Map<string, string | string[]>>();
    for (const locale of LOCALES) {
      const filePath = path.join(resourcesDir, locale, nsFile);
      if (!fs.existsSync(filePath)) continue;
      try {
        const json = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Record<string, JsonValue>;
        parsedByLocale.set(locale, flatten(json));
      } catch (err) {
        errors.push(`[${locale}/${nsFile}] Parse failed: ${(err as Error).message}`);
      }
    }

    const base = parsedByLocale.get(SOURCE_LOCALE);
    if (!base) continue;

    for (const locale of LOCALES) {
      if (locale === SOURCE_LOCALE) continue;
      const target = parsedByLocale.get(locale);
      if (!target) continue;

      for (const [key, baseVal] of base.entries()) {
        if (!target.has(key)) {
          errors.push(`[${locale}/${nsFile}] Missing key: ${key}`);
          continue;
        }
        const targetVal = target.get(key)!;
        if (Array.isArray(baseVal) !== Array.isArray(targetVal)) {
          errors.push(`[${locale}/${nsFile}] Type mismatch at ${key} (array vs string)`);
          continue;
        }
        if (typeof baseVal === 'string' && typeof targetVal === 'string') {
          if (
            targetVal.trim().length === 0 &&
            baseVal.trim().length > 0 &&
            !(locale === 'en' && ALLOW_EMPTY_IN_EN.has(`${nsFile}:${key}`))
          ) {
            errors.push(`[${locale}/${nsFile}] Empty translation at ${key}`);
          }
          const basePh = extractPlaceholders(baseVal);
          const targetPh = extractPlaceholders(targetVal);
          if (basePh.join(',') !== targetPh.join(',')) {
            errors.push(
              `[${locale}/${nsFile}] Placeholder mismatch at ${key}: expected [${basePh.join(', ')}], got [${targetPh.join(', ')}]`,
            );
          }
          if (locale === 'zh-Hant') {
            for (const [re, hint] of TRADITIONAL_SUSPECTS) {
              if (re.test(targetVal)) {
                warnings.push(`[zh-Hant/${nsFile}] ${key}: 疑似未轉換用語 (${hint}) -> "${targetVal}"`);
              }
            }
          }
        }
      }

      for (const key of target.keys()) {
        if (!base.has(key)) {
          errors.push(`[${locale}/${nsFile}] Extra key not in ${SOURCE_LOCALE}: ${key}`);
        }
      }
    }
  }

  return { errors, warnings };
}

function scanHardcodedChinese(): string[] {
  const dirs = ['src/app', 'src/features', 'src/ui', 'src/domain', 'src/services'];
  const ignoreFiles = new Set([
    'src/domain/dazi/contract.ts', // V1 线协议固定枚举，UI 通过 displayAlias/displayTheme 翻译
    'src/domain/dazi/recoveryContract.ts', // 契约样例常量
  ]);
  const ignoreDirs = ['src/app/dev', 'src/ui/icons/generated'];
  const strRe = /(["'`])((?:\\.|(?!\1).)*[\u4e00-\u9fff](?:\\.|(?!\1).)*)\1/g;
  const ignoreLineRe =
    /\b(log|startupLog|perfLog|console)\.(info|warn|error|debug)\s*\(|throw\s+new\s+Error\(|nativeLabel:|DEFAULT_COUNT_UNITS|includes\('茶'\)|日芽备份_|自动快照_|导入前自动备份_|project\.unit\s*\|\|\s*'次'/;
  const findings: string[] = [];

  function walk(dirRel: string) {
    const abs = path.join(root, dirRel);
    if (!fs.existsSync(abs)) return;
    for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
      const rel = path.posix.join(dirRel, entry.name);
      if (entry.isDirectory()) {
        if (ignoreDirs.some((d) => rel === d || rel.startsWith(`${d}/`))) continue;
        walk(rel);
      } else if ((entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) && !ignoreFiles.has(rel)) {
        const lines = fs.readFileSync(path.join(root, rel), 'utf8').split('\n');
        let inBlock = false;
        lines.forEach((line, idx) => {
          let code = line;
          if (inBlock) {
            const end = code.indexOf('*/');
            if (end === -1) return;
            code = code.slice(end + 2);
            inBlock = false;
          }
          code = code.replace(/\/\*.*?\*\//g, '');
          const startBlock = code.indexOf('/*');
          if (startBlock !== -1) {
            code = code.slice(0, startBlock);
            inBlock = true;
          }
          code = code.replace(/\/\/.*$/, '');
          if (ignoreLineRe.test(code)) return;
          strRe.lastIndex = 0;
          const m = strRe.exec(code);
          if (m) {
            findings.push(`${rel}:${idx + 1}: ${m[0].slice(0, 60)}`);
          }
        });
      }
    }
  }

  for (const d of dirs) walk(d);
  return findings;
}

function main() {
  const strictHardcode = process.argv.includes('--strict-hardcode');
  const { errors, warnings } = checkResources();

  for (const w of warnings) {
    console.warn(`WARN  ${w}`);
  }
  for (const e of errors) {
    console.error(`ERROR ${e}`);
  }

  let hardcodeErrors: string[] = [];
  if (strictHardcode) {
    hardcodeErrors = scanHardcodedChinese();
    for (const f of hardcodeErrors) {
      console.error(`HARDCODE ${f}`);
    }
  }

  if (errors.length > 0 || hardcodeErrors.length > 0) {
    console.error(
      `i18n check failed: ${errors.length} resource error(s), ${hardcodeErrors.length} hardcoded CJK finding(s).`,
    );
    process.exit(1);
  }

  console.log(`i18n check passed (${LOCALES.join(', ')}${warnings.length ? `, ${warnings.length} warning(s)` : ''}).`);
}

main();
