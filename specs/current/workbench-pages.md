# proto.dsgn · Workbench Pages V1

**Trạng thái** · Đề xuất để triển khai. Dùng [glossary Workbench Pages](workbench-pages-glossary.md) cho tên gọi và phạm vi dữ liệu.

## 1. Mục tiêu

Một Project có thể chứa nhiều luồng tính năng. Người dùng tạo và chuyển Page ngay trong Workbench. Mỗi Page có Preview, Screens, User Flow và Code riêng. Panel phải dùng chung cho Project. Người dùng tiếp tục một cuộc hội thoại, xem annotation của mọi Page và chọn annotation để tới đúng nơi góp ý.

Ví dụ **My VNPT** chứa **Onboarding** và **Thanh toán**. Người dùng có thể vừa thiết kế Onboarding vừa quay lại góp ý màn xác nhận thanh toán trong cùng Project.

**Yêu cầu từ brief** · Nhiều Page, quản lý Page, nội dung riêng theo Page ở cả bốn tab, panel phải dùng chung, điều hướng từ annotation về đúng Page và tạo nội dung Page mới bằng Agent.

**Mặc định đề xuất cho V1** · Tạo Page rỗng rồi chờ người dùng gửi yêu cầu Build. Quản lý gồm tạo, chuyển, đổi tên, đổi thứ tự, lưu trữ và khôi phục. Lịch sử revision theo Page. Dùng nhãn **User Flow** hiện có. Liên kết luồng xuyên Page, nhân bản Page, chuyển Screen giữa các Page và quyền riêng theo Page để ngoài V1.

## 2. Quản lý Page

Ảnh đính kèm xác định nút tên Page ở góc dưới trái vùng Workbench. Bảng **Pages** mở lên phía trên nút, có **+ New**, thứ tự kéo thả và hàng đang chọn. Đặt nút trong Workbench chrome để dùng được ở cả bốn tab, kể cả tab rỗng và khi panel phải thu gọn. Prototype bên trong iframe cuộn độc lập với nút này.

| Hành động | Hành vi |
| --- | --- |
| Mở **Pages** | Hiển thị Page đang hoạt động theo thứ tự đã lưu. Đánh dấu Page đang mở. Page có tên dài vẫn xem được đầy đủ trong danh sách và qua tên truy cập của nút. |
| **+ New** | Nhập tên, tạo Page ở cuối danh sách rồi mở **Preview** rỗng và đưa focus vào composer Agent. Chỉ mở Page và focus sau khi lưu thành công. Nếu lưu lỗi, giữ tên đã nhập để thử lại. |
| Chuyển Page | Giữ tab hiện tại nếu chuyển từ danh sách. Tải đúng nội dung hoặc empty state của tab ở Page đích. Giữ panel phải, lịch sử và vị trí đọc chat. Lưu Page đang mở vào URL để reload và Back/Forward trở lại đúng Page. |
| Đổi tên | Cắt khoảng trắng đầu cuối, từ chối tên trống hoặc trùng với Page đang hoạt động trong cùng Project khi so sánh không phân biệt hoa thường. Dùng cùng quy tắc khi tạo và khôi phục. Khi tên của Page lưu trữ đã được dùng lại, cho đặt tên mới lúc khôi phục. Giữ nguyên ID khi đổi tên. |
| Đổi thứ tự | Kéo bằng tay nắm hoặc dùng **Move up** và **Move down** bằng bàn phím. Thứ tự đã lưu dùng chung trong Project. Đổi thứ tự giữ nguyên Page đang mở và Page mặc định. |
| **Archive** / **Restore** | Xác nhận trước khi lưu trữ. Giữ dữ liệu, revision, chat link và annotation. Có danh sách Page đã lưu trữ trong **Pages** để khôi phục. Nếu đang mở Page vừa lưu trữ, chuyển sang Page còn hoạt động gần nhất theo thứ tự. Nếu Page mặc định bị lưu trữ, lưu Page thay thế làm mặc định. Luôn giữ ít nhất một Page hoạt động. |

