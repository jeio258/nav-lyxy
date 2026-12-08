# 🌾 临渊羡鱼 · 导航页

一个美观的个人导航页面，支持动态背景、一言 API、深浅色模式切换，并带有完整的后台管理功能。

部署于 Cloudflare Pages + Workers，完全免费，无需服务器。

---

## ✨ 功能特性

- 🎨 暖纸墨色毛玻璃 UI（OKLCH 色彩系统）
- 🌓 深浅色模式切换（前后台统一 `theme` key）
- 🖼️ 动态背景淡入淡出轮转（12s 间隔）
- 💬 一言 API 集成（自动回退本地句子）
- ⏱️ 网站运行时间统计
- 🔗 导航链接云端管理（KV 持久化）
- 📝 站点标题/副标题/建站日期自定义
- 🔐 JWT 认证后台（登录限流 + 服务端令牌验证）
- 🛡️ XSS 防护：渲染走 DOM API + `textContent`，不拼接 HTML
- ☁️ 三平台部署：Cloudflare Pages ／ Cloudflare Workers ／ 腾讯云 EdgeOne Makers，共用同一份内核
- 💾 增删改自动同步到 KV
- 📱 响应式设计，适配移动端
- ⚡ 首屏优化：链接数据注入 HTML（免等接口）、静态资源边缘缓存、图标按需小并发加载
- 🔍 部署自诊断：`/api/health` 自述 KV 绑定、读写权限与环境变量状态

---

## 🛠 技术栈

| 层级 | 技术 |
|------|------|
| 前端 | HTML5 + CSS3 + Vanilla JavaScript（零框架） |
| 后端 | 统一内核 `shared/api.js`（纯 JS、零依赖）+ 各平台薄适配层 |
| 存储 | KV（Cloudflare/EdgeOne）／ ESA Blob（binding）／ EdgeOne Blob（SDK），自动探测降级 |
| 认证 | JWT（HMAC-SHA256） |
| 部署 | Cloudflare Pages ／ Cloudflare Workers ／ 腾讯云 EdgeOne Makers（同一仓库均可，共用一份内核） |

---

## 📁 项目结构

```
nav-iyqi/
├── index.html                          # 主导航页（内联样式/脚本，避免首屏 FOUC）
├── admin.html                          # 后台管理页
├── admin.js                            # 后台逻辑
│
├── shared/                             # 【唯一来源】三平台共用
│   ├── core.js                         #   工具内核：JWT / 字段校验 / 默认数据
│   ├── storage.js                      #   存储抽象：KV / ESA Blob / EdgeOne Blob 统一探测
│   ├── cache.js                        #   边缘缓存原语：静态资源与 API 响应共用
│   ├── api.js                          #   业务内核：路由表 + 7 个端点 + 统一错误处理
│   └── frontend.js                     #   前端公共层：存储键 / 接口路径 / 主题
│
├── _worker.js                          # Cloudflare 入口（Pages 与 Workers 共用，手写源）
├── edge-functions/api/[[default]].js   # EdgeOne 入口（【生成】catch-all，内联内核）
├── scripts/build.js                    # 构建：生成 EdgeOne 产物 + 注入前端公共层
│
├── wrangler.toml                       # 一份配置，同时支持 Pages 与 Workers
├── edgeone.json                        # EdgeOne 部署配置
├── .assetsignore                       # 静态资源发布排除表（防源码随站点发布）
├── .dev.vars.example                   # 本地环境变量模板
├── package.json
├── LICENSE
└── README.md
```

### 分层职责

| 层 | 文件 | 三平台是否共享 |
|---|---|---|
| **业务内核** | `shared/api.js` | ✅ 完全同一份（路由/端点/限流/错误） |
| **工具内核** | `shared/core.js` | ✅ 完全同一份（JWT/校验/默认数据） |
| **存储抽象** | `shared/storage.js` | ✅ 完全同一份（三驱动 + 统一探测 + 降级） |
| **缓存原语** | `shared/cache.js` | ✅ 完全同一份（静态资源与 API 共用同一套 key/读写） |
| **平台入口** | `_worker.js`（Cloudflare）<br>`edge-functions/api/[[default]].js`（EdgeOne） | ❌ 各一份薄适配 |
| **平台独有** | HTML 首屏注入 / CSP（仅 Cloudflare） | EdgeOne 静态由平台托管，函数只接 `/api/*` |

### 只有两处是「生成产物」

| 生成物 | 由谁生成 |
|---|---|
| `edge-functions/api/[[default]].js` | `npm run build`（内联内核，因 EdgeOne 不支持 import） |
| `index.html` / `admin.html` 的 `@inject:frontend-common` 注入区 | `npm run build` |

