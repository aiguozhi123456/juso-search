// 横切叶子（自 lib/gateway.ts 整体移出，行为零变化）：
// getSchemaReady（懒加载 memoized 的双版本 schema 启动护栏）与 errorMessage（纯错误文案 helper），
// 供 gateway 域模块 intra-directory 取用；barrel 公共面只 re-export getSchemaReady（KTD3）。
import { ensureSchema } from '../schema';
import { ensureCacheSchema } from '../search-cache';

// 双版本 schema 启动护栏：handler 顶部 await getSchemaReady() 后才可读/写 storage。
// 稳态两 ensure 各读单键 === 当前 → 立即 return，整个 promise 在首个微任务内 resolve（近零开销）。
// 首装/升级窗口（一次性）：阻塞保证读到的数据是迁移后的最终态。
// handler 无需感知 config 域 vs 缓存域区别——两者都完成才算 ready。
// 失败兜底：.catch(() => {}) 吞掉 ensure 抛错——即使迁移函数异常，ready 仍 resolve，
// 不让单次迁移失败永久 brick 整个 worker 路由。迁移失败的影响由 ensure* 内部兜底处理
// （ensureCacheSchema 会清池重生；ensureSchema 的 diff 写失败则下次重试）。
// 懒加载 memoized：首次调用才触发 ensure（而非模块 import 即触发），避免测试 import gateway
// 时副作用运行。多次调用返回同一 promise。
let schemaReadyPromise: Promise<void> | null = null;
export function getSchemaReady(): Promise<void> {
  if (!schemaReadyPromise) {
    schemaReadyPromise = Promise.all([ensureSchema(), ensureCacheSchema()])
      .then(() => undefined)
      .catch(() => undefined);
  }
  return schemaReadyPromise;
}

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : 'unknown';
}
