# Proto · Kiến trúc nâng cấp Engine Import & Runtime (Giữ nguyên UI & Workflow)

## 1. Phạm vi và nguyên tắc

Toàn bộ giao diện Proto (Dashboard, Canvas, Chat, Preview, Properties, thanh công cụ, CLI, workflow hiện tại) **giữ nguyên hoàn toàn**. Không thêm màn hình, nút bấm, chế độ làm việc hay bước xác nhận mới, và không bao giờ chỉnh sửa repo FE gốc của người dùng.

Nâng cấp nằm trọn trong 3 lớp engine bên dưới:

```text
Import Repository (Local / GitHub qua luồng Import DS hiện tại)
        │
        ▼
Lớp 1 · Import Profile (import-profile.ts)
  • Tự phân loại: design-system | storybook | frontend
  • Trích xuất cấu trúc JSX (Babel AST), states/args Storybook, module imports
  • Ghi vào manifest.json (importProfile) và DS-CONTEXT.md
        │
        ▼
Lớp 2 · React Runtime Graph (import-runtime.ts)
  • Phân giải đồ thị phụ thuộc component thật & entry FE (relative, @/, monorepo, browser deps)
  • Đóng gói module tương thích vào source/react-runtime.json
  • Khi Build: stage vào src/components/ui/proto-source/<hash>/, seed src/App.tsx,
    và tự cắt tỉa (prune) các module không dùng sau mỗi lượt Build
        │
        ▼
Lớp 3 · Sandboxed Native FE Preview (native-preview.ts + useNativePreview.ts)
  • Với repo FE local được operator tin cậy qua PROTO_TRUSTED_FE_ROOTS (macOS):
    tạo bản sao dùng một lần (APFS copy-on-write), overlay file đã chỉnh, chạy
    Vite/Next.js trong sandbox-exec, nối vào iframe Preview hiện tại
  • Tự động fallback về React bundler có sẵn khi chỉnh sửa trực tiếp trên canvas,
    khi file thay đổi chữ ký (SHA-256), hoặc khi phiên native hết hạn
```

## 2. Kết quả theo từng loại đầu vào

| Đầu vào | Phân loại | Cơ chế dựng & Preview |
|---|---|---|
| Chỉ prompt, không import | Mặc định | Giữ nguyên React + TypeScript + Tailwind v4 + shadcn/ui New York + Phosphor Icons + Default UI Skills. |
| Token, CSS, Design System | `design-system` | Dùng token, component spec, snippet, fonts và assets sẵn có; bổ sung real component modules nếu tìm thấy. |
| Storybook không có app | `storybook` | Bổ sung variants, states, args từ `*.stories.*`; bỏ qua layout của trang tài liệu khi dựng prototype. |
| Repo Frontend (Vite / Next.js) | `frontend` | Stage module component thật + seed entry vào Page; nếu repo nằm trong `PROTO_TRUSTED_FE_ROOTS`, chạy Native FE Preview trong sandbox và tự fallback về React Preview khi cần. |
| Repo có cả FE và Storybook | `frontend` | Ưu tiên màn hình và component graph của app FE, kết hợp states/variants từ Storybook. |

## 3. Ranh giới bảo mật & cô lập

1. **Repo gốc bất biến:** Quá trình import chỉ đọc tĩnh; quá trình native preview luôn chạy trên bản sao dùng một lần dưới `dataDir/workbench/native-preview/app-*` và tự dọn dẹp khi kết thúc.
2. **Ranh giới tin cậy (Trust Boundary):** Native FE Preview chỉ được kích hoạt khi `PROTO_TRUSTED_FE_ROOTS` (do operator cấu hình trên daemon) khớp tuyệt đối với đường dẫn `realpath` của repo local. Repo GitHub hoặc flag trong dữ liệu dự án không bao giờ kích hoạt thực thi mã.
3. **Cô lập tiến trình & trình duyệt:**
   - Tiến trình Vite/Next.js chạy trong macOS `sandbox-exec` (chỉ đọc hệ thống + thư mục bản sao, chỉ ghi trong thư mục bản sao, chỉ mở cổng loopback `127.0.0.1`).
   - Iframe Preview của các Page chứa `proto-source/` tự động bật sandbox cô lập; `useNativePreview` xác thực chữ ký SHA-256 của toàn bộ snapshot và chỉ nhận URL `http://127.0.0.1:<port>` từ endpoint same-origin `/api/workbench/preview-session/:token`.
4. **Lọc bí mật & môi trường:** `import-runtime.ts` loại bỏ file chứa `process.env.*` (trừ `NODE_ENV`), `import.meta.env`, private keys, token dạng `AKIA...`/`sk-...`, và các thư mục `api/`, `server/`, `auth/`, `secrets/`, `credentials/`.

## 4. Các file triển khai chính

- `apps/daemon/src/design-systems/import-profile.ts`: phân loại nguồn & trích xuất AST.
- `apps/daemon/src/design-systems/import-runtime.ts`: thu thập đồ thị module thật, stage, seed và prune.
- `apps/daemon/src/design-systems/native-preview.ts`: quản lý phiên Vite/Next.js sandboxed & overlay đường dẫn.
- `apps/daemon/src/design-systems/import.ts`: tích hợp `profileImport` và `writeRuntime` vào luồng import hiện có.
- `apps/daemon/src/routes/workbench-local.ts`: nối stage/seed/prune/native-preview vào luồng Build và endpoint `/api/workbench/preview-session/:token`.
- `apps/web/src/canvas-v2/useNativePreview.ts` & `ReactTailwindPreviewFrame.tsx`: tự động kết nối phiên native hoặc fallback sang React bundler trong khung Preview hiện có.
- `apps/daemon/tests/design-systems/import-profile.test.ts` & `import-runtime.test.ts`: bộ test hồi quy cho cả 3 lớp.