> `_worker.js` 是**手写源**，不是产物——它是 Cloudflare 平台入口，含平台独有的
> 静态增强逻辑，直接改即可。改完无需重新生成，但改了 `shared/*` 后仍需 `npm run build`
> 让 EdgeOne 产物同步。

---

## 🚀 部署教程

### 前置要求

- Cloudflare 账号
- Node.js（v16+）
- Wrangler CLI（`npm install -g wrangler`）

### 步骤 1：克隆项目

```bash
git clone git@github.com:jeio258/nav-iyqi.git
cd nav-iyqi
npm install
```

### 步骤 2：创建 KV 命名空间

```bash
wrangler kv:namespace create "NAV_LINKS"
```

将输出的 `id` 填入 `wrangler.toml`：

```toml
[[kv_namespaces]]
binding = "NAV_LINKS"
id = "你的KV_ID"
```

### 步骤 3：设置环境变量（⚠️ 必须，不可跳过）

部署前**必须**设置三个 secret，否则 Worker 将拒绝启动。

**本地开发：**

```bash
# 复制模板并填入实际值
cp .dev.vars.example .dev.vars
# 编辑 .dev.vars 填入你的用户名、密码和 JWT 密钥
```

**.dev.vars 内容：**
```
ADMIN_USERNAME=admin
ADMIN_PASSWORD=你的密码
JWT_SECRET=你的JWT密钥（至少32位）
```

**部署到 Cloudflare Pages：**

```bash
# JWT 签名密钥（至少 32 位随机字符串）
wrangler pages secret put JWT_SECRET
# 输入例如: openssl rand -base64 32 生成的字符串

# 管理员密码
wrangler pages secret put ADMIN_PASSWORD
# 输入你的密码

# 管理员用户名
wrangler pages secret put ADMIN_USERNAME
# 输入你的用户名
```

> ⚠️ 注意：Pages 项目必须用 `wrangler pages secret put`，**不是** `wrangler secret put`。

### 步骤 4：部署

`wrangler.toml` 一份配置同时支持两种 Cloudflare 部署形态
（`main` + `[assets] binding = "STATIC"`），`_worker.js` 也是同一份代码。

**方式一：Cloudflare Pages**

```bash
npm run deploy:pages     # = wrangler pages deploy . --project-name nav
```

也可在 Cloudflare 面板用 GitHub 集成自动部署：构建命令留空，输出目录填 `/`。

**方式二：Cloudflare Workers**（需在面板为 Worker 绑定 KV，变量名 `NAV_LINKS`）

```bash
npm run deploy:workers   # = wrangler deploy
```

部署后会显示访问地址（`*.pages.dev` 或 `*.<子域>.workers.dev`）。

> 两者代码完全相同，差异只在静态资源绑定名：Workers 用 `env.STATIC`，
> Pages 隐式注入 `env.ASSETS`，`_worker.js` 用 `env.STATIC || env.ASSETS` 兼容。

### 步骤 5：配置自定义域名（可选）

Cloudflare Dashboard → Workers & Pages → 你的项目 → Custom domains → 添加域名。

---

## 📝 使用说明

### 前台导航页

访问首页即可看到导航链接，默认包含 6 个预设链接。

### 后台管理

1. 访问 `/admin.html`，例如 `https://你的域名/admin.html`
2. 使用设置的管理员账户登录
3. 添加、编辑、删除导航链接
4. 修改站点标题、副标题、建站日期
5. 保存后自动同步到 Cloudflare KV，前台实时更新

### 默认链接

| 名称 | 地址 |
|------|------|
| 临渊羡鱼博客 | https://blog.fnosi.top |
| 临渊羡鱼图床 | https://imge.fnosi.top |
| 文件快递柜 | https://file.fnosi.top |
| 飞牛NAS | https://fnos.fnosi.top |
| 临渊羡鱼资源站 | https://list.fnosi.top |
| 临渊羡鱼标签页 | https://tab.fnosi.top |

---

## 🔧 自定义配置

### 修改背景图片

编辑 `index.html` 中的 `bgImages` 数组：

```javascript
bgImages: [
    'https://your-image-1.jpg',
    'https://your-image-2.jpg',
    // 可继续添加...
]
```

### 修改轮转 / 一言间隔

```javascript
bgRotateInterval: 12000,   // 背景切换间隔（毫秒）
hitokotoInterval: 10000,   // 一言刷新间隔（毫秒）
```

### 修改默认链接