- Dùng quyền hiện hành của Project cho đọc và ghi. Người có quyền xem vẫn dùng được switcher, điều hướng annotation và các nội dung họ có quyền truy cập.
- Mở bảng bằng bàn phím, trỏ chuột hoặc chạm. `Escape` đóng và trả focus về switcher. Tab đi qua các thao tác theo thứ tự hiển thị. Chọn Page xong, tiêu điểm quay về switcher với tên mới. Thao tác **+ New** đi vào form đặt tên rồi tới composer khi tạo thành công.
- Switcher và nội dung tab có trạng thái đang tải, rỗng và lỗi đọc riêng. Lỗi lưu hoặc xung đột hiển thị tại thao tác và cho tải lại hoặc thử lại. Đóng bảng rồi mở lại vẫn thấy trạng thái đã lưu.

## 3. Nội dung Page và empty state

| Tab | Nội dung và hành vi khi có dữ liệu | Tiêu đề khi rỗng |
| --- | --- | --- |
| **Preview** | Chạy entry và route thuộc Page. Chuyển Screen trong Preview giữ nguyên Page. Route đã mất quay về entry hợp lệ và báo ngắn gọn. | **No prototype yet** |
| **Screens** | Board, frame, bố cục, zoom và pan của Page. Mở frame trong Preview dùng cùng `pageId` và Screen. | **No screens yet** |
| **User Flow** | Bước, nhánh, nhãn điều kiện và bố cục của Page. Click bước có Screen mở Preview của cùng Page. Bước chưa có Screen hiện **Needs design**. | **No flow yet** |
| **Code** | Cây file và editor của Page. Chọn hoặc lưu file qua định danh Page và đường dẫn tương đối. | **No files yet** |

Khi tab rỗng, action **Open Agent** mở hoặc mở rộng panel rồi focus composer với Page đã chọn. Giữ bốn tab truy cập được. Các control cần dữ liệu như refresh Preview, chỉnh element và Save Code chỉ xuất hiện hoặc khả dụng khi đủ điều kiện. Lỗi tải hoặc lỗi render hiển thị trạng thái lỗi và thao tác khôi phục tương ứng. Khi Agent đang Build Page này, trạng thái pending dùng lại thông tin run trong Agent để người dùng biết nội dung đang được tạo.

Chuyển Page đặt lại selection đang trỏ đến iframe hay file cũ. Có thể phục hồi lựa chọn lần trước nếu Page, revision và target còn hợp lệ. Với Visual Edit hoặc Code có thay đổi chưa lưu, dùng luồng **Save / Discard / Cancel**. `Cancel` giữ nguyên Page và bản nháp. Điều hướng qua annotation, chat link và Back/Forward đi qua cùng một kiểm tra bản nháp.

## 4. Agent trong Project

1. Sau khi tạo Page, composer hiển thị đích đang soạn. Người dùng nhập mục tiêu, thêm tài liệu hoặc ảnh nếu cần rồi gửi ở chế độ **Build**. Tạo Page, chuyển tab và mở Agent đều có thể thực hiện trước khi provider sẵn sàng. Khi chưa kết nối, dùng đường kết nối provider hiện hành.
2. Khi gửi, lưu `projectId`, `pageId`, `baseRevisionId` và `turnId`. `baseRevisionId` rỗng khi Page chưa có revision. Agent dùng lịch sử chung để hiểu mục tiêu Project, đọc tài liệu đính kèm và nội dung Page đích. Page khác chỉ vào ngữ cảnh dưới dạng tham chiếu đã chọn và có quyền đọc. Đích ghi vẫn là Page của lượt Build.
3. Khi người dùng chuyển Page, giữ lịch sử chat và để run tiếp tục với đích đã lưu. Lượt chat hiển thị tên Page. Bản nháp composer có nội dung chưa gửi được giữ theo Page trong cùng phiên Workbench; chip element, Screen hoặc annotation mang Page ID gốc. Khi mở lại Page, khôi phục bản nháp tương ứng.
4. Build đầu tiên tạo UI chạy được, các Screen liên quan, User Flow bao phủ bước và nhánh đã yêu cầu, cùng file nguồn. Kết quả phải có entry hợp lệ, Screen trỏ đúng file hoặc route và Flow trỏ tới Screen hợp lệ hoặc đánh dấu **Needs design**. Các lần Build sau có thể sửa riêng phần được yêu cầu, đồng thời giữ bố cục và chỉnh tay còn hợp lệ.
5. Kiểm tra và lưu kết quả thành một revision của Page đích. Cập nhật cả bốn tab từ nội dung đã lưu. Lượt chat có action mở Page và revision kết quả. Khi người dùng đang ở Page khác, cập nhật chat tại chỗ và giữ nguyên điều hướng cho đến khi họ bấm mở.
6. **Ask** và **Plan** dùng cùng hội thoại và Page context ở chế độ đọc. Khi Build lỗi, dừng hoặc gặp xung đột trên Page đích, giữ phiên bản đã lưu gần nhất và đưa lỗi vào lượt chat. Action thử lại trả người dùng về đúng Page đích sau khi kiểm tra quyền và revision mới nhất.

