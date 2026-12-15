# Proto runtime — MCP, Design System và Skills: cách agent hoạt động

Tài liệu này gom trong một chỗ ba cơ chế mà Workbench agent dựa vào để làm việc chính xác:
**MCP connectors** (công cụ bên ngoài), **Design System** (token/component/asset của thương hiệu),
và **Skills** (quy trình chuyên môn). Mọi mô tả dưới đây đối chiếu trực tiếp với code hiện tại
trong repo `proto.dsgn`.

## 0. Sơ đồ tổng quan

```
Người dùng khai báo / import một lần
  ├─ MCP servers        → .od/mcp-config.json (+ OAuth token ở .od/mcp-tokens.json)
  ├─ Design Systems     → .od/design-systems/<id>/ (gói đã chuẩn hoá)
  └─ Skills             → .od/skills/<name>/SKILL.md

Mỗi lượt chạy agent (Workbench), daemon + web lắp ngữ cảnh theo các lớp:
  1. Prompt ngữ cảnh (web):   DS context (DS-CONTEXT → tokens…) + Skill đã chọn tay
  2. Prompt hint (daemon):    đường dẫn thư mục project + thư mục DS + catalog Skills (auto-discover)
                              + catalog MCP đã kết nối
  3. Cấu hình tool lúc spawn:  MCP servers → Codex (-c mcp_servers.*) / Claude Code (--mcp-config)
  → Agent tự đọc file, tự gọi MCP tool, tự chọn skill khi khớp việc, sinh file → commit + sync đĩa.
```

Điểm cốt yếu: **agent không tự biết gì sẵn**. Cái nó dùng được quyết định hoàn toàn bởi những
gì daemon/web nhúng vào prompt và cấu hình spawn ở lượt chạy đó.

---

## 1. MCP (Model Context Protocol)

Proto đóng vai **MCP client**: daemon giữ cấu hình + token, và khi spawn agent sẽ "cắm" các
MCP server đã kết nối vào phiên của agent để model gọi được tool của chúng (tìm pattern trên
Mobbin, đọc PRD từ Notion, lấy issue từ Linear/Jira, ghi chú từ Granola…).

### 1.1 Lưu trữ cấu hình

File `<dataDir>/mcp-config.json` (thực tế ở bản local: `~/projects/proto.dsgn/.od/mcp-config.json`),
dạng `{ "servers": [ … ] }`. Mỗi server (`McpServerConfig`, `apps/daemon/src/mcp-config.ts`):

| Trường | Ý nghĩa |
|---|---|
| `id` | Slug `[a-z0-9][a-z0-9_-]{0,63}` — chảy vào tên config/argv của agent |
| `label`, `templateId` | Nhãn hiển thị / template gốc đã tạo server này |
| `transport` | `stdio` (lệnh local) · `sse` · `http` (Streamable HTTP từ xa) |
| `enabled` | Chỉ server `enabled` mới được truyền xuống agent |
| `authMode` | `none` hoặc `oauth`; nếu trống thì tự suy từ URL (`inferMcpAuthModeForUrl`) |
| `command`, `args`, `env` | Dành cho transport `stdio` |
| `url`, `headers` | Dành cho transport `http`/`sse`; `headers.Authorization` ghim tay sẽ thắng token OAuth |

Schema cố tình bám `.mcp.json` của Claude Code / Cursor để copy-paste qua lại không cần dịch.

**Templates có sẵn:** ~45 preset trong `MCP_TEMPLATES` (mục *Add MCP server*), gồm các connector
HTTP + OAuth cho design/product context — Granola, Notion, Linear, Miro, Jira, **Mobbin** —
cùng nhóm tạo ảnh (Higgsfield, Pollinations, Fal.ai…), Figma (`figma-context`, `figma-use`),
shadcn/ui, biểu đồ, xuất bản… Template chỉ là khung khai báo sẵn `url/command/envFields`;
user vẫn tự thêm/sửa server bất kỳ.

### 1.2 OAuth do daemon sở hữu (không qua terminal)

Luồng (`apps/daemon/src/mcp-routes.ts`, `apps/daemon/src/mcp-oauth.ts`):