编辑 **`shared/core.js`** 中的 `DEFAULT_LINKS` 数组（KV 不可用时的回退数据），
然后执行 `npm run build` 同步到两平台产物。

> 改为后台管理页维护即可，无需改代码——`DEFAULT_LINKS` 只是 KV 异常时的兜底。

### 修改存储键 / 接口路径 / 主题

编辑 **`shared/frontend.js`** 中的 `NAV` 常量对象：

```javascript
NAV.storage   // localStorage 键名（前后台必须一致）
NAV.api       // 接口路径
NAV.themeColor // 深浅色下的地址栏颜色
```

改完执行 `npm run build`，会注入到 `index.html` 与 `admin.html`。

> 切勿直接在页面里改这些值：两页面 + 后台脚本共用同一份定义，
> 分散修改会出现「后台写入与前台读取的键不一致」这类问题。

---

## 🔌 API 接口

| 方法 | 路径 | 说明 | 认证 | 速率限制 |
|------|------|------|------|----------|
| POST | `/api/auth/login` | 管理员登录 | ❌ | 8次/分钟 |
| GET | `/api/auth/verify` | 验证令牌 | ✅ | - |
| GET | `/api/links` | 获取链接列表 | ❌ | - |
| PUT | `/api/links` | 更新链接列表 | ✅ | - |
| GET | `/api/settings` | 获取站点设置 | ❌ | - |
| PUT | `/api/settings` | 更新站点设置 | ✅ | - |
| GET | `/api/health` | 健康检查 + 部署自诊断 | ❌ | - |

### 健康检查 / 部署自诊断

`GET /api/health` 不仅返回服务状态，还**自述部署状态**，用于一次性定位
「KV 绑定 / 环境变量 / 读写权限」问题，无需来回猜测。

```bash
curl https://your-domain.com/api/health
```

EdgeOne 部署的完整返回示例：

```json
{
  "status": "ok",
  "runtime": "edgeone",
  "storageDriver": "kv",
  "storageBound": true,
  "storageReadable": true,
  "storageProbeValue": "null",
  "storageSources": {
    "envNAV_LINKS": "absent",
    "globalNAV_LINKS": "object",
    "envESA_BLOB": "absent",
    "globalESA_BLOB": "undefined"
  },
  "envs": { "ADMIN_USERNAME": true, "ADMIN_PASSWORD": true, "JWT_SECRET": true },
  "expectedBindingName": "NAV_LINKS（KV）／ ESA_BLOB（阿里云 Blob）"
}
```

字段含义：

| 字段 | 含义 |
|------|------|
| `storageDriver` | 实际生效的后端：`kv` / `esa-blob` / `edgeone-blob` / `null` |
| `storageBound` | 是否成功取得可用的存储对象 |
| `storageReadable` | 实际读一次的结果，验证读写权限 |
| `storageProbeValue` | 探测键的值，`null` 表示键不存在（正常，不代表绑定失败） |
| `storageSources.envNAV_LINKS` | `context.env.NAV_LINKS` 形态：`object` / `absent` / `not-usable` / `throw` |
| `storageSources.globalNAV_LINKS` | 全局变量形态：同上，另加 `undefined`（未声明） |
| `storageSources.envESA_BLOB` / `globalESA_BLOB` | 阿里云 Blob 绑定形态 |
| `envs` | 三个环境变量是否就位（只报有无，不回显值） |
| `expectedBindingName` | 控制台里应填的绑定变量名 |

> **反直觉提醒**：`storageProbeValue: "null"` 只说明该探测键没有数据，
> **不代表存储未绑定**。以 `storageDriver` 与 `storageReadable` 为准。

### 登录

```bash
curl -X POST https://your-domain.com/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username":"admin","password":"your-password"}'
```

响应：

```json
{
  "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "user": { "username": "admin", "role": "admin" },
  "expiresIn": 3600
}
```

### 更新链接

```bash
curl -X PUT https://your-domain.com/api/links \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_JWT_TOKEN" \
  -d '{"links":[{"id":"1","name":"Google","url":"https://google.com","fallback":"G","status":"active","order":0}]}'
```

---

## 🔐 安全说明

| 措施 | 说明 |
|------|------|
| JWT 认证 | HMAC-SHA256 签名，1 小时过期 |
| 速率限制 | 登录接口 8次/分钟/IP，返回 429 |
| XSS 防护 | 渲染统一走 DOM API + `textContent`（不拼接 HTML）；服务端只做截断 |
| URL 校验 | 仅允许 http/https 协议（拒绝 `javascript:` 等） |
| 凭据存储 | Cloudflare 用 `wrangler pages secret`；EdgeOne 用控制台环境变量，均不回显 |
| HTTPS | Cloudflare / EdgeOne 均自动签发证书 |
| CORS | 已配置跨域访问控制 |
| 数量限制 | 链接上限 200 条，字段长度限制 |

