// ===== 统一存储抽象（唯一来源，三平台共用）=====
// 固定优先级：KV（Cloudflare / EdgeOne）→ ESA Blob（binding）→ EdgeOne Blob（SDK）
// 不做成可配置项：优先级本身就是契约，避免环境变量膨胀与配置漂移。
//
// 为什么必须做接口校验（isKvLike / isBlobLike）：绑定可能被误配成「绑定名字符串」，
// 直接当对象用会得到 "xxx.get is not a function"。属性访问包 try 是为了防御异常 getter。

function hasMethod(obj, name) {
  try {
    return !!obj && typeof obj === 'object' && typeof obj[name] === 'function';
  } catch (e) {
    return false;
  }
}

// KV 必须有 get + put
export function isKvLike(x) {
  return hasMethod(x, 'get') && hasMethod(x, 'put');
}

// ESA Blob 用 put，EdgeOne Blob SDK 用 set —— 两者都认
export function isBlobLike(x) {
  return hasMethod(x, 'get') && (hasMethod(x, 'put') || hasMethod(x, 'set'));
}

// 各来源形态：只报形态不回报值，供 /api/health 逐项诊断
function shapeOf(value, predicate) {
  if (value == null) return 'absent';
  try {
    return predicate(value) ? 'object' : 'not-usable';
  } catch (e) {
    return 'throw';
  }
}

// EdgeOne 的绑定注入为全局变量，Cloudflare 走 env
function globalValue(name) {
  try {
    return typeof globalThis[name] === 'undefined' ? undefined : globalThis[name];
  } catch (e) {
    return undefined;
  }
}

function firstValid(candidates, predicate) {
  for (const c of candidates) {
    try {
      if (predicate(c)) return c;
    } catch (e) { /* 跳过不可用候选 */ }
  }
  return null;
}

// ===== 驱动 3 的加载器：EdgeOne Blob SDK =====
// 变量形式动态 import：让打包器无法静态解析，从而不在 Cloudflare 构建期报错。
// Cloudflare 没有这个包 → 运行时 import 失败 → 返回 null 降级；EdgeOne 有则正常使用。
// (scripts/build.js 生成 EdgeOne 产物时会把它替换成字符串形式，以便其构建器安装依赖)
async function loadEdgeOneBlob() {
  try {
    const pkgName = '@edgeone/' + 'pages-blob';
    const mod = await import(/* @vite-ignore */ pkgName);
    if (!mod || typeof mod.getStore !== 'function') return null;
    const store = mod.getStore('default');
    return isBlobLike(store) ? store : null;
  } catch (e) {
    return null;
  }
}

// ===== 适配层：对外只有 get / put / delete / driver =====
function wrapKv(kv) {
  return {
    driver: 'kv',
    async get(key) {
      const v = await kv.get(key);
      return v == null ? null : String(v);
    },
    async put(key, value) {
      await kv.put(key, value);
    },
    async delete(key) {
      if (hasMethod(kv, 'delete')) await kv.delete(key);
    }
  };
}

function wrapEsaBlob(blob) {
  return {
    driver: 'esa-blob',
    async get(key) {
      const obj = await blob.get(key);
      if (!obj) return null;
      // ESA Blob 返回对象，需 .text()；若已是字符串则直接用
      return typeof obj.text === 'function' ? await obj.text() : String(obj);
    },
    async put(key, value) {
      await blob.put(key, value);
    },
    async delete(key) {
      if (hasMethod(blob, 'delete')) await blob.delete(key);
    }
  };
}

function wrapEdgeOneBlob(store) {
  return {
    driver: 'edgeone-blob',
    async get(key) {
      const v = await store.get(key);
      if (v == null) return null;
      return typeof v === 'string' ? v : JSON.stringify(v);
    },
    async put(key, value) {
      // EdgeOne SDK 的写入方法是 set，不是 put（与 KV/ESA 不同）
      if (hasMethod(store, 'set')) await store.set(key, value);
      else await store.put(key, value);
    },
    async delete(key) {
      if (hasMethod(store, 'delete')) await store.delete(key);
    }
  };
}

// ===== 唯一探测入口：store + 各来源形态 =====
// getStore 与 health 诊断共用同一次探测，避免两处各写一套判断（曾经有三份近似实现）
export async function probeStorage(context) {
  const env = (context && context.env) || {};
  const globalKv = globalValue('NAV_LINKS');
  const globalEsa = globalValue('ESA_BLOB');

  const sources = {
    envNAV_LINKS: shapeOf(env.NAV_LINKS, isKvLike),
    globalNAV_LINKS: globalKv === undefined ? 'undefined' : shapeOf(globalKv, isKvLike),
    envESA_BLOB: shapeOf(env.ESA_BLOB, isBlobLike),
    globalESA_BLOB: globalEsa === undefined ? 'undefined' : shapeOf(globalEsa, isBlobLike)
  };

  const kv = firstValid([env.NAV_LINKS, globalKv], isKvLike);
  if (kv) return { store: wrapKv(kv), sources };

  const esa = firstValid([env.ESA_BLOB, globalEsa], isBlobLike);
  if (esa) return { store: wrapEsaBlob(esa), sources };

  const eo = await loadEdgeOneBlob();
  return { store: eo ? wrapEdgeOneBlob(eo) : null, sources };
}

// 业务侧只需 store；探测细节由 probeStorage 提供
export async function getStore(context) {
  const { store } = await probeStorage(context);
  return store;
}
