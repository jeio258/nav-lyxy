// EdgeOne Makers Edge Function —— 路由 /api/*
// EdgeOne 单文件函数不支持 import，故 shared/{core,storage,cache,api}.js 去模块语法后内联于此。
// 本文件由 scripts/build.js 生成，请勿手改；修改源后运行：node scripts/build.js

// ===== 平台无关核心逻辑（唯一来源）=====
// Cloudflare（_worker.js 直接 import）与 EdgeOne（scripts/build.js 内联）共用本文件。
// 修改后必须运行：node scripts/build.js

// 存储只做截断校验，不做 HTML 转义（转义由渲染端 textContent 负责，避免双重转义）
function sanitizeLink(link) {
  return {
    id: String(link.id || '').substring(0, 100),
    name: String(link.name || '').substring(0, 200),
    url: String(link.url || '').substring(0, 2048),
    fallback: String(link.fallback || '').substring(0, 10),
    status: link.status === 'inactive' ? 'inactive' : 'active'
  };
}

function sanitizeSettings(settings) {
  return {
    title: String(settings.title || '').substring(0, 100),
    subtitle: String(settings.subtitle || '').substring(0, 200),
    startDate: String(settings.startDate || '').substring(0, 50)
  };
}

function isValidUrl(str) {
  try {
    const u = new URL(str);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch (e) { return false; }
}

const MAX_LINKS = 200;

// 逐个校验链接，返回 { links } 或 { error }
function validateLinks(input) {
  if (!Array.isArray(input)) return { error: '无效的数据格式' };
  if (input.length > MAX_LINKS) return { error: `链接数量不能超过 ${MAX_LINKS} 个` };
  const cleaned = [];
  for (const link of input) {
    if (!link || !link.id || !link.name || !link.url) {
      return { error: '链接数据不完整：需要 id、name、url' };
    }
    if (!isValidUrl(link.url)) return { error: '无效的 URL（仅允许 http/https）' };
    cleaned.push(sanitizeLink(link));
  }
  return { links: cleaned };
}

// ===== JWT（HS256）：base64url 用纯 JS 实现，不依赖 btoa/atob（EdgeOne 未保证提供）=====
const B64CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function bytesToB64url(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += B64CHARS[b0 >> 2];
    out += B64CHARS[((b0 & 3) << 4) | (b1 >> 4)];
    out += i + 1 < bytes.length ? B64CHARS[((b1 & 15) << 2) | (b2 >> 6)] : '=';
    out += i + 2 < bytes.length ? B64CHARS[b2 & 63] : '=';
  }
  return out.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function strToB64url(s) {
  return bytesToB64url(new TextEncoder().encode(s));
}

function b64urlToBytes(s) {
  const chars = s.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
  const out = [];
  let buffer = 0;
  let bits = 0;
  for (let i = 0; i < chars.length; i++) {
    const v = B64CHARS.indexOf(chars[i]);
    if (v === -1) continue;
    buffer = (buffer << 6) | v;
    bits += 6;
    if (bits >= 8) {
      out.push((buffer >> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Uint8Array.from(out);
}

function b64urlToStr(s) {
  return new TextDecoder().decode(b64urlToBytes(s));
}

function hmacKey(secret, usage) {
  return crypto.subtle.importKey(
    'raw', new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, [usage]
  );
}

const TOKEN_TTL_SECONDS = 3600;

async function jwtSign(payload, secret) {
  const head = strToB64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = strToB64url(JSON.stringify(payload));
  const data = head + '.' + body;
  const key = await hmacKey(secret, 'sign');
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data));
  return data + '.' + bytesToB64url(new Uint8Array(sig));
}

async function jwtVerify(token, secret) {
  const parts = String(token).split('.');
  if (parts.length !== 3) throw new Error('Invalid token');
  const data = parts[0] + '.' + parts[1];
  const key = await hmacKey(secret, 'verify');
  const ok = await crypto.subtle.verify(
    'HMAC', key, b64urlToBytes(parts[2]), new TextEncoder().encode(data)
  );
  if (!ok) throw new Error('Invalid signature');
  const payload = JSON.parse(b64urlToStr(parts[1]));
  if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) throw new Error('Token expired');
  return payload;
}

// 签发管理员令牌
async function issueAdminToken(username, secret) {
  const now = Math.floor(Date.now() / 1000);
  return jwtSign(
    { username, role: 'admin', exp: now + TOKEN_TTL_SECONDS, iat: now },
    secret
  );
}

// ===== 默认数据（KV 不可用时的回退；与前端 CONFIG 中的展示默认值无关联）=====
const DEFAULT_LINKS = [
  { id: '1', name: '临渊羡鱼博客', url: 'https://blog.fnosi.top', fallback: '临', status: 'active' },
  { id: '2', name: '临渊羡鱼图床', url: 'https://imge.fnosi.top', fallback: '图', status: 'active' },
  { id: '3', name: '文件快递柜', url: 'https://file.fnosi.top', fallback: '📁', status: 'active' },
  { id: '4', name: '飞牛NAS', url: 'https://fnos.fnosi.top', fallback: '🐮', status: 'active' },
  { id: '5', name: '临渊羡鱼资源站', url: 'https://list.fnosi.top', fallback: '📦', status: 'active' },
  { id: '6', name: '临渊羡鱼标签页', url: 'https://tab.fnosi.top', fallback: '🏷️', status: 'active' }
];

const DEFAULT_SETTINGS = {
  title: '🌾 友邻聚落',
  subtitle: '临渊羡鱼 · 且行且歌',
  startDate: '2025-12-01 00:00:00'
};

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
function isKvLike(x) {
  return hasMethod(x, 'get') && hasMethod(x, 'put');
}

// ESA Blob 用 put，EdgeOne Blob SDK 用 set —— 两者都认
function isBlobLike(x) {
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
    const mod = await import('@edgeone/pages-blob');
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
async function probeStorage(context) {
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
async function getStore(context) {
  const { store } = await probeStorage(context);
  return store;
}

// ===== 边缘缓存原语（唯一实现，静态资源与 API 共用）=====
// Cloudflare Pages 高级模式下所有请求经 Worker 出，平台不会自动缓存 Worker 响应，
// 必须显式 cache.put。EdgeOne 的静态资源由平台托管、不经过函数，故只对 API 生效。
//
// key 规范化：统一忽略 query。好处是写入与清除必然命中同一个 key，
// 也不会因 ?t=xxx 之类的时间戳参数产生缓存碎片。

const CACHE_TTL = {
  page: 60,   // HTML 含注入的实时数据，短缓存
  asset: 300, // JS/CSS/字体，无内容哈希，5 分钟
  api: 60     // API 响应，后台写入时主动清除
};

// 运行时可能没有 caches（本地 miniflare、Node 测试），统一在此兜底
function cacheStore() {
  try {
    return typeof caches !== 'undefined' && caches.default ? caches.default : null;
  } catch (e) {
    return null;
  }
}

function cacheKey(url) {
  const u = new URL(url);
  u.search = '';
  return new Request(u.toString(), { method: 'GET' });
}

async function readCache(key) {
  const cache = cacheStore();
  if (!cache) return null;
  try {
    return await cache.match(key);
  } catch (e) {
    return null;
  }
}

// 写入：由调用方提供已定好 Cache-Control 的响应，避免不同场景互相覆盖语义
async function storeCache(key, response) {
  const cache = cacheStore();
  if (!cache) return;
  try {
    await cache.put(key, response);
  } catch (e) { /* 缓存失败不影响响应 */ }
}

// 批量清除：接受 URL 数组，逐项转换成同样的 key
async function purgeCache(urls) {
  const cache = cacheStore();
  if (!cache) return;
  for (const url of urls) {
    try {
      await cache.delete(cacheKey(url));
    } catch (e) { /* 清除失败交给 TTL 兜底 */ }
  }
}

// ===== 平台无关业务内核（唯一来源）=====
// Cloudflare：_worker.js 直接 import 本文件。
// EdgeOne：scripts/build.js 去掉模块语法后内联进 edge-functions/api/[[default]].js。
// 约定：所有端点与工具函数统一收 (context) => Response，context = { request, env }。
// 修改后必须运行：node scripts/build.js




const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization'
};

// 动态数据统一 no-store；避免浏览器缓存导致后台改动不生效
function json(data, status = 200, extraHeaders) {
  return new Response(JSON.stringify(data), {
    status,
    headers: Object.assign(
      { 'Content-Type': 'application/json; charset=UTF-8', 'Cache-Control': 'no-store' },
      CORS_HEADERS,
      extraHeaders || {}
    )
  });
}

// ===== 边缘缓存包装 =====
// 存储侧的代价：EdgeOne Blob 缓存未命中要回源中心存储（实测 ~1.3s），命中 ~0.2s。
// 故 API 响应也进 Worker 内部缓存，后台写入时主动清除。
//
// 两个 Cache-Control 必须分开设：
// - 存入 Cache API 的副本：s-maxage（Cache API 要求有该头才肯存）
// - 返回客户端的：no-store（否则 CDN 会把整个响应缓存住，后续请求不进 Worker）
function withNoStore(body, headers, marker) {
  const r = new Response(body, { status: 200, headers: new Headers(headers) });
  r.headers.set('Cache-Control', 'no-store');
  if (marker) r.headers.set('X-Edge-Cache', marker);
  return r;
}

async function withEdgeCache(request, build) {
  const key = cacheKey(request.url);
  const hit = await readCache(key);
  if (hit) return withNoStore(await hit.arrayBuffer(), hit.headers, 'HIT');

  const resp = await build();
  if (resp.status !== 200) return resp;

  const body = await resp.arrayBuffer();
  const forStore = new Response(body, { status: 200, headers: new Headers(resp.headers) });
  forStore.headers.set('Cache-Control', 's-maxage=' + CACHE_TTL.api);
  await storeCache(key, forStore);
  return withNoStore(body, resp.headers, 'MISS');
}

// 后台写入后要同时清：接口自身的缓存 + HTML 缓存。
// HTML 里注入了 __BOOT__（首屏数据），不清的话前端优先用旧注入值，
// 会出现「接口已更新、页面仍显示旧数据」的不一致。
function purgeTargets(request) {
  const url = new URL(request.url);
  return [url.origin + url.pathname, url.origin + '/', url.origin + '/index.html'];
}

// 业务异常：status 决定 HTTP 状态码；非本类的异常一律按 500 处理
class ApiError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

// 登录限流的键：只认平台注入的真实客户端 IP。
// 勿改用 X-Forwarded-For：该头可被客户端伪造绕过限流。
function clientIp(request) {
  const headers = request && request.headers;
  if (!headers) return 'unknown';
  return headers.get('CF-Connecting-IP') || headers.get('EO-Client-IP') || 'unknown';
}

function getConfig(context) {
  const env = (context && context.env) || {};
  if (!env.ADMIN_USERNAME || !env.ADMIN_PASSWORD || !env.JWT_SECRET) {
    throw new ApiError('服务器未正确配置，请联系管理员', 500);
  }
  return { username: env.ADMIN_USERNAME, password: env.ADMIN_PASSWORD, jwtSecret: env.JWT_SECRET };
}

async function requireAuth(context) {
  const config = getConfig(context);
  const request = context.request;
  const header = (request.headers.get('Authorization')) || '';
  if (!header.startsWith('Bearer ')) throw new ApiError('未提供认证令牌', 401);
  try {
    return await jwtVerify(header.slice(7), config.jwtSecret);
  } catch (e) {
    throw new ApiError('令牌无效或已过期', 401);
  }
}

// 内存限流：只在单个实例内生效（Cloudflare isolate / EdgeOne 实例），
// 跨实例严格限流需要 KV 或 Durable Object。
const rateLimiter = new Map();

function allowRequest(key, limit = 8, windowMs = 60000) {
  const now = Date.now();
  if (rateLimiter.size > 1000) {
    for (const [k, rec] of rateLimiter) if (now - rec.start > windowMs) rateLimiter.delete(k);
  }
  const rec = rateLimiter.get(key);
  if (!rec || now - rec.start > windowMs) {
    rateLimiter.set(key, { start: now, count: 1 });
    return true;
  }
  if (rec.count >= limit) return false;
  rec.count++;
  return true;
}

async function readJsonBody(request) {
  try {
    return await request.json();
  } catch (e) {
    throw new ApiError('无效的请求体', 400);
  }
}

// 统一读写：存储后端由 shared/storage.js 按 KV → ESA Blob → EdgeOne Blob 探测
// source 字段回报实际驱动名（kv / esa-blob / edgeone-blob），便于排查
async function readStore(context, key, fallback) {
  const store = await getStore(context);
  if (!store) return { value: fallback, source: 'default', driver: null };
  try {
    const raw = await store.get(key);
    if (!raw) return { value: fallback, source: 'default', driver: store.driver };
    return { value: JSON.parse(raw), source: store.driver, driver: store.driver };
  } catch (e) {
    console.error('[api] 读取 ' + key + ' 失败:', e.message);
    return { value: fallback, source: 'fallback', driver: store.driver };
  }
}

async function writeStore(context, key, value) {
  const store = await getStore(context);
  if (!store) throw new ApiError('存储未配置（KV 或 Blob 均不可用）', 500);
  try {
    await store.put(key, JSON.stringify(value));
  } catch (e) {
    console.error('[api] 保存 ' + key + ' 失败:', e.message);
    throw new ApiError('保存失败', 500);
  }
}

// ===== 端点 =====
// 存储形态探测由 shared/storage.js 的 probeStorage 统一给出（getStore 与诊断共用同一实现）
async function handleHealth(context) {
  const env = (context && context.env) || {};
  const { store, sources } = await probeStorage(context);
  const diagnostics = {
    // 平台标识由入口注入（cloudflare / edgeone），便于确认部署形态
    runtime: (context && context.runtime) || 'unknown',
    // 实际生效的存储后端：kv / esa-blob / edgeone-blob / null
    storageDriver: store ? store.driver : null,
    storageBound: !!store,
    // 各来源形态（不回显值）
    storageSources: sources,
    // 环境变量是否就位（只报有无）
    envs: {
      ADMIN_USERNAME: !!env.ADMIN_USERNAME,
      ADMIN_PASSWORD: !!env.ADMIN_PASSWORD,
      JWT_SECRET: !!env.JWT_SECRET
    },
    expectedBindingName: 'NAV_LINKS（KV）／ ESA_BLOB（阿里云 Blob）'
  };

  // 实际读一次，确认权限正常（探测键不存在返回 null 属正常）
  if (store) {
    try {
      const probe = await store.get('__health_probe__');
      diagnostics.storageReadable = true;
      diagnostics.storageProbeValue = probe === null ? 'null' : String(probe).substring(0, 40);
    } catch (e) {
      diagnostics.storageReadable = false;
      diagnostics.storageReadError = e.message;
    }
  }

  return json(Object.assign({ status: 'ok', timestamp: new Date().toISOString() }, diagnostics));
}

async function handleLogin(context) {
  const config = getConfig(context);
  if (!allowRequest(clientIp(context.request), 8, 60000)) {
    return json({ error: '请求过于频繁，请稍后再试' }, 429, { 'Retry-After': '60' });
  }

  const body = await readJsonBody(context.request);
  const { username, password } = body || {};
  if (!username || !password) return json({ error: '请提供用户名和密码' }, 400);
  if (username !== config.username || password !== config.password) {
    return json({ error: '用户名或密码错误' }, 401);
  }

  const token = await issueAdminToken(username, config.jwtSecret);
  return json({ token, user: { username, role: 'admin' }, expiresIn: TOKEN_TTL_SECONDS });
}

async function handleVerify(context) {
  const user = await requireAuth(context);
  return json({ valid: true, user });
}

async function handleGetLinks(context) {
  return withEdgeCache(context.request, async () => {
    const result = await readStore(context, 'links', DEFAULT_LINKS);
    return json({ links: result.value, source: result.source });
  });
}

async function handlePutLinks(context) {
  const body = await readJsonBody(context.request);
  const result = validateLinks(body && body.links);
  if (result.error) return json({ error: result.error }, 400);
  await writeStore(context, 'links', result.links);
  await purgeCache(purgeTargets(context.request));
  return json({ success: true, message: '链接已保存', count: result.links.length });
}

async function handleGetSettings(context) {
  return withEdgeCache(context.request, async () => {
    const result = await readStore(context, 'settings', DEFAULT_SETTINGS);
    return json({ settings: result.value, source: result.source });
  });
}

async function handlePutSettings(context) {
  const body = await readJsonBody(context.request);
  const settings = body && body.settings;
  if (!settings || typeof settings !== 'object') return json({ error: '无效的数据格式' }, 400);
  await writeStore(context, 'settings', sanitizeSettings(settings));
  await purgeCache(purgeTargets(context.request));
  return json({ success: true, message: '设置已保存' });
}

// 鉴权失败由 handleApi 统一按 ApiError.status 转成 JSON
function authed(handler) {
  return async function (context) {
    await requireAuth(context);
    return handler(context);
  };
}

const ROUTES = {
  'GET /api/health': handleHealth,
  'POST /api/auth/login': handleLogin,
  'GET /api/auth/verify': handleVerify,
  'GET /api/links': handleGetLinks,
  'PUT /api/links': authed(handlePutLinks),
  'GET /api/settings': handleGetSettings,
  'PUT /api/settings': authed(handlePutSettings)
};

async function handleApi(context) {
  const request = context && context.request;
  if (!request) throw new Error('handleApi 需要 context.request');

  const method = request.method;
  if (method === 'OPTIONS') return new Response(null, { headers: CORS_HEADERS });

  const { pathname } = new URL(request.url);
  const handler = ROUTES[method + ' ' + pathname];
  if (!handler) {
    // 路径存在但方法不支持 → 405；路径本身不存在 → null（交由上层 404）
    const pathKnown = Object.keys(ROUTES).some((k) => k.endsWith(' ' + pathname));
    return pathKnown ? json({ error: 'Method Not Allowed' }, 405) : null;
  }

  try {
    return await handler(context);
  } catch (error) {
    const known = error instanceof ApiError;
    if (!known) console.error('[api] ' + method + ' ' + pathname + ' 异常:', error && error.message);
    return json({ error: known ? error.message : 'Internal Server Error' }, known ? error.status : 500);
  }
}

export default async function onRequest(context){
  const r = await handleApi({ ...context, runtime: 'edgeone' });
  if(r) return r;
  return new Response(JSON.stringify({error:'Not Found'}),{status:404,headers:{'Content-Type':'application/json; charset=UTF-8','Access-Control-Allow-Origin':'*'}});
}
