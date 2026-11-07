// gateway barrel（自 lib/gateway.ts 收敛而来的纯 re-export 薄壳——storage 同款几何，行为零变化）：
// 消费者 '@/lib/gateway' 解析到本文件、零改动；含跨域内部 API 的模块用命名 re-export（KTD3：
// search-core 只放 4 个公共名、shared 只放 getSchemaReady，跨域内部 helper 不入公共面），
// 全公共模块用 export *；本文件零实现代码。
export { handleSearch, handleTestKey, handleGetProviderConfig, resolveInstance } from './search-core';

// 懒加载 memoized 的双版本 schema 启动护栏（实现在 lib/gateway/shared.ts，KTD3：shared 只放这一个公共名）。
export { getSchemaReady } from './shared';

// 聚合域：全部导出皆公共，barrel 用 export *（KTD3）。
export * from './aggregate';

// agent 桥接域：全部导出皆公共，barrel 用 export *（KTD3）。
export * from './agent-sources';

// key 与实体 CRUD + prefs 域：全部导出皆公共，barrel 用 export *（KTD3）。
export * from './entity-crud';

// cache 与 config-IO 域：全部导出皆公共（8 个 handler），barrel 用 export *（KTD3）。
export * from './cache-config-io';

// 下载文件名守卫子系统：triggerDownload 由 cache-config-io 域的导出/打包 handler 直接取用；
// installDownloadFilenameGuard 原样 re-export，background.ts 等消费方零改动。
export { installDownloadFilenameGuard } from '../download-filename-guard';