1. `POST /api/mcp/oauth/start { serverId }` — daemon discover protected-resource metadata và
   authorization server của upstream; đăng ký client bằng **Dynamic Client Registration (DCR)**
   hoặc **Client ID Metadata Document (CIMD)** — Proto khai báo `client_name: "Proto"` + `logo_uri`
   (logo XOR Frames) tại `apps/web/public/mcp-oauth-client.json`; tạo PKCE verifier/challenge + `state`.
2. `GET /api/mcp/oauth/callback` (endpoint public, provider redirect về) — đổi `code` lấy token,
   lưu ở `<dataDir>/mcp-tokens.json` (chmod 0600), khoá theo server id. Trang kết quả hiển thị logo Proto.
3. Token hết hạn được **refresh tự động lúc spawn** (`isTokenExpired` + refresh token) trước khi tiêm.
4. `GET /api/mcp/oauth/status`, `POST /api/mcp/oauth/disconnect` để xem/trạng thái và thu hồi.

Header do user ghim tay (`Authorization` khác rỗng) luôn thắng Bearer OAuth; giá trị Authorization
trống bị bỏ qua để không chặn token hợp lệ.

### 1.3 Truyền xuống agent lúc spawn — quan trọng nhất

Không phải cứ "Connected" trong UI là agent dùng được; server chỉ được truyền khi đạt điều kiện
**connected** (`apps/daemon/src/routes/workbench-local.ts`):

```
connected = enabled && (transport === 'stdio'
                         || còn OAuth access token chưa hết hạn
                         || có header Authorization ghim tay)
```

Theo từng runtime:

| Runtime | Cách truyền MCP | Ghi chú |
|---|---|---|
| **Codex CLI** (Workbench) | `-c mcp_servers.<id>.command/args/url` và `http_headers` (kèm Bearer OAuth) inline theo từng lượt `codex exec` | Hỗ trợ cả stdio lẫn http/sse |
| **Claude Code** (Workbench) | Ghi file `.mcp.json` tạm (`buildClaudeMcpJson` + Bearer) → `--mcp-config <file>`, xoá sau run | Định dạng chuẩn Claude Desktop/Cursor |
| **Antigravity** (Workbench) | **Chưa được truyền MCP config** | Chỉ nhận được *catalog hint* dạng text trong prompt (xem 1.4) |
| Claude Code (main chat / `server.ts`) | `.mcp.json` ở project cwd | |
| ACP agents (Hermes, Kimi…) | `buildAcpMcpServers` | **Chỉ stdio** — http/sse bị loại vì ACP hiện chỉ mô hình hoá stdio |
| OpenCode / MiMo | `OPENCODE_CONFIG_CONTENT` (env var JSON inline) | Không ghi vào global config của user |

Song song với cấu hình tool, daemon luôn nhúng một dòng **catalog hint** vào prompt Workbench:

> `Connected MCP connectors available via your MCP tools: Mobbin (mobbin), Granola (granola). Use their MCP tools directly when the user asks…`

### 1.4 Cách user sử dụng sau khi kết nối

1. Mở **Settings → External MCP servers** (hoặc panel MCP trong Workbench), chọn template
   (ví dụ Mobbin) → *Connect* → duyệt OAuth trên trình duyệt. Xong là token nằm phía daemon,
   agent tự dùng được từ lượt chat sau — **không cần chạy lệnh terminal nào**.
2. Ra lệnh bằng ngôn ngữ tự nhiên: *"Dùng Mobbin tìm màn hình checkout của Shopee/Grab rồi
   dựng lại theo Design System My VNPT"*. Agent tự gọi MCP tool search/lấy reference.
3. Hoặc dán thẳng link Mobbin / tên app / flow vào chat khi muốn bám đúng một reference cụ thể.

Điều kiện tiên quyết: server phải `enabled` và (với OAuth) token còn hạn — token hết hạn mà
refresh thất bại thì server bị loại khỏi danh sách connected của lượt đó một cách âm thầm.

### 1.5 Endpoints MCP