V1 giữ một lượt Agent đang chạy trên mỗi Project. Chuyển Page và xem nội dung Page khác vẫn khả dụng. Nếu Page đang Build bị một phiên khác lưu trữ hoặc sửa kể từ revision gốc, API từ chối commit kết quả. Tên và thứ tự Page là metadata riêng, đổi chúng giữ nguyên đích của run.

## 5. Visual Edit và Annotations

- **Visual Edit** dùng một inspector của Project. Khi chọn element từ Preview hoặc Screens, inspector nhận scope gồm Page, revision, Screen hoặc frame, file và anchor. Pin, hover, selection, undo và redo được đọc theo scope này. Save kiểm tra scope và phiên bản trước khi ghi.
- **Annotations** dùng một danh sách và bộ đếm ở panel phải cho toàn Project. Hiển thị tên Page khi cần phân biệt đích và cho lọc theo Page cùng trạng thái hiện hành. Pin và nút đếm ngay trên canvas chỉ dùng annotation thuộc phạm vi đang hiển thị. Trình soạn annotation giữ cấu trúc gọn hiện tại.
- **Đi tới annotation** · Đọc Page ID → chọn tab có thể mở đích → mở Screen, route hoặc frame và revision phù hợp → đợi viewport render → focus và highlight pin hoặc element. Nếu annotation đến từ Screens và frame còn tồn tại, mở đúng frame trên board. Khi đích chỉ có Screen hoặc route, mở Preview. Thử resolve trên revision mới nhất có target hợp lệ. Nếu cần dùng revision đã lưu tại lúc góp ý, mở ở chế độ đọc và hiển thị số revision. Giữ panel **Annotations** mở và hàng đã chọn.
- **Đích thay đổi** · Nếu anchor element mất, vẫn mở đúng Page và Screen, báo **Target unavailable** và giữ nội dung ghi chú. Nếu Screen mất, mở Page và giữ hàng ghi chú đã chọn. Khi Page đã lưu trữ, hiển thị tên Page, trạng thái và action **Restore** cho người có quyền. Link sai hoặc Page ngoài quyền trả thông báo chung và cho quay về Page mặc định.
- **Send to Agent** · Annotation cung cấp context và Page đích. Nếu chọn nhiều annotation từ nhiều Page, hiển thị nhóm theo Page và yêu cầu chọn nhóm sẽ được sửa trong lượt Build. Thao tác quản lý trạng thái, copy hoặc xem annotation vẫn dùng được trên toàn Project.

## 6. Hợp đồng và tích hợp

Các trường dưới đây là hợp đồng hành vi. Chọn schema vật lý theo môi trường lưu trữ, với cùng quy tắc định danh và kiểm tra ở API.

