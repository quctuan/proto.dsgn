# Glossary · Workbench Pages

Thuật ngữ sản phẩm dùng trong [spec Workbench Pages](workbench-pages.md), UI và hợp đồng dữ liệu. Ví dụ xuyên suốt dùng Project **My VNPT** với hai Page **Onboarding** và **Thanh toán**.

| Thuật ngữ | Định nghĩa | Ví dụ |
| --- | --- | --- |
| **Project** | Không gian làm việc chứa các Page, hội thoại Agent, danh sách Annotations và quyền truy cập hiện có của dự án. | My VNPT. |
| **Page** | Đơn vị tổ chức một luồng tính năng trong Project. Có ID ổn định, tên hiển thị, thứ tự và bộ nội dung riêng cho Preview, Screens, User Flow và Code. | Thanh toán có màn chọn phương thức, xác nhận và kết quả. |
| **Page switcher** | Nút mang tên Page đang mở ở góc dưới trái Workbench. Nút mở bảng **Pages** để chuyển và quản lý Page. | Bấm **Thanh toán** để chọn **Onboarding** hoặc **+ New**. |
| **Active Page** | Page đang hiển thị trong cửa sổ của người dùng. Mỗi cửa sổ có thể mở Page riêng. Agent lấy Active Page làm đích mặc định khi gửi một yêu cầu mới. | Cửa sổ A mở Onboarding, cửa sổ B mở Thanh toán. |
| **Default Page** | Page mở khi vào Project bằng link chỉ có project ID. Khi nâng cấp project cũ, Page này nhận dữ liệu Workbench hiện có. | Link My VNPT cũ vẫn mở toàn bộ nội dung đã có. |
| **Preview** | Bản prototype chạy được của Page. Entry và route xác định màn được render trong runtime của prototype. | Route `/confirm` của Thanh toán. |
| **Screen / Frame** | Screen là một màn hoặc trạng thái giao diện. Frame là một thể hiện của Screen trên board, có bố cục và kích thước xem riêng. | Screen xác nhận có frame Desktop và Mobile. |
| **User Flow** | Sơ đồ các bước và nhánh của Page. Bước có thể liên kết đến Screen hoặc hiện **Needs design** khi chưa có màn tương ứng. Dùng nhãn tab **User Flow** hiện hành. | Xác nhận → thành công hoặc thanh toán thất bại. |
| **Code** | Các file nguồn và tài nguyên thực thi thuộc Page đang mở, cùng editor và lịch sử chỉnh sửa liên quan. | Hai Page có thể cùng dùng tên `src/App.tsx` trong hai phạm vi riêng. |
| **Page Revision** | Bản nội dung được lưu có thể tham chiếu bằng `pageId` và `revisionId`. Dùng để mở lại kết quả Agent và xác định phiên bản khi chỉnh sửa. | Thanh toán v2 và Onboarding v2 có hai đích khác nhau. |
| **Project Conversation** | Một lịch sử hội thoại Agent xuyên suốt các Page trong Project, theo quyền và cơ chế lưu chat hiện hành. Mỗi lượt có thể mang ngữ cảnh của một Page. | Chat hiển thị liên tiếp kết quả cho Onboarding rồi Thanh toán. |
| **Run Target** | Project, Page và revision gốc được chốt khi gửi một lượt Agent. Kết quả dùng đích này kể cả khi người dùng đã chuyển Page. | Gửi Build ở Thanh toán, chuyển sang Onboarding, kết quả vẫn lưu vào Thanh toán. |
| **Visual Edit** | Inspector dùng chung trong panel phải. Selection, bản nháp và thao tác Save gắn với Page, revision và element đang chỉnh. | Chọn nút **Pay** ở Thanh toán để sửa padding. |
| **Annotation Anchor** | Đích của annotation gồm Page, screen hoặc frame, route, revision khi có và anchor cụ thể như element, text hoặc tọa độ. Annotation được quản lý trong danh sách chung của Project. | Chọn ghi chú trong danh sách để mở đúng frame Mobile của Thanh toán. |
| **Empty State** | Trạng thái từng tab khi Page chưa có dữ liệu tương ứng. Nội dung rỗng có thể tồn tại cùng lúc với nội dung đã tạo ở các tab khác. | Page có prototype nhưng User Flow vẫn chưa có sơ đồ. |

**Quan hệ** · Project → Pages → nội dung và revision của mỗi Page. Project → một hội thoại và một danh sách annotation. Từ hội thoại hoặc annotation có thể quay lại Page gốc bằng định danh đã lưu.