| Endpoint | Mục đích |
|---|---|
| `GET /api/mcp/servers` | Danh sách server đã lưu + templates |
| `PUT /api/mcp/servers` | Lưu toàn bộ cấu hình servers |
| `POST /api/mcp/oauth/start` / `GET /api/mcp/oauth/callback` | Bắt đầu / hoàn tất OAuth |
| `GET /api/mcp/oauth/status`, `POST /api/mcp/oauth/disconnect` | Trạng thái / thu hồi token |
| `GET /api/mcp/install-info`, `/install/codex(/status)` | Cài MCP vào Codex CLI của máy |

---

## 2. Design System

### 2.1 Vòng đời import (một lần, phía daemon)

Nguồn vào: GitHub repo (clone + stream tiến độ SSE, có nút Cancel), thư mục local, upload, npm, shadcn.
Bộ quét (`apps/daemon/src/design-systems/import.ts`) trích xuất từ source:

- **CSS variables** từ mọi file `.css/.scss/.sass/.less`.
- **JSON/ZIP tokens** (`token-sources.ts`): Figma inventory JSON (`{ tokens: [...] }`, chọn đúng
  *mode* thương hiệu theo tên hiển thị/README), Style Dictionary / DTCG (`$value`, `value+type`),
  và ZIP chứa collection (kể cả ZIP lồng ZIP). Alias được resolve về giá trị cụ thể.
- **Components**: file `Button/Input/Card…tsx` trong `components|ui|primitives/`, hoặc danh sách
  component page từ inventory Figma nếu repo là docsite.
- **Asset inventory**: metadata (path/size/kind) của mọi image/vector/font trong cây source.

Sau đó token được bind vào schema chuẩn (`token-contract.ts`): khớp tên chính xác → khớp theo
role hint (`brand/primary` → `--accent`…) → fallback mặc định (được đánh dấu rõ trong report).

**Gói DS sinh ra** trong `.od/design-systems/<id>/`:

| File | Vai trò |
|---|---|
| `tokens.css` | Schema tokens đã resolve (gồm cả fallback) |
| `tokens.source.css` | **Toàn bộ token gốc verbatim** (tên + giá trị thật của hãng) |
| `design-tokens.json` | Bindings + report chất lượng (nguồn của từng token, độ tin cậy) |
| `tailwind-v4.css` | `@theme` suy ra từ `tokens.css` |
| `DESIGN.md` | Đặc tả tổng quan + danh sách token/component |
| `DS-CONTEXT.md` | **Bản brief cho agent** (xem 2.3) |
| `USAGE.md`, `components.html`, `components.manifest.json` | Hướng dẫn dùng + fixture tỉ lệ/state |
| `assets.manifest.json` | Inventory asset của source (path/size/kind) |
| `preview/`, `source/` | Trang xem trước + bằng chứng trích xuất |
| `assets/`, `fonts/` | Chỉ gồm **subset đã copy**: file tên logo/icon/brand/mark/avatar và font (≤2MB/file) |

`metadata.json` được ghi `status: "published"` để link vào project được ngay sau import.
Gói cũ import trước cơ chế này **cần import lại** thì mới có `DS-CONTEXT.md`/`assets.manifest.json`.

### 2.2 Liên kết DS với project

Trong Workbench, cột **Resources → Design systems**: bấm vào một DS để link
(`PATCH /api/projects/:id { designSystemId }`), bấm thùng rác để xoá (đang link thì tự unlink).
Daemon resolve thư mục DS trên đĩa theo project
(`designSystemDir(projectId)` → `.od/design-systems/<id>`) mỗi lượt chạy.

### 2.3 Agent đọc DS bằng hai kênh song song

**Kênh 1 — nhúng vào prompt (web, `agent-run.ts` → `loadDesignSystemAgentContext`):**
thứ tự ưu tiên khi tải có ngân sách ký tự riêng (tổng trần 36.000):

1. `DS-CONTEXT.md` (brief: schema token đã resolve, token fallback được đánh dấu, typography,
   danh mục component, asset nào đã copy / chỉ có trong source repo)
2. `tokens.source.css` → `tokens.css` → `tailwind-v4.css`
3. `USAGE.md`, `components.html`, `design-tokens.json`, tối đa 3 snippet component trong `source-evidence/components/`
4. Block tóm tắt `assets.manifest.json` (tổng số asset + các logo/icon/font đáng chú ý)

