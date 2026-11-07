// gateway 域边界 lint 规则测试（R7 深层导入禁令 + R8 agent-sources 脱敏红线）。
//
// 锁住 eslint.config.mjs 里 gateway 守卫块的有效性，防未来改配置时静默失效：
//   - lib/gateway/ 域模块深层导入在页面与测试文件均报错（页面块重铺后禁令不丢失，
//     flat config 后块胜出，KTD5）；
//   - barrel 导入放行；
//   - lib/gateway/agent-sources.ts 导入 lib/storage 明文 key 面符号报错（R8 持久
//     守卫的回归钉），且该守卫块重铺 storage + gateway barrel-only 模式与动态导入
//     选择器，不丢失全仓既有禁令。

import { ESLint } from 'eslint';
import { beforeAll, describe, expect, it } from 'vitest';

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

describe('gateway 域边界（深层导入禁令 + agent-sources R8 红线 lint 强制）', () => {
  it('页面侧深层导入 lib/gateway/ 子模块报 no-restricted-imports（页面块重铺后禁令不丢失）', async () => {
    const messages = await lintBoundaryRules('components/__probe.tsx', "import { runProviderSearch } from '@/lib/gateway/search-core';");
    expect(messages.some((m) => m.startsWith('no-restricted-imports:') && m.includes('barrel'))).toBe(true);
  });

  it('测试文件深层导入同样报错（repo-wide 块覆盖 tests/，静态与动态形态）', async () => {
    const messages = await lintBoundaryRules('tests/__probe.test.ts', "import { getSchemaReady } from '@/lib/gateway/shared';");
    expect(messages.some((m) => m.startsWith('no-restricted-imports:') && m.includes('barrel'))).toBe(true);
    const dynamic = await lintBoundaryRules('tests/__probe.test.ts', "const m = await import('@/lib/gateway/shared');");
    expect(dynamic.some((m) => m.startsWith('no-restricted-syntax:') && m.includes('barrel'))).toBe(true);
  });

  it('barrel 导入放行', async () => {
    const messages = await lintBoundaryRules('components/__probe.tsx', "import { handleSearch, installDownloadFilenameGuard } from '@/lib/gateway';");
    expect(messages).toEqual([]);
  });

  it('agent-sources 域文件导入明文 key 面符号报错（R8 回归钉）且守卫块重铺既有禁令', async () => {
    // R8 红线：key 面符号清单与 STORAGE_PAGE_REDLINE_PATTERNS 逐字一致，经别名
    // '@/lib/storage' 导入任意一个都被拒。
    const symbols = [
      'getKey',
      'setKey',
      'clearKey',
      'KEYS_KEY',
      'RERANK_CONFIG_KEY',
      'getRerankConfig',
      'setRerankConfig',
      'buildAggregateProjection',
    ];
    for (const symbol of symbols) {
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
  });
});
