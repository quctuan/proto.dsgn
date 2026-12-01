# proto.dsgn — Build plan Phase 1

Đọc cùng [product spec](./proto-workspace-phase-1.md). Kế hoạch dựa trên source checkout `f977ecf`. Đây là đánh giá tĩnh, các nhận định về hành vi runtime sẽ được khóa bằng smoke test trước PR đầu tiên.

## 1. Chiến lược thay thế giao diện

Tạo editor mới ở route project hiện có. Dựng header project, workbench và panel phải bằng component mới với dark token được scope vào editor. Dùng dữ liệu fixture để duyệt tương tác trước khi nối từng dịch vụ. Không chuyển nguyên JSX/CSS của `PrototypeWorkspace` hay dùng DOM click để nối các panel. Tách phần cần giữ từ `ProjectView` qua API/adapter nhỏ cho project, conversation/run, artifact và comment. Các route mở file/conversation cũ map vào view và selection tương ứng; có thể chuyển lại editor cũ trong quá trình kiểm thử rollout.

### Đối chiếu với code hiện tại

| Vùng | Có thể tái dùng | Việc cần làm |
|---|---|---|
| Workspace | [ProjectView](../../apps/web/src/components/ProjectView.tsx) gắn Agent, file state, quyền và callback vào [PrototypeWorkspace](../../apps/web/src/components/PrototypeWorkspace.tsx) | Dựng editor mới và lấy tích hợp từ ProjectView qua boundary rõ ràng. Chuyển người dùng project thiết kế sang luồng Preview / Screens / Code. Giữ đường đọc cho project đặc biệt và dữ liệu lịch sử. |
| Canvas | PrototypeWorkspace có pan/zoom, fit, drag/resize, menu frame, copy và alias | Hiện frame suy ra từ HTML, ID chính thường là path, metadata board lưu localStorage. Cần ID ổn định, lưu board tại daemon, section/flow và screen state. |
| Preview | [FileViewer](../../apps/web/src/components/FileViewer.tsx) đã có render, bridge và file actions. [ResponsiveDevicePicker](../../apps/web/src/components/ResponsiveDevicePicker.tsx) có preset | Preset hiện thay width frame đang chọn. Tách sizing Preview, routing và entry validation. Kiểm tra iframe độc lập, relative asset và đường local. |
| Dev và chỉnh sửa | [PropertiesPanel](../../apps/web/src/components/PropertiesPanel.tsx) có thông số và copy CSS. FileViewer dùng [ManualEditPanel](../../apps/web/src/components/ManualEditPanel.tsx) và HTML patch | Dùng selection contract chung, bỏ việc gọi công cụ edit qua tìm và click nút DOM ẩn, expose thao tác save/cancel qua callback. Tab Code dùng viewer/editor hiện có sau khi kiểm tra write path. |
| Comment | [Comment anchor](../../apps/web/src/comments/anchor.ts), [comment routes](../../apps/daemon/src/routes/project/comments.ts), FileViewer và handler Add to chat trong ProjectView | Bổ sung screen/revision binding và filter. Giữ reply/pin và composer attachment hiện có. |
| Revision | [Project file versions](../../apps/daemon/src/project-file-versions.ts), [AI HTML snapshots](../../apps/daemon/src/run-html-version-snapshots.ts) và endpoints restore file trong [project router](../../apps/daemon/src/routes/project/index.ts) | Đó là lịch sử theo file/HTML. Cần checkpoint cấp project cho board, entry và nhiều file liên quan. Giữ lịch sử file, dùng snapshot hiện có nơi đủ dữ liệu. |
| Theme | [Tokens](../../apps/web/src/styles/tokens.css) có dark theme | [Framer theme](../../apps/web/src/styles/framer-theme.css) có selector ghi đè cả light/dark. Rà override và hard-coded colors của workspace, chỉ scope thay đổi vào editor. |
| Agent và context | [Local adapters](../../docs/agent-adapters.md), ProjectView, [SkillsSection](../../apps/web/src/components/SkillsSection.tsx), [DesignSystemPicker](../../apps/web/src/components/DesignSystemPicker.tsx) | Tái dùng run lifecycle, auth CLI, picker và attachment. Đưa context có kiểu dữ liệu vào đường submit. Bỏ ràng buộc tạo HTML tĩnh trước ở workflow editor mới, kiểm tra cả hai đường prompt composition theo [hướng dẫn repo](../../docs/prompt-composition.md). |