Kèm chỉ thị cứng: copy biến vào `:root` của stylesheet, chỉ tham chiếu `var(--…)`, không hard-code
giá trị thương hiệu ngoài `:root`, không bịa tên token, chỉ dùng asset đã copy. Nếu DS đã link mà
tải ngữ cảnh thất bại, lượt chạy **bị chặn với lỗi rõ ràng** thay vì vẽ bừa bằng mặc định.

**Kênh 2 — đường dẫn trên đĩa (daemon, `workbench-local.ts`):** prompt luôn chứa hint
`Linked Design System "<id>" files on disk: <thư mụcDS>` để agent tự đọc bất kỳ file nào
(token/component thực tế) khi cần sâu hơn phần đã nhúng.

### 2.4 Asset & font — điểm dễ lỗi nhất

- Chỉ asset **đã copy** vào `assets/`/`fonts/` của gói mới tham chiếu như file local được.
  Hàng nghìn ảnh gallery trong source repo chỉ nằm trong `assets.manifest.json` dạng metadata.
- Tên font trong token (ví dụ Inter Tight) chỉ render đúng nếu file font thật nằm trong
  danh sách *Copied fonts* ở `DS-CONTEXT.md`; ngược lại trình duyệt rơi về font dự phòng trong stack.

### 2.5 Giới hạn đã biết

- Component "pattern" từ các repo docsite thường là **tên + spec** chứ không phải mã component
  dùng lại nguyên văn; tỉ lệ/state lấy từ `components.html` do importer sinh theo token.
- DS nhiều *mode* (brand/light/dark): importer chọn mode theo gợi ý tên/README; mode còn lại
  vẫn nằm trong `tokens.source.css` nếu tên không trùng.
- Nội dung nhúng vào prompt có trần ký tự: file token rất lớn sẽ bị cắt theo thứ tự ưu tiên trên.

---

## 3. Skills

### 3.1 Lưu trữ và hiển thị

Skills là thư mục chứa `SKILL.md` (frontmatter `name`/`description` + nội dung quy trình) kèm
file tham chiếu tuỳ chọn. Bản local hiện tại: `~/.od/skills/` (19 skill UI/UX từ Mew-Design:
`baseline-ui`, nhóm `better-*`, `ui-ux-pro-max`, `stageshow`, …).

`listSkills()` quét thư mục user trước, built-in sau. Ở API/UI: skill `source: 'user'` luôn được
giữ; skill built-in phải qua lọc `isPrototypeSkill` (`GET /api/skills`, `fetchSkills`) — đây là
lớp từng khiến skill user bị ẩn nhầm trước đây và đã được nới cho `source === 'user'`.

Endpoint liên quan: `GET /api/skills`, `GET /api/skills/:id`, `GET /api/skills/:id/files`,
`GET /api/skills/:id/assets/*`, `POST /api/skills/import`, `POST /api/skills/install`,
`PUT/DELETE /api/skills/:id` (xoá chỉ áp dụng skill custom).

### 3.2 Hai cách agent dùng skill

**a) Chọn tay (explicit)** — click skill ở cột Resources hoặc gõ `/` trong composer.
Web nạp `SKILL.md` (≤14.000 ký tự) + tối đa 2 file tham chiếu `.md`/`.txt` đi kèm
(≤2.500 ký tự/file) nhúng thẳng vào prompt kèm chỉ thị "MUST follow". Nạp thất bại → chặn lượt chạy.

**b) Auto-discover (progressive disclosure)** — bản chất của skills nằm ở đây:
daemon nhúng **mục lục rẻ** vào MỌI prompt Workbench, gồm với mỗi skill: tên, **đường dẫn tuyệt đối
tới `SKILL.md`**, và mô tả rút gọn ≤160 ký tự, kèm chỉ thị *"chỉ đọc SKILL.md khi yêu cầu khớp rõ
ràng; bỏ qua skill không liên quan"*. Nghĩa là skill **không** bị nhồi toàn văn vào mọi lượt
(tốn token, loãng prompt); agent tự đọc đúng skill khi đúng việc — ví dụ yêu cầu animation →
`better-motion`, kiểm tra tương phản → `better-colors`, rà soát flow → `design-os-code2flow`
(nếu có). Chọn tay chỉ để ép dùng một skill đích danh.

