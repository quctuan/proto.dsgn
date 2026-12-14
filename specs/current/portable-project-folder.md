# Portable Self-Contained Project Folder Spec

- **Status:** Implementing
- **Owner:** Product Design & Daemon/Web Engineering
- **Audience:** Product Designers (Phần 1) & Engineers (Phần 2)

---

## Phần 1 — Trải nghiệm & Hành vi sản phẩm (Product Spec)

### 1. Mục tiêu
Mỗi project trong Proto phải là **một thư mục (folder) độc lập, tự chứa** trên máy người dùng:
- Khi tạo project mới → Proto tự động tạo ngay một folder cho project đó.
- Toàn bộ nội dung dự án (các file thiết kế, hình ảnh, asset, hồ sơ dự án và **toàn bộ lịch sử chat với AI**) đều nằm gọn bên trong folder này.
- Khi đổi sang thiết bị mới (hoặc cài lại ứng dụng): chỉ cần copy các folder project vào thư mục lưu project của Proto trên máy mới rồi mở Proto lên → toàn bộ project sẽ tự xuất hiện với đầy đủ file thiết kế và lịch sử hội thoại, tiếp tục làm việc được ngay mà không cần tài khoản cloud hay thao tác nhập thủ công.

### 2. Nguyên tắc thiết kế
1. **Folder là nguồn sự thật (Folder as Source of Truth):** Mọi dữ liệu tạo nên một project đều được ghi trực tiếp vào folder của project đó. Cơ sở dữ liệu nội bộ của app (`app.sqlite`) chỉ đóng vai trò làm mục lục để tìm kiếm và hiển thị nhanh — nếu xoá hoặc tạo mới ở máy khác, Proto tự dựng lại mục lục từ các folder trên đĩa.
2. **Tự chứa & Di động (Portable):** Không lưu các đường dẫn tuyệt đối đặc thù của máy cũ bên trong hồ sơ di động; khi copy sang máy khác hoặc đổi hệ điều hành (macOS ↔ Windows ↔ Linux), Proto tự nhận diện vị trí mới.
3. **Không làm nhiễu không gian thiết kế:** Dữ liệu nội bộ của Proto nằm trong thư mục ẩn `.open-design/` bên trong folder project, tự động ẩn khỏi danh sách Design Files, không lọt vào bản xuất `.zip` bàn giao, và không gây reload khung preview khi lưu lịch sử chat.
4. **Không xâm phạm repo code của người dùng:** Các thư mục code bên ngoài được liên kết bằng tính năng *Import Folder* (`importedFrom: 'folder'`) vẫn thuộc toàn quyền quản lý của người dùng và **không** bị tự động ghi thư mục `.open-design/`.
5. **Tương thích ngược & Chuyển đổi không mất dữ liệu:** Các project đã tạo từ phiên bản cũ sẽ tự động được bổ sung file hồ sơ và lịch sử chat vào folder của chúng khi Proto khởi động lần đầu sau khi nâng cấp.

### 3. Cấu trúc một thư mục Project
```text
<Thư mục chứa project>/<project-id>/
├── index.html, styles.css, assets/...   # File thiết kế & tài nguyên của người dùng
└── .open-design/                        # Hồ sơ nội bộ (ẩn khỏi Design Files & ZIP export)
    ├── project.json                     # Hồ sơ project (tên, ngày tạo, skill, design system, metadata)
    └── conversations.json               # Toàn bộ cuộc hội thoại & lịch sử tin nhắn AI
```

### 4. Hành vi người dùng theo từng tình huống