## 2. Hợp đồng dữ liệu đề xuất

| Dữ liệu | Chủ sở hữu và các trường tối thiểu |
|---|---|
| Board | Daemon. schemaVersion, projectId, screen/section/flow arrays và concurrency token. Screen có ID ổn định, title, artifact path, entry/route tùy runtime, state label, rect, sectionId. Flow có source/target screen ID, trigger, condition, note, references. |
| Revision | Daemon. projectId, revisionId, parentId, nguồn thao tác, thời điểm, tên, bookmark, manifest path → digest và board/entry snapshot. Revision payload bất biến, metadata tên/bookmark sửa được. |
| Element selection | Web và preview bridge. project/revision/screen/file, iframe instance, selector hoặc stable element ID, DOM breadcrumb, bounds, computed fields và capability. Chỉ dùng bounds để vẽ overlay, không dùng làm khóa lưu. |
| Comment | Tiếp tục dùng record và endpoint hiện tại. Thêm screen/revision ID tùy chọn và giữ fallback anchor cũ. |
| Agent context | Composer. Context items có kind, ID, revision, file/screen/element reference hoặc attachment ID. Đọc dữ liệu mới nhất có thể xác minh trước khi gửi, hiện cảnh báo cho context cũ. |
| View preferences | Client. Tab, zoom/pan, panel visibility, device preset và template riêng theo người dùng hoặc project. View preferences không đưa vào project revision. |

- Reconcile file listing với manifest qua ID và thao tác rename có thông tin nguồn. Artifact mất đánh dấu unavailable, giữ liên kết để người dùng sửa. Đọc metadata board cũ một lần, kiểm tra schema và chỉ xác nhận migration sau khi daemon lưu thành công. Project cũ vẫn mở được khi migration lỗi và có nút thử lại.
- Tạo revision tại điểm write đã xác nhận của daemon. Chỉ đánh dấu current khi source manifest và board hợp lệ. Đọc revision cũ qua snapshot. Restore tính thay đổi/cảnh báo mất bản nháp, dùng lock hoặc concurrency check, xác minh nội dung trước khi đổi revision, rollback khi lỗi. Prototype tạo revision mới, dùng riêng artifact path của run. Không coi file tạm của run lỗi là artifact đã giao.
- Preview tiếp tục dùng sandbox và kiểm tra source/instance cho message bridge. Không thêm quyền iframe để làm selection hoạt động. ZIP chỉ lấy path đã kiểm tra thuộc project artifact và bỏ credentials/runtime metadata. Đăng nhập CLI đi qua flow của nhà cung cấp, giữ credentials khỏi web state, payload export và log.

## 3. Thứ tự PR