### 安全建议

1. **JWT_SECRET 至少 32 位随机字符串**：`openssl rand -base64 32`
2. **使用强密码**：避免常见密码
3. **限制管理页面访问**：在 Cloudflare Dashboard 中设置 WAF 规则
4. **定期轮换密钥**：更新 JWT_SECRET 和 ADMIN_PASSWORD

---

## 💾 存储后端

存储层抽象在 `shared/storage.js`，对业务代码只暴露 `get / put / delete`。
**固定优先级自动探测，无需配置**：

```
1. KV              ← 优先
2. ESA Blob        ← 阿里云边缘加速（binding）
3. EdgeOne Blob    ← 腾讯云（SDK）
（都没有 → 返回 null，业务层降级为默认数据）
```

### 1. KV（Cloudflare / EdgeOne 默认）

| 平台 | 绑定方式 |
|---|---|
| Cloudflare | `wrangler.toml` 的 `[[kv_namespaces]] binding = "NAV_LINKS"` |
| EdgeOne | 控制台绑定命名空间，**变量名填 `NAV_LINKS`**（注入为全局变量） |

### 2. ESA Blob（阿里云边缘安全加速）

绑定名固定为 **`ESA_BLOB`**（代码会同时检查 `env.ESA_BLOB` 与全局 `ESA_BLOB`）。

| 差异点 | 说明 |
|---|---|
| 读取 | `.get(key)` 返回**对象**，代码会自动调 `.text()` 取内容 |
| 写入 | `.put(key, value)` |
| 接口校验 | 绑定值必须是对象且有 `get` + `put`，误配成字符串会被跳过 |

### 3. EdgeOne Blob（腾讯云，SDK 形态）

依赖 `@edgeone/pages-blob`（已写入 `package.json`），通过 `getStore(namespace)` 获取。

| 差异点 | 说明 |
|---|---|
| 写入方法 | **是 `.set()` 不是 `.put()`**（代码已兼容两者） |
| 读取 | `.get(key)` 直接返回字符串 |
| 加载方式 | **动态 import + try/catch**：Cloudflare 上没有该包 → import 失败 → 自动降级，不影响构建 |

> 动态 import 用变量形式（`import(pkgName)`）是为了让打包器**跳过静态解析**，
> 否则 Cloudflare 构建会因找不到包而失败。

### 边缘缓存（API 层）

缓存逻辑集中在 `shared/cache.js`，静态资源与 API 响应**共用同一套 key 构造与读写原语**。

| 层级 | 缓存内容 | TTL | 写入方的 Cache-Control |
|---|---|---|---|
| **API** | `/api/links`、`/api/settings` | 60s | 客户端 `no-store`；缓存副本 `s-maxage=60` |
| **HTML** | `/`、`/index.html`（含注入数据） | 60s | `public, max-age=60` |
| **其他静态** | JS / CSS / 字体 | 300s | `public, max-age=300` |

| 场景 | 行为 |
|---|---|
| 缓存命中 | 直接返回，**不读存储**（EdgeOne Blob 从 1.3s 降到 ~0.2s） |
| 缓存未命中 | 读存储 → 写缓存 → 返回 |
| **后台保存** | `PUT` 成功后**同时清除**接口缓存 **与 HTML 缓存** |
| 浏览器侧（API） | `no-store` 不缓存，避免改完数据后用户仍看旧值 |

> **为什么必须连 HTML 一起清**：HTML 里注入了 `__BOOT__`（首屏数据），
> 前端优先用它渲染。只清接口缓存的话，会出现「接口已是新数据、页面仍显示旧值」
> 的不一致，用户会以为没保存成功。

> 缓存 key 忽略 query 参数，避免 `?t=xxx` 产生碎片、也保证 PUT 能清到 GET 的缓存。

响应头 `X-Edge-Cache: HIT / MISS` 可直接判断 API 是否命中。

### 如何确认当前用了哪个后端

访问 `/api/health`：

```json
{
  "runtime": "cloudflare",
  "storageDriver": "kv",          ← 实际生效的后端：kv / esa-blob / edgeone-blob / null
  "storageBound": true,
  "storageReadable": true,
  "storageSources": {
    "envNAV_LINKS": "object",
    "globalNAV_LINKS": "undefined",
    "envESA_BLOB": "absent",
    "globalESA_BLOB": "undefined"
  }
}
```