| Tình huống | Hành vi mong muốn |
|---|---|
| **Tạo project mới** (ở vị trí mặc định hoặc thư mục tự chọn) | Tạo ngay thư mục project trên đĩa kèm `.open-design/project.json` và `.open-design/conversations.json` ngay cả khi chưa tạo file thiết kế đầu tiên. |
| **Đổi tên / sửa cài đặt project** (tên, skill, design system, custom instructions, Trash) | Cập nhật đồng thời vào `.open-design/project.json`. |
| **Nhắn tin & chạy AI** (gửi prompt, AI trả lời xong, tạo/đổi tên/xoá/fork cuộc hội thoại) | Tự động lưu bản ghi hội thoại mới nhất vào `.open-design/conversations.json` theo cơ chế ghi nguyên tử (không làm hỏng file nếu app tắt đột ngột). |
| **Copy folder sang máy mới rồi mở Proto** | Khi Proto khởi động, daemon tự động quét cả thư mục mặc định lẫn các Project Locations đã cấu hình, nhận diện các folder chưa đăng ký và khôi phục nguyên vẹn project + lịch sử chat. |
| **Copy folder trong lúc Proto đang mở** | Người dùng bấm **Rescan** trong *Settings → Project locations* (hoặc chạy `od project locations scan`) để nhận ngay project mới mà không cần khởi động lại app. |
| **Đổi tên folder project bằng Finder/Explorer** (trong External Project Location) | Khi quét lại, Proto vẫn nhận ra project nhờ ID trong `.open-design/project.json`. Nếu folder cũ đã đổi tên (đường dẫn cũ không còn), Proto tự cập nhật đường dẫn mới mà không mất lịch sử. |
| **Trùng ID project** (ví dụ nhấn Cmd+D nhân bản folder bằng Finder) | Nếu ID trong `project.json` đã thuộc về một folder *khác* vẫn đang tồn tại trên đĩa, Proto không ghi đè project gốc mà bỏ qua và ghi rõ lý do trong kết quả scan (`skipped`). |
| **File lịch sử chat thiếu hoặc hỏng** | Proto vẫn khôi phục project cùng toàn bộ file thiết kế và tạo một cuộc hội thoại trống mới; không bao giờ làm sập quá trình khởi động app. |
| **Gỡ một Project Location khỏi Settings** | Chỉ ẩn các project thuộc vị trí đó khỏi danh sách (unmount), **không** xoá file trên đĩa và giữ nguyên dữ liệu để gắn lại bất cứ lúc nào. |
| **Làm việc nhóm qua Git** (team dùng chung 1 repo Git) | Mỗi member cài Proto trên máy mình, app tự sinh thư mục `Proto Projects` trên device. Team clone **một repo Git dùng chung** về máy (bất kỳ vị trí nào), đặt thư mục project nằm trong repo đó rồi thêm thư mục đó làm Project Location. Khi cần đồng bộ: nói Agent “push lên Git” (hoặc bấm **Push to Git** / chạy `od project locations git push`) để đưa toàn bộ project lên repo làm “bộ nhớ online” chung; member khác chạy **Pull latest** (`od project locations git pull`, hoặc `git pull` trong terminal rồi bấm **Rescan**) để nhận toàn bộ project mới nhất — gồm cả thay đổi của project đã có (tên, cài đặt, lịch sử chat), không chỉ project mới. |
| **Pull khi chưa push / xung đột** | Pull chỉ dùng fast-forward: nếu nhánh local đã đi trước hoặc bị phân kỳ, Proto dừng lại và báo lỗi rõ ràng, **không** tự merge ép buộc, không force-push bao giờ. Push chỉ gom đúng thư mục project của Proto, không quét các thay đổi ngoài thư mục đó trong repo. |
| **Xoá vĩnh viễn một project** | Với project do Proto quản lý (built-in hoặc project-location), xoá cả bản ghi lẫn folder để project không tự "sống lại" ở lần quét kế tiếp. Với thư mục code bên ngoài (*Import Folder*), chỉ gỡ khỏi Proto, không xoá folder gốc của người dùng. |

---

## Phần 2 — Technical Contract & Implementation Architecture

### 1. On-Disk Formats (`.open-design/`)

