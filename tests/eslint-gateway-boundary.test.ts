// gateway 域边界 lint 规则测试（R7 深层导入禁令 + R8 agent-sources 脱敏红线）。
//
// 锁住 eslint.config.mjs 里 gateway 守卫块的有效性，防未来改配置时静默失效：
//   - lib/gateway/ 域模块深层导入在页面与测试文件均报错（页面块重铺后禁令不丢失，
//     flat config 后块胜出，KTD5），静态与动态形态都钉住；
//   - 裸相对深层导入（'../../gateway/x' 等任意深度）与 storage 同款被拒，barrel
//     内部相对导入（'./search-core'）放行；
//   - barrel 导入放行；
//   - lib/gateway/agent-sources.ts 导入 lib/storage 明文 key 面符号报错（R8 持久
//     守卫的回归钉，'@/lib/storage' 别名与 '../storage' 裸相对双形式），且该守卫块
//     重铺 storage + gateway barrel-only 模式与动态导入选择器（含页面块专属的
//     storage barrel 动态禁令），不丢失全仓既有禁令；
//   - 真实源码树（lib/ entrypoints/ components/）不存在压制边界规则的
//     eslint-disable 指令——守卫永远在线，不可被行内注释关掉。

import { ESLint } from 'eslint';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { KEY_FACE_SYMBOLS } from '../eslint.config.mjs';

// 仓库测试一律以仓库根为 cwd 跑（npm test / npx vitest run），eslint.config.mjs 在根下解析。
const eslint = new ESLint({ overrideConfigFile: 'eslint.config.mjs' });

// 全量并行负载下首次 lintText 要付 ESLint 配置 + 插件加载成本（实测 >5s 默认用例超时），
// 先热身把一次性成本移出用例计时（ESLint 实例会缓存已加载配置）。
beforeAll(async () => {
  await eslint.lintText('', { filePath: 'components/__probe.tsx' });
}, 60_000);

/** 只跑本测试关心的两条规则，滤掉 no-unused-vars 等探针源码噪音。 */
async function lintBoundaryRules(filePath: string, code: string): Promise<string[]> {
  const results = await eslint.lintText(code, { filePath });
  return results[0]!.messages
    .filter((m) => m.ruleId === 'no-restricted-imports' || m.ruleId === 'no-restricted-syntax')
    .map((m) => `${m.ruleId}: ${m.message}`);
}

/** 递归收集目录下全部 .ts/.tsx 源文件（纯 fs 遍历，不 lint，跳过依赖与构建产物目录）。 */
function collectTsFiles(rootDir: string): string[] {
  const files: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === '.output' || entry.name === '.wxt') continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(?:ts|tsx)$/.test(entry.name)) files.push(full);
    }
  };
  walk(rootDir);
  return files;
}