`storageSources` 会逐项报告各来源的形态（`object` / `absent` / `not-usable`），
一眼看出绑定是否生效、类型是否正确。

---

## 🧪 本地开发

```bash
# 1. 安装依赖
npm install

# 2. 创建本地环境变量文件（首次必须）
cp .dev.vars.example .dev.vars
# 编辑 .dev.vars 填入实际值

# 3. 启动开发服务器（两种形态任选）
npm run dev                  # Cloudflare Pages 形态
npx wrangler dev --local     # Cloudflare Workers 形态
# 访问 http://localhost:8788
```

> `--local` 下 wrangler 会提供**本地 KV 模拟**，读写与线上一致（启动后访问
> `/api/health` 应看到 `"storageDriver": "kv"`）。

### 修改代码后重新生成产物

后端逻辑与前端公共层是「单一源生成」模式，**改了源文件必须重新生成**：

```bash
npm run build
```

| 要改什么 | 改哪里 |
|----------|--------|
| 工具（JWT / 校验 / 默认数据） | `shared/core.js` |
| 业务（路由 / 端点 / 限流 / 错误） | `shared/api.js` |
| 存储键 / 接口路径 / 主题逻辑 | `shared/frontend.js` |
| Cloudflare 入口与静态增强 | `_worker.js` |
| 页面文案与样式 | `index.html` / `admin.html` |
| 改完统一执行 | `npm run build`（同步 EdgeOne 产物 + 前端注入） |

> 生成物（`edge-functions/api/[[default]].js`、以及两个 HTML 里的
> `@inject:frontend-common` 注入区）**请勿手改**，下次构建会被覆盖。
> `_worker.js` 是手写源，可直接修改。

---

## ☁️ 部署到腾讯云 EdgeOne Makers

本项目同时支持 EdgeOne，与 Cloudflare 版**共用同一份业务内核**（`shared/api.js` + `shared/core.js`），
仅入口适配不同：

| 平台 | 入口文件 | 说明 |
|---|---|---|
| Cloudflare Pages | `_worker.js` | 静态增强 + API |
| Cloudflare Workers | `_worker.js`（同一份） | 同上 |
| 腾讯云 EdgeOne | `edge-functions/api/[[default]].js` | 仅 API（静态由平台托管） |

EdgeOne 用单个 catch-all 文件 `[[default]].js` 接管 `/api/*` 全部子路径
（5 个分散文件已合并为此 1 个）。该文件由 `npm run build` 生成，**已提交入库**，
EdgeOne 部署时直接用，不需要构建。

### 步骤 1：创建项目
1. 打开 <https://console.cloud.tencent.com/edgeone/makers>
2. 创建项目 → **导入 Git 仓库** → 选本仓库、分支 `main`
3. 构建命令**留空**（无需构建，产物已入库），输出目录填 `./`
4. 部署

**EdgeOne 部署只用到这些文件**（其余是 Cloudflare 专用，不会影响）：

```
index.html            # 页面
admin.html
admin.js
edge-functions/
└── api/
    └── [[default]].js    # catch-all 边缘函数，接管 /api/* 全部请求
edgeone.json          # EdgeOne 配置（项目名 + 输出目录）
```

> `edgeone.json` 内容：`{ "name": "nav", "outputDirectory": "./" }`
> 静态资源由 EdgeOne 平台直接托管，`[[default]].js` 只处理 `/api/*`。

> **改了 `shared/*` 之后**：先本地 `npm run build` 重新生成
> `edge-functions/api/[[default]].js`，再推送到仓库，否则 EdgeOne 上跑的还是旧内核。

### 步骤 2：开通并绑定 KV（必须）
1. 控制台 → **存储 - KV** → 首次需点「**立即申请**」开通（免费额度 1GB）
2. **创建命名空间**
3. 回项目 → **KV 存储** → **绑定命名空间** → **变量名必须填 `NAV_LINKS`**

> **KV 的注入形态**（实测确认）：绑定的「变量名」会作为**全局变量**注入运行环境，
> 代码里直接写 `NAV_LINKS.get(...)` 即可（这也是官方示例的写法）。
> 本项目同时兼容 `context.env.NAV_LINKS` 形态，两种都能取到。
>
> 变量名**区分大小写、不能带空格**，必须与代码里的 `NAV_LINKS` 完全一致。

### 步骤 3：配置环境变量（必须）
项目 → **设置** → **环境变量**，添加：