| Phạm vi | Hợp đồng tối thiểu |
| --- | --- |
| Project | `pageIndex` chứa version, `defaultPageId` và danh sách Page với `pageId`, `name`, `position`, `archivedAt`. Project đã migrate giữ thêm `legacyPageId` để giải link cũ. Một conversation ID theo Project. Annotation collection và quyền tiếp tục theo Project. |
| Page | Khóa `projectId + pageId`. Nội dung có entry, kết quả hoặc manifest Screen, board, User Flow, file map và revision head. Screen và node có ID ổn định trong Page. Page rỗng có manifest rỗng và chưa có revision đầu tiên. |
| Annotation | `annotationId`, `pageId`, `screenId` hoặc `frameId` nếu có, route, revision và anchor hiện có. ID, note và status tồn tại xuyên reload và đổi tên Page. |
| Lượt Agent | `turnId`, `projectId`, `pageId`, `baseRevisionId`, trạng thái và `resultRevisionId` khi ghi thành công. Link kết quả dùng Page ID và revision ID. |
| Navigation | URL có `page=<pageId>`, giữ các tham số project và view. Link nội bộ tới annotation hoặc kết quả cần mang đích ổn định. Back/Forward tải Page và tab tương ứng. Một người chuyển Page không đổi Page active của teammate. |

- **Lưu và đồng bộ** · Mở rộng cơ chế snapshot theo version của [local state](../../apps/web/app/_workbench/local-state.ts) và [Cloud API](../../api/workbench-cloud.ts). Index thay đổi qua mutation có version. Ghi nội dung xác minh project, quyền, Page hoạt động và version của Page. Công bố revision đầu tiên và các kết quả liên quan cùng một lần commit; nếu transaction lỗi, lần đọc sau thấy trạng thái trước khi ghi. Retry cùng request ID chỉ tạo một Page hoặc revision. Đồng bộ Cloud, Desktop và bản sao Desktop theo hợp đồng hiện có. Chat tiếp tục theo chế độ lưu và quyền của từng runtime.
- **Agent runtime** · Cả daemon, Local Agent bridge và Cloud API dùng cùng định danh đích. Cấp vùng staging cho Page và run; đọc cây file đã xác thực để lấy cả file mới. Chặn ghi ngoài phạm vi Page bằng runtime hoặc validation trước commit. Kết quả của lượt bị hủy hoặc lỗi không được publish. Nhánh Build Page rỗng được phép tạo bộ file đầu tiên; ràng buộc entry và file được áp dụng khi commit. Dùng metadata có kiểu để truy vết đích, kể cả khi Agent trả sai tên Page. [Adapter hiện tại](../../apps/web/app/_workbench/agent-run.ts)
- **Tương thích dữ liệu cũ** · Project hiện có được ánh xạ sang một Default Page có ID ổn định qua migration chạy lại an toàn. Chuyển file, entry, revision, board, flow và annotation anchor hiện có vào đúng phạm vi. Chat giữ toàn bộ lượt cũ. Link tới revision hoặc annotation cũ thiếu Page ID được giải bằng `legacyPageId`, kể cả sau khi `defaultPageId` đổi. Chỉ đánh dấu hoàn tất sau khi ghi và đọc lại thành công. Chặn client cũ ghi đè cấu trúc mới và giữ dữ liệu gốc có thể phục hồi khi migration lỗi. Project khởi tạo mới đi vào quy trình tạo nội dung của Page đầu tiên.
- **Revision, Share và Export** · Menu revision đọc và restore theo Page. Restore tạo revision mới cho chính Page đó. V1 đề xuất lấy Page và revision đang mở khi Share Preview hoặc export theo nội dung màn hình. Link chia sẻ đã phát hành tiếp tục trỏ tới snapshot đã lưu và giữ cơ chế publish/revoke hiện hành. Snapshot public chỉ gồm nội dung preview đã chọn. ZIP của Page gồm các file và dependency cần để chạy. Link Workbench nội bộ tiếp tục kiểm tra quyền Project.
- **UI và CLI** · Chuẩn hóa DTO trong `packages/contracts`. Web và `od` dùng cùng hợp đồng API cho list/create/rename/reorder/archive/restore. Đưa Page ID vào đường chạy Agent đang có và hỗ trợ `--json` cùng `--prompt-file <path|->` cho đường Build qua CLI. Giữ metadata của Page trong contract chạy, áp dụng hướng dẫn repo nếu cần sửa prompt ở [các đường compose hiện hành](../../docs/prompt-composition.md).

