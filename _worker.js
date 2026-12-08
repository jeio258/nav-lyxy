// Cloudflare Pages 高级模式 Worker（薄入口）
// 业务逻辑唯一来源：shared/api.js（平台无关）；本文件只做静态资源服务与绑定适配。
// assets 绑定名：wrangler.toml 里是 STATIC，Pages 默认注入的是 ASSETS，两者都认。
import { handleApi, json } from './shared/api.js';
import { getStore } from './shared/storage.js';
import { CACHE_TTL, cacheKey, readCache, storeCache } from './shared/cache.js';
import { DEFAULT_LINKS, DEFAULT_SETTINGS } from './shared/core.js';

const resolveAssets = (env) => env.STATIC || env.ASSETS;

// 敏感路径拦截：源码 / 配置 / 日志绝不对外提供。
// 不能只靠 .assetsignore —— 实测 Cloudflare Pages 的 Git 集成构建不读取该文件，
// /shared/*、/scripts/*、/wrangler.toml、/package.json、/README.md 会被直接下载。
// 故在 Worker 层强制拦截（对 Pages 与 Workers 两种部署都生效）。
const BLOCKED_PREFIXES = ['/shared/', '/scripts/', '/edge-functions/'];
const BLOCKED_FILES = new Set([
  '/_worker.js', '/wrangler.toml', '/edgeone.json',
  '/package.json', '/package-lock.json', '/pnpm-lock.yaml',
  '/README.md', '/LICENSE', '/.gitignore', '/.assetsignore',
  '/nav-iyqi.log', '/.dev.vars', '/.dev.vars.example'
]);

function isBlocked(pathname) {
  if (BLOCKED_FILES.has(pathname)) return true;
  return BLOCKED_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

function notFound() {
  return json({ error: 'Not Found' }, 404);
}

// 首屏数据注入：把存储里的链接与设置写进 HTML，首访无需等 /api/links
// （否则 HTML 到达后必须等 API 才渲染，实测空窗 600~1300ms）
// 走 getStore 而非直接读 env.NAV_LINKS：存储驱动由 shared/storage.js 统一探测，
// 这里再直读会形成第二套数据通路，绑定名一变就静默失效。
async function injectBoot(html, context) {
  let links = DEFAULT_LINKS;
  let settings = DEFAULT_SETTINGS;
  try {
    const store = await getStore(context);
    if (store) {
      const [rawLinks, rawSettings] = await Promise.all([store.get('links'), store.get('settings')]);
      const parsedLinks = rawLinks ? JSON.parse(rawLinks) : null;
      const parsedSettings = rawSettings ? JSON.parse(rawSettings) : null;
      if (Array.isArray(parsedLinks)) links = parsedLinks;
      if (parsedSettings && typeof parsedSettings === 'object') settings = parsedSettings;
    }
  } catch (e) {
    console.warn('[Worker] 首屏数据注入失败，用默认值:', e.message);
  }
  // 转义 < 防止数据里出现 </script> 提前闭合（JSON 内 < 转 \u003c 仍合法）
  const boot = JSON.stringify({ links, settings }).replace(/</g, '\\u003c');
  // CSP 阻止 Cloudflare 自动注入的 Web Analytics beacon：它是 type=module（defer 语义），
  // 实测其加载完成时刻正是 DCL 触发点，白占首访 1.2~1.3s。
  // 仅限定 script-src（不影响 img/font/connect），放行同源与内联脚本。
  const csp = '<meta http-equiv="Content-Security-Policy" content="script-src \'self\' \'unsafe-inline\'">';
  return html
    .replace('</head>', '<script>window.__BOOT__=' + boot + '</script></head>')
    .replace('<head>', '<head>' + csp);
}

function assetsTtl(pathname) {
  return (pathname === '/' || pathname === '/index.html') ? CACHE_TTL.page : CACHE_TTL.asset;
}

async function serveAsset(request, env, pathname, method) {
  if (isBlocked(pathname)) return notFound();
  const assets = resolveAssets(env);
  if (!assets) return notFound();
  if (method !== 'GET') return assets.fetch(request);

  const key = cacheKey(request.url);
  const hit = await readCache(key);
  if (hit) return hit;

  const response = await assets.fetch(request);
  if (response.status !== 200 && !(response.status >= 300 && response.status < 400)) return response;

  const isHtml = pathname === '/' || pathname === '/index.html';
  let body = response.body;
  if (isHtml && response.status === 200) {
    body = await injectBoot(await response.text(), { request, env });
  }

  // ASSETS 响应头不可变，必须 new Response 包一层才能改
  const cached = new Response(body, response);
  cached.headers.set('Cache-Control', 'public, max-age=' + assetsTtl(pathname));
  if (isHtml) cached.headers.delete('Content-Length'); // 注入后长度变化
  await storeCache(key, cached.clone());
  return cached;
}

export default {
  async fetch(request, env) {
    // 命中的 /api/ 路由（含 OPTIONS 预检）由内核直接返回；未命中返回 null
    const apiResponse = await handleApi({ request, env, runtime: 'cloudflare' });
    if (apiResponse) return apiResponse;

    const { pathname } = new URL(request.url);
    if (pathname.startsWith('/api/')) return notFound();
    return serveAsset(request, env, pathname, request.method);
  }
};