| PR | Đầu việc và phụ thuộc | Điều kiện xong |
|---|---|---|
| **01 — Baseline + Dark shell** | Fixture hai screen, một route/state, một thread cũ, có phiên bản file. Xác minh adapter Codex, entry point run, CSS override, behavior sidebar. Dựng shell mới với fixture có Preview, Screens, Code và panel Agent/Visual Edit/Comments. Duyệt bố cục và nhịp thao tác trước khi nối runtime. | Mở được fixture cũ từ dashboard, chỉ một cụm tab, mở/đóng Layers và Agent không mất điều hướng hoặc draft, theme ứng dụng không nhiễm sang iframe. |
| **02 — Board + Preview** | Sau 01. Board DTO/storage, migration có thể chạy lại, canvas, Layers/Flows, Preview sizing và route. | Reload giữ geometry, group và flow. Preset không sửa frame. Fit và pan/zoom giữ đúng điểm. Hai screen cùng artifact có ID và state riêng. |
| **03 — Revision + Code** | Sau 02. Probe dependency snapshot và scope file. Xây checkpoint cấp project, history UI, snapshot viewer, file save với conflict và ZIP. | Sau lần sửa gồm HTML + CSS + board, mở v1, restore thành v3, reload và chạy được v3. File xung đột báo lỗi, không ghi đè. Nếu dữ liệu legacy thiếu dependency, đánh dấu bản đó chỉ xem được theo khả năng. |
| **04 — Select/Edit + Agent** | Sau board contract và checkpoint. Dùng preview bridge cho selection, nối Inspect/Visual Edit/Code/chat, làm chế độ Agent và artifact card. | Chọn heading, inspect, đổi style, cancel/save, mở file và thấy nội dung đúng. Change with AI chỉ tạo draft chip. Ask/Plan không ghi file. Một Build thực với Codex local tạo artifact và history. |
| **05 — Feedback + demo end-to-end** | Sau 03–04. Hoàn thiện filter, anchor theo revision, Reply/Add to chat, Build prototype từ flow, polish và hồi quy. | Comment, reply, resolve, đưa vào draft, user Send, xem revision mới, restore và ZIP đều đi được qua UI local. Kiểm tra dữ liệu cũ, reload và run lỗi/dừng. |

Mốc duyệt UX của PR 01 dùng một fixture mới, với ba tab có nội dung, panel chuyển ngữ cảnh, kết quả có version trong chat và mock dữ liệu tách khỏi project thật. So sánh từng thao tác trong bảng reference của product spec. Từ PR 02 trở đi, nối dữ liệu thật và bỏ dần fixture khỏi đường chạy người dùng.

PR 01 cần xác minh sớm hai điểm có thể tăng effort: commit nhiều file an toàn với runtime hiện tại và giới hạn patch HTML. Nếu runtime ghi trực tiếp vào project đang dùng, xác định cách staging/rollback trước khi bật restore cấp project và quảng bá checkpoint đầy đủ. Nếu source mapping hạn chế, nghiệm thu selector + path trên HTML, đưa JSX mapping sang phase sau. Các PR có thể tách nhỏ, nhưng chỉ ghi nhận Phase 1 hoàn tất khi đường end-to-end qua cả năm nhóm hoạt động.

## 4. Nghiệm thu

Dùng fixture local có Home/Detail, một state bổ sung dùng chung route, stylesheet tương đối và hai revision. Chạy thử: nhập brief + ảnh/tài liệu → Build → chạy ngay trong Preview → xem các state trong Screens → cập nhật flow → thử responsive → Visual Edit hoặc sửa Code → comment và Reply → Add to chat → Build theo phản hồi → mở bản cũ → Restore → ZIP. Dùng cùng fixture cho UI run có adapter replay và một smoke run Codex local khi đã đăng nhập. Kiểm tra ZIP bằng giải nén và chạy entry với tài nguyên tương đối.

- **UI:** kiểm tra desktop 1440px, cửa sổ hẹp 1024px, keyboard-only, panel collapse/restore, popup gần các mép, nhãn dài, trạng thái rỗng/lỗi/disabled, contrast và zoom. Trackpad macOS kiểm tra tay vì browser automation không phản ánh đầy đủ gesture thật.
- **Dữ liệu:** reload giữa các bước, file đổi bên ngoài, artifact thiếu, comment từ bản cũ, restore khi có run, lỗi giữa transaction và sửa draft trước khi chuyển màn. Kiểm tra project cũ mở và giữ phiên bản đã tồn tại.
- **Repo:** focused web tests cho workspace, comment, editor và chat. Focused daemon/API tests cho board persistence, revision và export. E2E dùng shared tools-dev harness. Chạy `pnpm guard` và `pnpm typecheck` trước khi phát hành. Runtime local dùng `pnpm tools-dev`.
- **Bàn giao:** preview local chạy đúng code của branch nghiệm thu, ảnh Screens/Preview/Code ở Dark Mode, checklist kết quả theo luồng và ghi rõ feature chưa có. Một vòng review có thể tự thao tác trên fixture trước khi chuyển sang scope tiếp theo.