#### 1.1 `.open-design/project.json` (`ProjectManifest`, `schemaVersion: 1`)
Backward-compatible extension of the existing `ProjectManifest`:
```ts
export interface ProjectManifest {
  schemaVersion: 1;
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  skillId?: string | null;
  designSystemId?: string | null;
  customInstructions?: string | null;
  pendingPrompt?: string | null;
  trashedAt?: number | null;
  metadata?: PortableProjectMetadata | null;
}
```
- **Excluded from `metadata` on disk** (machine-local or daemon-internal): `baseDir`, `linkedDirs`, `projectLocationId`, `importedFrom`, `fromTrustedPicker`, `orchestratorWorkspace`, `_commentFiles`, `localCatalogScopes`, `scenarioBinding`, `strategyBinding`, `exampleBinding`.
- Atomic write: write to `.open-design/project.json.<tmp>` then `rename()` over `.open-design/project.json`.

#### 1.2 `.open-design/conversations.json` (`ProjectConversationsSnapshot`, `schemaVersion: 1`)
```ts
export interface PortableChatMessage {
  id: string;
  role: string;
  content: string;
  agentId?: string | null;
  agentName?: string | null;
  runStatus?: 'succeeded' | 'failed' | 'canceled' | null;
  events?: unknown[];
  attachments?: unknown[];
  commentAttachments?: unknown[];
  producedFiles?: string[];
  traceObjectFiles?: string[];
  feedback?: unknown;
  preTurnFileNames?: string[];
  sessionMode?: 'design' | 'chat' | 'plan' | null;
  forkedInto?: { title: string; conversationId: string } | null;
  cancelOrigin?: string | null;
  createdAt: number;
  startedAt?: number | null;
  endedAt?: number | null;
}

export interface PortableConversation {
  id: string;
  title: string | null;
  sessionMode: 'design' | 'chat' | 'plan';
  createdAt: number;
  updatedAt: number;
  messages: PortableChatMessage[];
}

export interface ProjectConversationsSnapshot {
  schemaVersion: 1;
  projectId: string;
  updatedAt: number;
  conversations: PortableConversation[];
}
```
- Ephemeral run pointers (`runId`, `lastRunEventId`, `agent_sessions` native CLI handles) are deliberately excluded; non-terminal `runStatus` (`queued` / `running`) is normalized to `undefined` on export/import so restored projects never appear permanently stuck running.
- Message `events` pass through the existing payload budget (`boundPersistedAgentEvents`) before serialization so files remain bounded.
- Atomic write via temporary file + `rename()`.

### 2. Ownership & Security Boundaries
- **Daemon Data Directory Contract preserved:** Built-in `PROJECTS_DIR` remains strictly derived from `RUNTIME_DATA_DIR` (`<RUNTIME_DATA_DIR>/projects`). External project locations remain user-configured via Settings / `PUT /api/project-locations` and still reject overlap with `RUNTIME_DATA_DIR` / `PROJECTS_DIR` and blocked OS roots.
- **Eligible projects for `.open-design/` write-through:**
  - Built-in managed projects (`!metadata?.baseDir`)
  - External Project Location projects (`metadata?.importedFrom === 'project-location' || typeof metadata?.projectLocationId === 'string'`)
  - **Not** user-owned imported folders (`metadata?.importedFrom === 'folder'`) or orchestrator scratch workspaces.
- **Directory traversal & symlink protection:** `scanProjectLocation` accepts human-renamed subdirectories inside external project locations while continuing to reject dotfiles (`.git`, `.open-design`, etc.), symlinks (`lstat().isSymbolicLink()`), and any `realpath()` escaping the location root. For built-in `PROJECTS_DIR`, child folder names must match `manifest.id` (valid `isSafeId`).
- **File watcher isolation:** `.open-design` is ignored by `project-watchers.ts` so manifest and conversation writes never trigger preview reloads.