```
ADMIN_USERNAME=你的管理员用户名
ADMIN_PASSWORD=你的管理员密码
JWT_SECRET=至少32位随机字符串
```

### 步骤 4：验证
访问 `你的域名/api/health`，重点看三个字段：

```json
{ "storageDriver": "kv", "storageReadable": true, "runtime": "edgeone" }
```

| 字段 | 期望值 | 含义 |
|------|--------|------|
| `storageDriver` | `kv` / `edgeone-blob` / `esa-blob` | 实际生效的存储后端 |
| `storageReadable` | `true` | 读写权限正常 |
| `runtime` | `"edgeone"` | 确认跑的是 EdgeOne 版本 |

再对照 `storageSources` 与 `envs`，可精确看出卡在哪一环（字段详解见
[健康检查 / 部署自诊断](#健康检查--部署自诊断)）。

最后做一次真实闭环：**登录后台 → 添加一个链接 → 保存**，
出现「✅ 已同步到云端」即全部链路打通。

### 部署问题对照表

| 现象 | 原因 | 解决 |
|------|------|------|
| `storageSources` 各项都是 `undefined` / `absent` | 绑定未生效 | 步骤 2，变量名必须为 `NAV_LINKS` |
| `storageSources.envNAV_LINKS: "absent"` 而 `globalNAV_LINKS` 也不是 `object` | 变量名对了但绑的不是 KV | 检查绑的是命名空间，不是其他资源 |
| `storageBound: true` 但 `storageReadable: false` | 绑定成功但无读写权限 | 检查命名空间额度/权限 |
| `envs` 中有 `false` | 环境变量缺失 | 步骤 3 补齐 |
| 登录报「服务器未配置环境变量」 | 同上 | 同上 |
| 保存报「KV 存储未绑定」 | 跑的是旧代码 | 控制台**重新部署**到最新提交 |
| `/api/health` 返回 404 | 函数目录未被识别 | 确认仓库含 `edge-functions/api/[[default]].js`（含方括号）|
| `/api/health` 返回站点首页 HTML | 函数未生效，请求被当作静态资源 | 同上；另确认 `edgeone.json` 的 `outputDirectory` 为 `./` |
| `storageProbeValue: "null"` | **这不是错误** | 探测键无数据而已，看 `storageBound` 即可 |
| 改了后端行为但线上无变化 | 忘记重新生成 EdgeOne 产物 | 本地 `npm run build` 后重新推送 |
| 后台保存后首页不刷新 | 旧版只清接口缓存、没清 HTML 缓存 | 已修复：`PUT` 同时清除接口与 HTML 缓存 |
| 后台保存后仍看到旧数据（线上） | Cloudflare 面板 **Browser Cache TTL** 覆盖了 `no-store` | 面板 → Caching → Configuration → Browser Cache TTL → 改「Respect Existing Headers」 |

---

## 🐛 常见问题

**Q: 部署后 Worker 报错 / 登录提示"用户名或密码错误"**

A: 检查以下几点：
1. 本地开发：确认已创建 `.dev.vars` 文件（`cp .dev.vars.example .dev.vars`）并填入了正确的值
2. 部署环境：确认使用 `wrangler pages secret put`（不是 `wrangler secret put`）
3. 验证 secret 已生效：`wrangler pages secret list`
4. 在 Cloudflare Dashboard → Workers & Pages → 你的项目 → Settings → Environment variables 确认变量存在

**Q: 后台管理页面无法登录**

A: 检查 secret 是否正确设置：`wrangler secret list`

**Q: 前台显示默认链接而非后台设置的链接**

A: 确认 wrangler.toml 中 KV namespace id 是否正确，且已点击保存。

**Q: 如何重置 KV 数据**

A: Cloudflare Dashboard → Workers & Pages → KV → NAV_LINKS → 删除 `links` 和 `settings` 键。
EdgeOne：控制台 → 存储 - KV → 命名空间详情 → 删除 `links` 与 `settings` 记录。

**Q: EdgeOne 上控制台显示 KV 里没有数据，是不是没绑定成功？**

A: **不是。**「KV 里没数据」与「KV 未绑定」是两件事。以 `/api/health` 的
`storageBound` 与 `storageReadable` 为准——两者为 `true` 就说明绑定与读写都正常，
只是还没写入过数据（首次保存链接后才会出现 `links` / `settings` 键）。

**Q: EdgeOne 后台保存链接报「KV 存储未绑定」，但 health 显示已绑定**

A: 说明那次请求跑的是**旧版本代码**。在 EdgeOne 控制台**重新部署**
（触发一次构建），确保部署到最新提交后再试。

**Q: 两个平台（Cloudflare / EdgeOne）会互相影响吗？**

A: 不会。`_worker.js` 供 Cloudflare，`edge-functions/` 供 EdgeOne，
各自独立、代码来源同为 `shared/`。同一个仓库可同时部署到两处。

---

## 🔄 更新日志

### v1.5.0 (2026-12) — 契约级重构

**核心修复**

- 🐛 **修复后台保存后首页仍显示旧数据**：原来 `PUT` 只清除接口缓存，HTML 里注入的
  `__BOOT__` 仍是最长 60s 的旧值，而前端优先用它渲染 → 用户以为没保存成功。
  现在 `PUT` 会**同时清除接口缓存与 HTML 缓存**。

**结构统一（消除重复实现）**

- ➕ 新增 `shared/cache.js`：静态资源与 API 响应共用同一套缓存原语
  （`cacheStore` / `cacheKey` / `readCache` / `storeCache` / `purgeCache`）。
  此前 `_worker.js` 与 `api.js` 各写一套 `caches.default` 逻辑。
- 🔁 `shared/storage.js` 新增 `probeStorage()`：**唯一探测入口**，
  `getStore()` 与 `/api/health` 诊断共用同一次探测。
  此前 `api.js` 里另有一份 `hasKvMethods` + 一份 `storageSources` 手工拼装（三处近似判断）。
- 🔁 `_worker.js` 的 `injectBoot` 改走 `getStore()`，不再直读 `env.NAV_LINKS`。
  此前存储抽象在首屏注入处被绕过，绑定名一变就静默失效。
- 🔁 默认数据只在 `shared/core.js` 定义一份：`scripts/build.js` 构建时提取为
  `__NAV_DEFAULTS__` 注入前端，`admin.js` / `index.html` 不再各抄副本。

**移除的废弃与冗余**

- ❌ `storage.js` 的 `getKV` 导出（无任何调用方）
- ❌ `api.js` 的 `hasKvMethods`（与 `storage.js` 的 `isKvLike` 重复）
- ❌ `_worker.js` 的 `notFound()` 手写 JSON（改用 `api.js` 的 `json()`）
- ❌ `BLOCKED_FILES` 里已不存在的 `/wrangler.workers.toml`
- ❌ `index.html` 重复的 `// 3) 后台刷新` 注释
- ❌ `/api/health` 的 `kv` / `kvBound` / `kvReadable` / `kvProbeValue` 兼容字段
  —— **破坏性变更**，统一改用 `storageDriver` / `storageBound` / `storageReadable` / `storageProbeValue`

**构建脚本**

- `stripModuleSyntax` 支持跨行 `import`（原正则只匹配单行，脆弱）
- 默认数据用 `import()` 读取 `core.js` 获得，不再正则解析源码
- 拼接顺序：`core → storage → cache → api`

**验证**

| 项 | 结果 |
|---|---|
| 存储驱动单测（KV / ESA / EdgeOne / 优先级 / 误配跳过 / 全缺失） | 17/17 |
| API 端点回归（7 端点 + 401/405/404 + OPTIONS + 安全拦截） | 16/16 |
| EdgeOne 产物运行时（全局绑定形态） | 11/11 |
| 前端功能（首页/主题/后台增删改/数据联动） | 16/16 |
| 移动端（iPhone 14 / Pixel 7 / 无 JS） | 11/11 |
| Cloudflare 打包 `--dry-run` | 通过 |
| 构建幂等 | 通过 |

### v1.4.1 (2026-12)

- ⚡ **API 边缘缓存**：`GET /api/links`、`GET /api/settings` 响应写入 Cache API
  - 缓存命中不读存储，EdgeOne Blob 场景从 ~1.3s 降至 ~0.2s
  - `PUT` 保存后主动清除缓存；`max-age=0, s-maxage=60` 只让边缘缓存，
    浏览器不缓存，后台改完立即生效
  - 响应头 `X-Edge-Cache: HIT/MISS` 便于诊断
- 🔍 定位 EdgeOne API 延迟根因：**不是 Blob 慢**（最快 200ms，快于 KV 的 285ms），
  而是 Blob「最终一致」模型下边缘缓存未命中要回源（~1.3s）；导航站访问频率低导致缓存难热

### v1.4.0 (2026-12)

- 💾 新增 **Blob 存储后端**（参考 OpenList-Worker 的驱动设计）：
  - **ESA Blob**（阿里云，binding 形态）：`get()` 返回对象需 `.text()`，写入用 `.put()`
  - **EdgeOne Blob**（腾讯云，SDK 形态）：依赖 `@edgeone/pages-blob`，写入用 `.set()`
  - 统一抽象到 `shared/storage.js`，业务代码只认 `get / put / delete`
- 🔀 **固定优先级自动探测**：KV → ESA Blob → EdgeOne Blob → 默认数据
  （不做成可配置项，避免环境变量膨胀）
- 🛡️ 接口校验 `isKvLike`/`isBlobLike`：绑定名被误配成字符串时跳过，不会报
  `xxx.get is not a function`
- 🔍 `/api/health` 新增 `storageDriver` / `storageSources` 字段，逐项报告各后端形态
- ⚙️ EdgeOne Blob SDK 用**变量形式动态 import**，让打包器跳过静态解析，
  保证 Cloudflare 构建不受影响（缺包时运行时降级）

### v1.3.0 (2026-12)

**架构：三平台统一内核**

- ☁️ 新增 Cloudflare Workers 部署支持（此前仅 Pages），与 Pages **共用同一份 `_worker.js`**
- 🔧 业务逻辑收敛到 `shared/api.js`（路由表 + 7 端点 + 统一错误处理），三平台完全共享
- 📦 EdgeOne 入口由 5 个分散文件（1315 行）合并为 1 个 catch-all `[[default]].js`（411 行），
  消除 4 份重复适配层
- ⚙️ `wrangler.toml` 一份配置同时支持 Pages 与 Workers：
  `main` + `[assets] binding = "STATIC"`（用非保留名 `STATIC` 规避 Pages 的 `ASSETS` 冲突），
  `_worker.js` 内 `env.STATIC || env.ASSETS` 双兼容
- 🧹 `_worker.js` 413 → 96 行（薄入口）、`scripts/build.js` 576 → 79 行
  （不再生成 `_worker.js`，只生成 EdgeOne 产物 + 前端注入）
- 🛡️ 新增 `_worker.js` 敏感路径拦截：`/shared/`、`/scripts/`、`wrangler.toml` 等
  不再随站点对外提供（`.assetsignore` 对 Pages Git 集成不生效，需代码层兜底）
- ✨ 405/404 语义修正：路径存在但方法不支持返回 405，路径不存在返回 404
- 📝 新增 `deploy:pages` / `deploy:workers` 脚本

### v1.2.0 (2026-11)

- ☁️ 新增腾讯云 EdgeOne Makers 部署支持（`edge-functions/` + `edgeone.json`）
- 🔧 代码结构：后端逻辑收敛到 `shared/core.js`，前端公共层收敛到 `shared/frontend.js`
  （存储键 / 接口路径 / 主题），统一由 `npm run build` 生成到两平台产物与两个页面，
  消除「同一存储键多处硬编码」导致的改 A 坏 B
- 🔍 `/api/health` 升级为部署自诊断：自述 KV 绑定形态、读写权限、环境变量就位情况
- 🐛 EdgeOne KV 取值兼容「全局变量」与「context.env」两种注入形态，并校验值确为 KV 对象
- ⚡ 首屏：Worker 注入链接数据到 HTML（首访免等接口）、Cache API 边缘缓存、
  CSP 阻断统计脚本、移除 103KB 自托管字体（总传输 135KB → 32KB）
- 🐛 修复有缓存路径卡片不可见（禁用入场动画未恢复 opacity）
- 🐛 修复后台改链接后首页需刷新两遍（no-store + 更新时间戳失效缓存）

### v1.1.0 (2025-07)

- 🛡️ 移除硬编码默认凭据，强制环境变量配置
- 🛡️ 全链路 XSS 防护（escapeHtml + 服务端清理）
- 🛡️ 登录速率限制（8次/分钟/IP）
- 🛡️ 服务端令牌验证 + URL 合法性校验
- ⚡ 延迟加载优化：背景/一言异步，首屏优先
- 🎯 胶囊链接文字居中
- 🎨 危险按钮样式匹配 design.md 规范
- 🧹 清理 package.json 冗余依赖
- 📄 添加 MIT LICENSE 文件

### v1.0.0 (2024-01)

- 🎉 初始版本发布
- ✅ 导航页面 + 后台管理 + KV 存储 + JWT 认证

---

## 📄 许可证

[MIT](LICENSE)

---

## 👤 作者

**临渊羡鱼**

- 博客：[blog.fnosi.top](https://blog.fnosi.top)
- GitHub：[jeio258/nav-iyqi](https://github.com/jeio258/nav-iyqi)

---

⭐ 如果这个项目对你有帮助，请给一个 Star！