describe('gateway 域边界（深层导入禁令 + agent-sources R8 红线 lint 强制）', () => {
  it('页面侧深层导入 lib/gateway/ 子模块报 no-restricted-imports（页面块重铺后禁令不丢失）', async () => {
    const messages = await lintBoundaryRules('components/__probe.tsx', "import { runProviderSearch } from '@/lib/gateway/search-core';");
    expect(messages.some((m) => m.startsWith('no-restricted-imports:') && m.includes('barrel'))).toBe(true);
  });

  it('页面侧动态深层导入 lib/gateway/ 子模块同样报 no-restricted-syntax（钉住页面块重铺 gateway 动态选择器）', async () => {
    const messages = await lintBoundaryRules('components/__probe.tsx', "const m = await import('@/lib/gateway/search-core');");
    expect(messages.some((m) => m.startsWith('no-restricted-syntax:') && m.includes('barrel'))).toBe(true);
  });

  it('测试文件深层导入同样报错（repo-wide 块覆盖 tests/，静态与动态形态）', async () => {
    const messages = await lintBoundaryRules('tests/__probe.test.ts', "import { getSchemaReady } from '@/lib/gateway/shared';");
    expect(messages.some((m) => m.startsWith('no-restricted-imports:') && m.includes('barrel'))).toBe(true);
    const dynamic = await lintBoundaryRules('tests/__probe.test.ts', "const m = await import('@/lib/gateway/shared');");
    expect(dynamic.some((m) => m.startsWith('no-restricted-syntax:') && m.includes('barrel'))).toBe(true);
  });

  it('裸相对深层导入（../../gateway/x 及更深）报错，barrel 内部相对导入放行', async () => {
    // 深度 2：lib/engines/extractors/ → '../../gateway/<mod>'（R7 时点逃逸口，探钉锁定）。
    const depth2 = await lintBoundaryRules('lib/engines/extractors/probe.ts', "import { handleSearch } from '../../gateway/search-core';");
    expect(depth2.some((m) => m.startsWith('no-restricted-imports:') && m.includes('barrel'))).toBe(true);
    // 深度 3：同一禁令对更深目录继续成立。
    const depth3 = await lintBoundaryRules('lib/engines/extractors/inner/probe.ts', "import { handleSearch } from '../../../gateway/search-core';");
    expect(depth3.some((m) => m.startsWith('no-restricted-imports:') && m.includes('barrel'))).toBe(true);
    // storage 同款补丁：裸相对深层导入 storage 子模块同样被拒。
    const storageDepth2 = await lintBoundaryRules('lib/engines/extractors/probe.ts', "import { getKey } from '../../storage/provider-keys-store';");
    expect(storageDepth2.some((m) => m.startsWith('no-restricted-imports:') && m.includes('barrel'))).toBe(true);
    // barrel 内部相对导入不带 gateway/ 前缀（index.ts 几何，KTD5/R1），必须保持放行。
    const barrelInternal = await lintBoundaryRules('lib/gateway/index.ts', "export { handleSearch } from './search-core';");
    expect(barrelInternal).toEqual([]);
  });

  it('barrel 导入放行', async () => {
    const messages = await lintBoundaryRules('components/__probe.tsx', "import { handleSearch, installDownloadFilenameGuard } from '@/lib/gateway';");
    expect(messages).toEqual([]);
  });

  it('agent-sources 域文件导入明文 key 面符号报错（R8 回归钉）且守卫块重铺既有禁令', async () => {
    // R8 红线：key 面符号清单与 STORAGE_PAGE_REDLINE_PATTERNS 同源（eslint.config.mjs
    // 的 KEY_FACE_SYMBOLS 单源展开），经别名 '@/lib/storage' 导入任意一个都被拒。
    for (const symbol of KEY_FACE_SYMBOLS) {
      const messages = await lintBoundaryRules('lib/gateway/agent-sources.ts', `import { ${symbol} } from '@/lib/storage';`);
      expect(messages.some((m) => m.startsWith('no-restricted-imports:') && m.includes('R8')), symbol).toBe(true);
    }
    // 脱敏 API 不在红线清单内，放行。
    const desensitized = await lintBoundaryRules('lib/gateway/agent-sources.ts', "import { getProviderConfigSnapshot } from '@/lib/storage';");
    expect(desensitized).toEqual([]);
    // 守卫块重铺 storage barrel-only 模式：storage 深层导入仍被拒。
    const storageDeep = await lintBoundaryRules('lib/gateway/agent-sources.ts', "import { getKey } from '@/lib/storage/provider-keys-store';");
    expect(storageDeep.some((m) => m.startsWith('no-restricted-imports:') && m.includes('barrel'))).toBe(true);
    // 守卫块重铺 gateway barrel-only 模式：gateway 自身深层导入同样被拒（域内相对
    // 导入 './shared' 不带 gateway/ 前缀，不受影响）。
    const gatewayDeep = await lintBoundaryRules('lib/gateway/agent-sources.ts', "import { errorMessage } from '@/lib/gateway/shared';");
    expect(gatewayDeep.some((m) => m.startsWith('no-restricted-imports:') && m.includes('barrel'))).toBe(true);
    // 守卫块重铺动态导入选择器：动态 import 深层导入仍被拒。
    const dynamic = await lintBoundaryRules('lib/gateway/agent-sources.ts', "const m = await import('@/lib/gateway/shared');");
    expect(dynamic.some((m) => m.startsWith('no-restricted-syntax:') && m.includes('barrel'))).toBe(true);
    // 守卫块重铺页面块专属的 storage barrel 动态禁令：动态 import barrel 本身
    // （不换符号、只换形态绕过静态红线）在 agent-sources 同样被拒。
    const dynamicBarrel = await lintBoundaryRules('lib/gateway/agent-sources.ts', "const m = await import('@/lib/storage'); m.getRerankConfig();");
    expect(dynamicBarrel.some((m) => m.startsWith('no-restricted-syntax:') && m.includes('明文 key 面'))).toBe(true);
  });

  it('agent-sources 裸相对 barrel 形式导入 key 面符号同样报错（相对形式回归钉）', async () => {
    // R8 regex 拓宽前的逃逸口：'../storage'（gateway 域文件导入兄弟 lib 模块的惯例形态）
    // 不含 lib/ 段，旧 regex '^(@\\/|\\.\\.?\\/)*lib\\/storage$' 匹配不到——历史上
    // agent-sources.ts 恰以此形态导入 getRerankConfig 供 agent 清单 eligibility 而守卫静默。
    // 脱敏重构（eligibility 的 rerank 维度以布尔经 aggregate.ts 的
    // isRerankConfiguredForEligibility 进入）后，相对形式一并钉死。
    const relative = await lintBoundaryRules('lib/gateway/agent-sources.ts', "import { getKey } from '../storage';");
    expect(relative.some((m) => m.startsWith('no-restricted-imports:') && m.includes('R8'))).toBe(true);
    // 脱敏 helper 经域内相对导入 './aggregate'（无 storage/gateway 深层段），必须保持放行。
    const inDomain = await lintBoundaryRules('lib/gateway/agent-sources.ts', "import { isRerankConfiguredForEligibility } from './aggregate';");
    expect(inDomain).toEqual([]);
  });

  it('真实源码树不存在压制边界规则的 eslint-disable 指令（守卫不可被行内注释关掉）', () => {
    const violations: string[] = [];
    for (const dir of ['lib', 'entrypoints', 'components']) {
      for (const file of collectTsFiles(dir)) {
        const lines = readFileSync(file, 'utf8').split(/\r?\n/);
        lines.forEach((line, index) => {
          // 覆盖 eslint-disable / eslint-disable-next-line / eslint-disable-line
          // 三种形态（规则名与指令同行为标准用法）。
          if (line.includes('eslint-disable') && /no-restricted-(?:imports|syntax)/.test(line)) {
            violations.push(`${file}:${index + 1}`);
          }
        });
      }
    }
    expect(violations).toEqual([]);
  });
});
