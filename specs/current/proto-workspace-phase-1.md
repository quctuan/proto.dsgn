# proto.dsgn — Product spec Phase 1

**Phạm vi:** Dashboard làm việc bên trong project, desktop web local. Baseline kiểm tra từ checkout `f977ecf`. Tham chiếu [workspace Magic Patterns đã khảo sát](https://www.magicpatterns.com/c/jylenda7wcfmnrgxug3j5d). Phase này ưu tiên các thao tác đã quan sát được trong workspace. Các tính năng chỉ thấy ở menu không được xem là đã thử đầu ra.

**Quyết định sản phẩm:** Dựng mới giao diện dashboard project, lấy cách điều hướng và tương tác quan sát được trong Magic Patterns làm chuẩn. Giao diện Dark Mode sử dụng typography, màu, icon và component riêng của proto.dsgn. Dùng lại runtime local và dữ liệu tương thích sau khi xác minh từng phần.

## 1. Bản đồ workspace

- **Header project:** Back về dashboard, breadcrumb tên project ở trái. Export, Share khi có link preview khả dụng, revision và điều khiển chat ở phải. Bên dưới là hai vùng: workbench và panel phải. Cụm **Preview / Screens / Code** nằm trong toolbar của workbench; các công cụ theo tab nằm cùng hàng khi đủ chỗ.
- **Vùng làm việc:** Khi vào project có nội dung, mở tab đã dùng gần nhất, mặc định Preview ở lần đầu. Project rỗng mở Screens và đưa focus vào composer khi người dùng chọn bắt đầu. Ba tab chia sẻ project, revision và screen/route liên quan. Khi không có ánh xạ hợp lệ, ghi rõ screen/route thay thế thay vì giữ selection sai.
- **Layers:** Chỉ có trong Screens dưới dạng panel mở từ canvas, thu gọn mặc định. Section, frame và ghi chú có thể chọn để focus. Header project và tab luôn truy cập được khi đóng Layers. Flows và references nằm trong nhóm section của Layers.
- **Panel phải:** Agent mặc định, composer cố định dưới cùng. Visual Edit hoặc Comments thay thế nội dung panel tại chỗ và có Back để quay lại Agent. Giữ draft, attachment, selection và scroll khi quay lại. Đóng panel mở rộng workbench, điều khiển mở lại nằm trên header project. Code tự có file tree trong workbench.
- **Dark Mode:** Nền workspace graphite, canvas trầm hơn, panel nổi nhẹ, divider mảnh và accent xanh proto.dsgn cho selection/focus. Dùng token theo vai trò cho text, surface, border, accent và trạng thái. Hover, pressed, focus, disabled có phân biệt rõ bằng màu và dấu hiệu khác màu. Kiểm tra tương phản AA và keyboard focus. Dark áp dụng tới editor, Agent, menu, dialog, tooltip, Code và Comments. Nội dung bên trong preview dùng theme của thiết kế, nên một prototype sáng vẫn hiển thị đúng màu.

## 2. Screens và Flows

- Canvas phủ vùng làm việc. Select, Hand, Text, Section, Comment, undo/redo cho thao tác layout. Pan hai ngón, pinch zoom quanh con trỏ, Space để pan tạm, zoom theo mức, fit toàn board hoặc selection. Thao tác trong form, code editor và prototype không bị phím tắt canvas chiếm.
- Frame có tên screen, loại Desktop/Tablet/Mobile và width thật. Default xám, hover nhẹ, selected viền accent và handles. Cho phép kéo, resize, đổi tên, copy/paste và xóa frame khỏi board. Copy tạo screen instance mới trỏ cùng artifact, có thể đặt state khác. Xóa frame không xóa source. Việc sửa file được thực hiện trong Code.
- Panel Layers liệt kê section và screen, click để chọn và đưa vào tầm nhìn. Một route có thể có nhiều screen ứng với state, chẳng hạn Empty và Filled. Ưu tiên render frame có trong vùng nhìn, dùng placeholder/thumbnail nếu cần giảm tải.
- **Flows:** Dùng section để nhóm các screen/state có liên quan. Liên kết nguồn → đích, trigger, điều kiện và reference được quản lý trong Layers. Build nhận ngữ cảnh flow và cập nhật artifact chạy được. Preview chạy artifact hiện tại ngay khi Build thành công, kể cả lần Build đầu. Với dự án cũ, giữ nguyên bản prototype trong các thư mục revision và cho chọn entry hiện hữu.

## 3. Preview và Code

- Preview mở route/entry của artifact đang xem. Có refresh, mở cửa sổ local riêng, toàn màn hình, responsive theo vùng nhìn, preset Desktop/Tablet/Mobile và Custom width × height. Đổi thiết bị chỉ ảnh hưởng Preview, chỉnh kích thước frame thực hiện trong Screens. Khi chạy, click được gửi tới prototype. Khi bật Visual Edit hoặc Comment, click được dùng để chọn element hoặc đặt pin.
- Entry và route lấy từ artifact/runtime hỗ trợ. Dùng HTML làm định dạng đầu tiên. File thiếu, runtime lỗi và không có entry đều có thông báo và thao tác quay lại. Tài nguyên tương đối phải tải được cả khi xem revision lịch sử. Link mở riêng phục vụ cùng runtime local và cùng quyền truy cập.
- Code có cây file, tìm nhanh theo tên, mở file, viewer có syntax highlight, sửa và lưu file văn bản được hỗ trợ. Tab Code chính là entry point cho chỉnh source. Lưu theo revision/base digest để tránh ghi đè khi disk vừa đổi. Cảnh báo trước khi rời draft chưa lưu. Mở revision cũ ở chế độ đọc. ZIP dùng cùng phạm vi artifact với bản đang xem và bỏ dữ liệu nội bộ của daemon.

## 4. Selection, Properties và Visual Edit

- Một lần chọn dùng được ở Screens và Preview. Hover hiện viền, click hiện bounding box với label ngắn, Shift chọn parent, Escape bỏ chọn. Dữ liệu giữ theo project, revision, screen, file, iframe instance và element reference. Khi element thất lạc sau reload hoặc đổi revision, báo trạng thái và cho chọn lại.
- **Inspect** đọc tên/tag, breadcrumb, file nguồn nếu xác định được, kích thước, typography, màu, spacing, border và CSS copy được. Ưu tiên dữ liệu computed thực tế. Hiển thị dấu hiệu riêng cho thuộc tính do kế thừa hoặc khóa.
- **Visual Edit** tái dùng đường sửa trực tiếp HTML hiện có. Phase 1 cho sửa text tĩnh và một tập thuộc tính CSS an toàn gồm font size/weight, color, fill, spacing và border. Preview tạm thay đổi được, Cancel hoàn tác, Save tạo revision và đồng bộ Code. Với dynamic text, markup không định vị được hoặc file không hỗ trợ patch, hiện **Change with AI**. Chip được đưa vào composer và giữ nguyên draft, chỉ chạy khi user gửi.
- Source mapping tới React component là phần mở rộng. Nếu runtime chỉ biết HTML/selector, giao diện hiện thông tin đúng mức đó.

## 5. Agent local và ngữ cảnh

- Tái dùng conversation, streaming, stop, file attachment và runtime adapter đang có. UI báo rõ chưa cài CLI, chưa đăng nhập, sẵn sàng, đang chạy và lỗi. Sử dụng đăng nhập chính thức của CLI và quyền sử dụng do nhà cung cấp cấp. Phase 1 kiểm tra Codex local làm đường nghiệm thu đầu tiên.
- Composer có Add, chế độ, model theo runtime khả dụng, nút chọn element và Send/Stop. Nhận prompt, tài liệu/ảnh, link reference, screen/element, comment thread và design system/skill đã có trong app. Mỗi mục có chip xem và bỏ riêng. Figma link là reference trong Phase 1. Tự nhập layer/component Figma cần luồng connector ở phase sau.
- **Ask** trả lời, **Plan** đề xuất các bước, **Build** tạo hoặc sửa artifact. Ask/Plan dùng đường chạy có quyền đọc phù hợp khi adapter hỗ trợ. Nếu runtime chưa bảo đảm quyền đó, khóa mode và giải thích. Khi đang có run ghi, chặn thao tác restore và chỉnh source xung đột, vẫn cho xem và comment.
- Sau Build, lưu checkpoint và hiện artifact card có version, thumbnail nếu có, file thay đổi và nút mở Preview. Người dùng có thể xem ngay từ card hoặc quay lại Screens để so sánh state thuộc cùng artifact. Run lỗi/dừng giữ bản đã xác nhận trước đó có thể mở. Retry lấy lại ngữ cảnh của lượt trước.

## 6. Comments và History

- Giữ pin, hover preview, thread, Reply và Add to chat đã có. Đặt pin bằng click trên element hoặc điểm nền của frame. Pin giữ kích thước trên màn hình khi zoom, bám tọa độ board, overlay không giành thao tác kéo frame.
- Comments panel hiển thị avatar, screen, tác giả, thời gian, nội dung và số reply. Chọn thread focus frame và mở popup. Có Resolve/Reopen, bộ lọc current revision và show resolved. Add to chat gắn một hoặc nhiều thread vào draft. Nội dung chỉ tới Agent khi user bấm Send.
- Nếu tệp cũ không có screen/revision ID, vẫn đọc được qua file/selector/anchor hiện có và hiển thị lịch sử đúng mức có thể xác định. Thread của bản cũ không tự neo sang element khác nếu không còn match. Cho mở bản gốc hoặc xem trong danh sách.
- History có All / Bookmarked, thời gian, nguồn thay đổi, rename, bookmark và mở bản cũ. Mỗi lần lưu source/Visual Edit hoặc Build thành công có revision nhất quán. Các thao tác board lưu tự động, gom checkpoint thay vì ghi revision theo từng pixel kéo. Restore tạo revision mới, đồng bộ source, entry và board; metadata chat/comment giữ liên kết lịch sử. Có trạng thái loading, lỗi, không đủ dữ liệu để restore và xung đột lúc đang ghi.

## 7. Các thao tác cần khớp với reference

| Tình huống | Kết quả cần thấy |
|---|---|
| Mở project | Preview đang chạy ở workbench, Agent bên phải, composer luôn ở cuối panel |
| Chuyển Preview → Screens → Code | Từ bản chạy sang board nhiều state rồi sang source của cùng artifact và revision |
| Bật Visual Edit, chọn heading | Heading có outline, panel hiển thị breadcrumb và thuộc tính, draft nhận target. Back đưa về đúng draft đã có |
| Bật Comment, click vào screen | Ô nhập hiện ngay cạnh điểm neo. Danh sách feedback dùng vùng panel phải, có filter theo revision |
| Mở kết quả trong chat hoặc menu version | Cùng bản được mở ở workbench, toolbar hiện đúng revision. Mở bản cũ không thay bản hiện hành |
| Thu gọn Agent hoặc Layers | Vùng làm việc giãn ra, điều hướng luôn truy cập được, mở lại giữ context đang làm |

## 8. Ranh giới Phase 1

Giữ phạm vi UI trong dashboard project. Tận dụng thư viện Skills và Design Systems hiện hữu qua picker, bổ sung quản trị/catalog mới ở phase sau. Share preview qua mạng, quyền cộng tác mới, publish/custom domain, đồng bộ GitHub, Figma export/import sâu, MCP connectors, Controls do Agent sinh, trình chiếu, voice, fork/template và mở rộng hỗ trợ runtime React app được đưa vào backlog. Kiểm tra đường local và Code ZIP trước khi mở rộng export.

[Kế hoạch build và nghiệm thu](./proto-workspace-phase-1-plan.md)