### 3. Lifecycle Hooks
1. **Create / Duplicate (`POST /api/projects`, `POST /api/projects/:id/duplicate`, `POST /api/projects/:id/design-system-copy`):**
   - Materialize project directory immediately for both built-in and external locations (with cleanup rollback if creation fails/aborts).
   - Write initial `.open-design/project.json` and `.open-design/conversations.json`.
2. **Metadata Update (`PATCH /api/projects/:id`):**
   - Best-effort write-through of `.open-design/project.json`.
3. **Conversation & Message Persistence:**
   - Write-through `.open-design/conversations.json` after conversation create/update/delete (`routes/project/conversations.ts`), message `PUT` (`routes/project/conversations.ts`), user message seed (`routes/runs.ts`), and run finalization (`finishRun` / `finalizeRunMessageEvents` in `server.ts`).
   - Serialized per-project async write queue prevents concurrent write races.
4. **Delete (`DELETE /api/projects/:id`):**
   - Built-in projects: deletes `<PROJECTS_DIR>/<id>` as before.
   - `project-location` projects: verifies directory is a real directory inside a configured external project location containing `.open-design/project.json` matching `project.id`, then removes it so deleted projects do not resurrect on scan.
   - `importedFrom === 'folder'` projects: never deletes the user's folder on disk.
