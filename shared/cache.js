// ===== 边缘缓存原语（唯一实现，静态资源与 API 共用）=====
// Cloudflare Pages 高级模式下所有请求经 Worker 出，平台不会自动缓存 Worker 响应，
// 必须显式 cache.put。EdgeOne 的静态资源由平台托管、不经过函数，故只对 API 生效。
//
// key 规范化：统一忽略 query。好处是写入与清除必然命中同一个 key，
// 也不会因 ?t=xxx 之类的时间戳参数产生缓存碎片。

export const CACHE_TTL = {
  page: 60,   // HTML 含注入的实时数据，短缓存
  asset: 300, // JS/CSS/字体，无内容哈希，5 分钟
  api: 60     // API 响应，后台写入时主动清除
};

// 运行时可能没有 caches（本地 miniflare、Node 测试），统一在此兜底
export function cacheStore() {
  try {
    return typeof caches !== 'undefined' && caches.default ? caches.default : null;
  } catch (e) {
    return null;
  }
}

export function cacheKey(url) {
  const u = new URL(url);
  u.search = '';
  return new Request(u.toString(), { method: 'GET' });
}

export async function readCache(key) {
  const cache = cacheStore();
  if (!cache) return null;
  try {
    return await cache.match(key);
  } catch (e) {
    return null;
  }
}

// 写入：由调用方提供已定好 Cache-Control 的响应，避免不同场景互相覆盖语义
export async function storeCache(key, response) {
  const cache = cacheStore();
  if (!cache) return;
  try {
    await cache.put(key, response);
  } catch (e) { /* 缓存失败不影响响应 */ }
}

// 批量清除：接受 URL 数组，逐项转换成同样的 key
export async function purgeCache(urls) {
  const cache = cacheStore();
  if (!cache) return;
  for (const url of urls) {
    try {
      await cache.delete(cacheKey(url));
    } catch (e) { /* 清除失败交给 TTL 兜底 */ }
  }
}