### Điểm nối cần sửa khi triển khai

| Hiện trạng trong repo | Công việc |
| --- | --- |
| [Workbench](../../apps/web/app/_workbench/workbench.tsx) giữ một tập revisions, Screen và file đang chọn, một Agent state và một danh sách annotation. | Thêm Page context và tái sử dụng bốn view hiện hành, giữ panel và hội thoại khi chuyển Page. |
| [ScreensBoard](../../apps/web/app/_workbench/screens-board.tsx) lưu board theo project key. [UserFlowWorkspace](../../apps/web/src/user-flow/UserFlowWorkspace.tsx) có đường đọc và ghi `user-flow.json` ở cấp project file. | Dùng dữ liệu theo Page cho cả hai surface, giữ link Screen và layout của dữ liệu cũ. |
| [Annotation type](../../apps/web/src/annotations/types.ts) có Screen, revision và anchor, còn click trong panel Workbench tra file ở Page đang mở. | Thêm Page ID, cập nhật điều hướng để chọn Page trước khi tìm Screen và mount đích. Giữ hỗ trợ link comment cũ. |
| Local Agent chuẩn bị file từ snapshot hiện tại. Cloud Build và Share tra revision bằng Project. | Đưa Page vào lookup và commit; kiểm tra endpoint luôn lấy đúng Page kể cả khi file hoặc số revision trùng. |

## 7. Thứ tự triển khai và nghiệm thu

1. **Dữ liệu và điều hướng** · Page index, migration, URL và CLI/API. Nghiệm thu mở project cũ và Page mặc định, tạo/đổi tên/sắp xếp/lưu trữ/khôi phục rồi reload. Hai cửa sổ giữ Page đang mở riêng, còn danh sách cập nhật theo dữ liệu chung.
2. **Bốn tab và panel phải** · Switcher theo ảnh, empty state, bindings theo Page, draft guard và điều hướng annotation. Nghiệm thu bằng hai Page có cùng `src/App.tsx`, tên Screen và số revision. Bấm annotation của Page B khi đang xem A phải đi đúng B và highlight đúng đích. Lặp lại khi target mất, Page lưu trữ và dữ liệu annotation legacy. Chuyển nhanh nhiều lần để xác nhận kết quả tải cũ không ghi đè Page đang mở. Kiểm tra link trỏ sang Page của Project khác bị từ chối. Duyệt desktop, cửa sổ hẹp, bàn phím, tên dài, loading và lỗi.
3. **Build và độ bền dữ liệu** · Một Build thực từ Page rỗng tạo prototype chạy được, Screens, User Flow và Code trên đúng Page. Đổi Page trong khi streaming, thử lại sau lỗi, hủy, mở link kết quả và reload. Kiểm tra trên Local Agent và Cloud API nơi khả dụng. Hai lần gửi lặp request chỉ tạo một kết quả; hai phiên chỉnh cùng Page có phản hồi xung đột; chỉnh khác Page giữ đủ dữ liệu. Kiểm tra Ask/Plan ở chế độ đọc, Share Preview và ZIP mở đúng nội dung.

Kịch bản demo dùng **Onboarding** và **Thanh toán** trong cùng project thử. Tạo Thanh toán bằng **+ New**, mở lần lượt bốn tab rỗng, gửi Build rồi chuyển về Onboarding. Từ lượt chat mở bản Thanh toán vừa tạo, chạy thử một nhánh trong User Flow, đặt annotation, chuyển Page và mở lại annotation từ panel chung. Sau reload, so sánh nội dung, revision, danh sách Pages và hai mốc chat đã lưu.