5. **Startup Reconciliation (`reconcilePortableProjectsOnStartup`):**
   - Runs automatically during daemon startup (before serving requests / on server init).
   - Pass 1 (Migration Backfill): writes missing `.open-design/project.json` and `.open-design/conversations.json` for existing eligible projects in SQLite.
   - Pass 2 (Auto-Scan): scans built-in `PROJECTS_DIR` + all valid configured external locations; restores unregistered projects (metadata + conversations + messages) as unbound local projects (which are immediately visible when signed out, and automatically adopted into the owner's Personal workspace via `bindUnboundProjectsToPersonalWorkspace` when signed in); relocates `baseDir` for renamed external folders whose previous path no longer exists.
6. **On-Demand Scan (`POST /api/project-locations/scan`):**
   - Accepts optional `{ includeBuiltIn?: boolean }`.
   - Always imports unregistered manifest-backed folders from external locations and built-in `PROJECTS_DIR`, restoring full metadata and conversations/messages (creating one empty conversation only if `conversations.json` is absent/empty).
   - Only counts already-registered built-in projects in `scanned`/`existing` when `includeBuiltIn === true`, keeping backward compatibility with callers scanning external roots.

### 4. Default Documents Folder & First-Run Routing (follow-up fix)
- **Provision on entry:** On daemon startup, real user runtimes (packaged app; local dev on the default data root — never vitest/sandbox/scratch `OD_DATA_DIR`) provision `<Documents>/Proto Projects` (`OD_DOCUMENTS_PROJECTS_DIR` overrides; `OD_PROVISION_DOCUMENTS_PROJECTS=0` opts out). If that folder is not yet a configured location, it is added and made the default when no explicit default exists (or the default is still the built-in). Existing explicit defaults and custom locations are never overridden, and folders overlapping daemon data are rejected. From then on every new project is created inside it.
- **No onboarding trap:** `GET /api/app-config` reports `onboardingCompleted: true` when the daemon already holds at least one project, even if completion was only ever recorded in a browser profile that no longer exists (new dev port, cleared storage). The web ratchet merges and persists this back to both stores, so pressing Home never bounces an existing install into first-run onboarding.
- **Projects page folder actions:** The Projects (drafts/all-projects) page shows **Add folder…** and **Rescan** actions (`ProjectsFolderActions` in `EntryShell.tsx`) above the project list — add registers the folder as a project location and scans immediately (including built-in); rescan re-imports copied folders without restarting or opening Settings.

### 5. Team Git Sync (`project-git.ts`)
- **Model:** One shared Git repository is the team's online memory. On each member's device the Proto Projects folder lives inside a clone of that repo and is registered as a Project Location, so every project folder (files + `.open-design/`) is versioned by Git. The daemon SQLite index stays a rebuildable local cache (`app.sqlite` is never committed as a project artifact of this flow).
- **Status (`GET /api/project-locations/git/status`, `git` field on `GET /api/project-locations`):** repo root via `git rev-parse --show-toplevel`, branch/upstream from `git status --porcelain=v1 --branch` scoped to the location path, ahead/behind counts, dirty + untracked counts (capped sample of 50 paths). Locations outside a worktree report `isRepo: false` and show no Git controls.
- **Pull (`POST /api/project-locations/git/pull`):** drains pending portable syncs, runs `git pull --ff-only` at the repo root, then re-scans that location with `refreshExisting: true` — importing new folders and refreshing already-registered projects from their on-disk snapshots (manifest fields win; machine-local metadata `baseDir`/`projectLocationId`/`importedFrom` preserved; conversations/messages upserted by id, local-only conversations kept; sqlite `updatedAt` never rewound). A non-fast-forward situation fails loudly with git's message; never merges automatically.
- **Push (`POST /api/project-locations/git/push`):** drains pending syncs, `git add -A -- <location-relative-path>`, commits only when something is staged under that scope (default message `proto: update projects (YYYY-MM-DD)`, overridable via `message`), then plain `git push`. No force, no `--amend`, no sweeping unrelated worktree changes outside the location scope.
- **Agent/CLI parity:** `od project locations git <status|pull|push> [--location <id>] [--message "<text>"] [--json]` maps 1:1 onto the HTTP routes, so a user can ask the in-app Agent to push/pull and the Agent runs the same auditable daemon operations. A manual terminal `git pull` followed by Rescan (scan with `refreshExisting: true`, which is what the Projects-page Rescan now sends) reaches the same end state.
- **Settings UI:** locations inside a Git worktree show branch/ahead/behind/dirty summary with **Pull latest** / **Push to Git** actions, and refresh their status after each operation.
- **Moving an existing project into a location (`POST /api/projects/:id/working-dir`):** when the rebind target is exactly `<configured location>/<projectId>`, the project is relabelled `importedFrom: 'project-location'` with that location id and its `.open-design/` snapshot is materialized into the folder immediately — so a built-in (or other-location) project moved into the team's Git folder keeps full portable sync instead of degrading to a plain `folder` import.

- **First-run flow (team member):** clone the shared repo → open Proto → choose **Local AI** → at the top of the local setup step, **Choose folder…** picks the repo's `Proto Projects/` folder (native dialog), which immediately becomes a configured Project Location *and* the default (`PUT /api/project-locations` + `defaultProjectLocationId`, then a scan) → choose the local Agent → Continue into the app. Going into Settings to register/make-default is no longer part of first run; skipping the picker keeps the previous default behaviour. Existing users (onboarding already completed) are unaffected — the chooser only renders inside the onboarding local-runtime step.

### 6. Dual-Track Surface Exposure (UI + CLI)
- **Web UI (`Settings → Project locations`):** Adds a **Rescan** button (`ProjectLocationsSection.tsx`) alongside **Add folder…** to scan configured locations (including built-in) on demand and refresh the project list.
- **CLI (`od project locations …`):**
  - `od project locations list [--json]` — `GET /api/project-locations`
  - `od project locations add <path> [--name "<label>"] [--default] [--json]` — `PUT /api/project-locations` (+ optional default update & scan)
  - `od project locations remove <id-or-path> [--json]` — `PUT /api/project-locations`
  - `od project locations set-default <id> [--json]` — `PUT /api/app-config`
  - `od project locations scan [--include-built-in] [--json]` — `POST /api/project-locations/scan`
  - `od project locations git <status|pull|push> [--location <id>] [--message "<text>"] [--json]` — `GET/POST /api/project-locations/git/*`
