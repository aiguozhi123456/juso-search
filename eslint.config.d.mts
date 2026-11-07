// eslint.config.mjs 的手写类型垫片：tsconfig 未开 allowJs，tests/*.ts 无法直接推断
// .mjs 模块的导出类型，故只承诺边界测试单源引用的具名导出 KEY_FACE_SYMBOLS（明文
// key 面红线符号清单，与 eslint.config.mjs 中的同名 const 同步维护——改清单时若只动
// 字符串值则此处无需跟着改）。default 导出（flat config 数组）由 ESLint 运行时自行
// 加载、不进 tsc 程序，这里仅给宽松占位类型。
export declare const KEY_FACE_SYMBOLS: readonly string[];

declare const config: readonly unknown[];
export default config;