### 3.3 Quản lý

Cột Resources liệt kê skills, click để bật/tắt cho lượt chạy, hover để xoá (skill custom, có hộp
thoại xác nhận). Thêm skill mới bằng cách đặt thư mục vào `.od/skills/` hoặc qua API import/install;
skill user thêm vào không bị bộ lọc `isPrototypeSkill` ẩn mất.

---

## 4. Một lượt chạy Workbench lắp ngữ cảnh như thế nào

1. **Composer (web):** chọn agent (Codex/Claude/Antigravity), skill chọn tay (nếu có);
   project đã link DS ở Resources.
2. **Web (`agent-run.ts`):** tải DS context + skill đã chọn kèm ngân sách ở mục 2.3/3.2a;
   đính kèm sau phần hướng dẫn trang hiện tại.
3. **Daemon (`workbench-local.ts`):** bổ sung hint thư mục project trên đĩa (auto-sync khi commit,
   chạy git trong đúng repo này khi user yêu cầu), hint thư mục DS, **catalog skills auto-discover**,
   và **catalog MCP đã kết nối**; lọc connected MCP theo điều kiện ở 1.3.
4. **Spawn:** Codex nhận `-c mcp_servers.*` + Bearer; Claude Code nhận `--mcp-config` tạm;
   Antigravity chỉ nhận prompt text (chưa có MCP config).
5. **Sau run:** file thay đổi được commit thành bản mới của Page, đồng bộ ra thư mục local
   `Proto Projects/<Tên project>/`, và thông báo hệ thống hiển thị dạng toast góc dưới-phải
   tự ẩn (`system-toast`).

## 5. File & đường dẫn quan trọng

| Vị trí | Vai trò |
|---|---|
| `.od/mcp-config.json` | Servers MCP user khai báo |
| `.od/mcp-tokens.json` | OAuth access/refresh token (0600) |
| `.od/design-systems/<id>/` | Gói DS đã import (mục 2.1) |
| `.od/skills/<name>/SKILL.md` | Skills của user |
| `apps/daemon/src/mcp-config.ts` / `mcp-routes.ts` / `mcp-oauth.ts` / `mcp-tokens.ts` | Lõi MCP phía daemon |
| `apps/daemon/src/design-systems/{import,token-sources,token-contract}.ts` | Import + trích token DS |
| `apps/daemon/src/routes/workbench-local.ts` | Lắp hint + spawn agent Workbench (MCP/skills/DS) |
| `apps/daemon/src/routes/static-resource.ts` | API skills + import DS (kèm tiến độ SSE) |
| `apps/web/app/_workbench/agent-run.ts` | Nạp DS/skill context vào prompt (phía web) |
| `apps/web/app/_workbench/{project-resources,mcp-connectors-panel}.tsx` | UI quản lý Resources/MCP |

## 6. Checklist vận hành

- **Kết nối MCP mới:** Settings → External MCP servers → Connect (OAuth) → chat thử một lệnh
  nhắc tới connector đó. Nếu agent không thấy tool, kiểm tra server có `enabled` và token còn hạn.
- **Import DS mới:** import từ GitHub/local → kiểm tra gói có `DS-CONTEXT.md` + `tokens.source.css`
  → link vào project ở Resources → tạo Page mới để agent vẽ theo token thật
  (Page cũ đã dựng bằng palette cũ không tự đúng lại).
- **Thêm skill mới:** thả thư mục vào `.od/skills/` (hoặc import qua UI) → agent tự thấy trong
  catalog auto-discover từ lượt chạy sau; muốn ép dùng thì chọn ở Resources hoặc gõ `/<tên-skill>`.
- **Server local:** luôn khởi động bằng `--port 52719` để giữ một link web cố định duy nhất
  (`http://127.0.0.1:52719/`); file `start-proto.command` trên Desktop đã đóng gói sẵn việc này.
