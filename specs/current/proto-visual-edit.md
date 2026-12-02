# proto.dsgn · Visual Edit

Trạng thái: Bản 0.2 · Đã duyệt cho Visual Edit V1\
Phạm vi: Workspace prototype, Canvas/Screens và Prototype preview\
Baseline khảo sát code local: `82683b27`

## 1. Mục tiêu

Designer bật Edit, trỏ vào UI đang render, chọn đúng phần tử và chỉnh thuộc tính trong panel phải. Thay đổi hợp lệ xuất hiện trên canvas trước khi ghi file. Designer có thể hoàn tác, bỏ bản nháp, hoặc gửi đúng phần tử sang agent khi giá trị không có điểm sửa trực tiếp đáng tin cậy.

Một thao tác chỉnh trên instance phải có phạm vi dễ hiểu: người dùng biết mình đang đổi phần tử nào, trên màn hình nào, ở revision và viewport nào. Sau Save, mở lại màn hoặc chạy flow phải thấy cùng kết quả. Saved revision và prototype đã publish phải giữ nguyên nội dung của revision đó.

Tài liệu này mô tả hành vi đích của Visual Edit trong workspace proto.dsgn. [Manual Edit Mode Requirements](manual-edit-mode-requirements.md) là tài liệu nền về engine HTML/CSS. [Manual edit direct manipulation](manual-edit-direct-manipulation.zh-CN.md) ghi các phương án thao tác trực tiếp của upstream. Trạng thái đích trong tài liệu này cần được triển khai và kiểm chứng riêng.

## 2. Khảo sát Magic Patterns

Đã thao tác bằng ego-browser trên [Magic Patterns Hero Section – Fork](https://www.magicpatterns.com/c/3ynbmcarmh2tc2qn1uhepr), phiên bản v2. Đã thử thay đổi cỡ chữ, nhãn nút và thêm viền ở bản nháp rồi Reset. Không bấm Save, không chạy agent. Bảng này chỉ ghi kết quả nhìn thấy trên project đó.

| Mã | Thao tác | Kết quả quan sát |
|---|---|---|
| MP-01 | Bật bút Visual Edit | Panel phải mở với hướng dẫn chọn element, Shift để chọn parent, Esc để hủy. Lần đầu click không bắt được target; Refresh Preview khôi phục khả năng chọn. |
| MP-02 | Chọn heading hero | Canvas hiện khung chọn và nhãn tag. Panel hiện đường dẫn DOM và Hero.tsx. Value bị khóa, có **Change with AI**. Typography, màu, viền, kích thước và spacing vẫn hiện. |
| MP-03 | Đổi Size của heading từ 44 sang 40 | Field nhận giá trị mới; footer hiện **Reset / Save** với shortcut Cmd/Ctrl+Enter. Chat nhắc lưu trước khi sửa bằng AI. |
| MP-04 | Reset rồi chọn nút Start for Free | Value là nhãn có thể sửa trực tiếp. Panel hiện button và Navbar.tsx; có màu chữ, màu nền và padding. |
| MP-05 | Đổi nhãn nút và chọn Add border | Xuất hiện trạng thái Unsaved Changes. Border có màu, độ dày, Toggle all sides và Remove border. Reset đưa preview về bản cũ và bỏ selection. |
| MP-06 | Click link Login khi Edit đang bật | Chọn tag a, không chạy điều hướng; thấy label và style. Không thấy field sửa đích liên kết trong panel của mẫu này. |
| MP-07 | Chọn nav qua breadcrumb | Panel chuyển sang container, ẩn Typography, hiện Position, Size, Fill, Border, Padding/Margin và Auto layout với direction, lưới alignment, gap và remove. |
| MP-08 | Mở menu đơn vị Size | Quan sát được px, Hug và Fill. Chưa kiểm tra CSS được ghi khi lưu. |
| MP-09 | Chọn textarea | Panel đổi theo target; ở mẫu này không có Typography/Value, có Fill, Border, size và spacing. Breadcrumb dài có nút mở toàn bộ hierarchy. Chat nhận ngữ cảnh textarea đã chọn. |

Ảnh người dùng cung cấp xác nhận panel Properties theo nhóm, nhãn tag, handles và trạng thái Value bị khóa. Save/reload, ghi TSX, resize bằng drag, đồng thời nhiều người, image, multi-select và quyền read-only không được kiểm nghiệm trong project tham chiếu. Tài liệu hãng mô tả Save và chuyển selection sang AI trong [hướng dẫn Point-and-Edit](https://www.magicpatterns.com/blog/aeo/blog/use-case-workflow/point-and-edit-in-ai-design-tools-tweak-one-element-without-re-prompting).

## 3. Luồng và bố cục workspace

**Đường chính:** Bật Edit → hover → chọn element → đọc thuộc tính → sửa → xem ngay → Save → chạy lại màn/flow.

- **V/Select** chọn frame hoặc node trên canvas. **E/Edit** bật picker bên trong frame HTML đang active. Khi bật Edit và chưa chọn gì, panel phải hiện một hướng dẫn gọn. Một click lên element chọn nó và mở inspector đầy đủ. Khi chuyển sang Hand (H), Comment (C), hoặc chạy prototype, xử lý bản nháp trước rồi nhường pointer cho tool mới.
- **Dev mode** tiếp tục hỗ trợ đọc properties. Điều hướng từ Inspect → Edit giữ selection nếu cùng frame/revision và map được target. Một panel phải có một nội dung active. Agent chat, comments và inspector dùng lại cơ chế dock/collapse của workspace.
- **Header inspector** có tên Visual Edit, nút quay lại hoặc đóng, breadcrumb, tag/role, tên component nếu xác minh được, file nguồn nếu có. Hiện nhãn scope khi sửa nhiều nơi. Body cuộn độc lập, footer Save/Discard giữ vị trí.
- **Canvas** phân biệt hover outline và selected outline. Hiện tag, khung giới hạn và handles theo khả năng chỉnh. Overlay đồng bộ scroll, zoom, pan, resize và viewport. Dock inspector mở không làm reset viewport, selection hoặc trạng thái runtime. Nếu workspace hẹp, dùng drawer có thể đóng và quay lại cùng selection.
- **Preview chạy thử** dùng pointer để tương tác. Edit mode chặn click chạy link, submit, gõ vào prototype, hoặc mở modal mới bằng hành động gốc. Để chỉnh hover, disabled, modal hoặc error, mở trạng thái cần chỉnh trong Run/Preview rồi vào Edit nếu target vẫn còn.
- **Canvas trống** bỏ chọn element khi sạch. Chọn frame có thể hiện thông tin frame như kích thước và breakpoint; thay đổi kích thước frame không được ghi nhầm thành CSS width/height của element trong iframe.

### Điều hướng target

| Kịch bản | Hành vi |
|---|---|
| Text trong button hoặc icon trong link | Chọn node có ý nghĩa gần điểm click nhất; dùng breadcrumb/tag menu để đi lên button/link hoặc chọn child. Part và component host có thể có field khác nhau. |
| Container lồng nhiều cấp | Breadcrumb root → target; click ancestor chuyển selection, Shift khi đang pick chọn parent, menu rút gọn cho path dài. Không dùng Shift làm multi-select ở bản đầu. |
| Nhiều frame cùng route | Scope luôn gồm artifact + screen/frame + revision + target ID; chọn node trên frame B không thay đổi bản nháp của A. Nếu cùng artifact, thông báo khi kết quả đã lưu sẽ xuất hiện ở cả hai. |
| Component lặp nhiều item | Mặc định sửa instance khi có định danh ổn định. Với item từ loop hoặc có cùng source anchor, không sửa file chung ngay; hiện phạm vi hoặc chuyển AI. |
| Parent bị che, element ẩn hoặc kích thước 0 | Picker chỉ chọn phần tử hit-test được. Element có source map nhưng đang ẩn có thể mở bằng layer/breadcrumb nếu khả dụng; không vẽ handle khi không có bounds. |
| Preview đang tải, frame lỗi hoặc stale | Hiện Loading, Retry hoặc Refresh. Không dùng lại target của frame cũ. Khi target trở lại thì reselect nếu ID/anchor khớp duy nhất. |
| Iframe không có bridge, ảnh chụp, SVG/canvas nội dung không phân rã | Cho chọn host và inspect kích thước khi có thể; chỉ sửa thuộc tính host nếu map được. Không giả định có DOM selectable bên trong. |

## 4. Thuộc tính và phạm vi chỉnh

Mỗi field có khả năng riêng: **Direct**, **Inspect only**, **Edit with AI**, hoặc **Not applicable**. Meta tối thiểu gồm giá trị đang render, giá trị có thể ghi nếu xác định được, nguồn (inline/rule/inherited/token/runtime/unknown), lý do khóa và phạm vi. Giá trị computed như 455 px hoặc màu inherited không tự tạo override chỉ vì mở panel.

| Nhóm | v1 – hành vi yêu cầu | Kịch bản đặc biệt |
|---|---|---|
| **Content** | Text thuần, text label của button/link khi map tới đúng text node; xuống dòng theo semantics của target. Native input hỗ trợ placeholder khi là attribute literal. | Khóa riêng Value nếu JSX expression, i18n, template động, rich text nhiều node, label từ API hoặc wrapper không có text node duy nhất. Khi một text node duy nhất cùng icon, chỉ ghi text node và giữ icon. Không nhầm input value lúc chạy với default cấu hình. |
| **Typography** | Font family, weight, size, italic, strikethrough, align; thêm line height/letter spacing nếu engine ghi được. Menu font chỉ liệt kê font khả dụng có xác nhận; phân biệt font thực tế và fallback. | Ẩn text controls với container không có nội dung text phù hợp. Một field bị khóa không ảnh hưởng field khác. Clear override trả về cascade trước đó. |
| **Colors** | Text, fill, opacity, swatch và hex/alpha; chọn token project khi đọc/ghi được binding. Hiện trong suốt đúng nghĩa. | Gradient, nhiều background layer, pseudo-element và state màu động hiển thị read-only hoặc AI. Đổi một màu instance không cập nhật token gốc. Binding có sẵn phải báo nếu đổi thành literal. |
| **Border** | Add/remove, màu, độ dày, style, radius; chỉnh theo trục hoặc từng cạnh khi engine hỗ trợ. | Hiện Mixed khi các cạnh không giống nhau. Mở/đóng chế độ từng cạnh giữ dữ liệu. Remove viền không thay đổi radius/fill. |
| **Size** | Width, height, Fixed px, Hug, Fill khi có mapping CSS rõ theo parent; hiển thị kích thước đo được cạnh chế độ. | Giữ nguyên responsive constraint đang có. Fill theo flex/grid hoặc block cần quy tắc riêng; nếu không chắc thì khóa mode. Kiểm tra min/max, overflow và aspect ratio. Số đo dựa trên CSS px trước zoom. |
| **Spacing** | Padding và margin theo hai trục hoặc bốn cạnh, live preview, reset override từng field. | Padding/gap/border width không âm; margin âm hợp lệ với cảnh báo overlap nếu phù hợp. Không biến auto/var() thành số khi mở hoặc đổi UI mode. |
| **Auto layout** | Với flex an toàn: row/column, main/cross align, gap, bật/tắt có preview. Lưới căn chỉnh map sang justify-content và align-items. | Nếu đang là grid, absolute layout, wrap hoặc CSS phức tạp, giữ mô hình gốc và khóa chuyển đổi dễ làm lệch layout. Remove auto layout khôi phục trạng thái trước khi bật nếu biết. |
| **Position và handles** | X/Y chỉ sửa khi có quy tắc rõ đối với vùng định vị. Resize tạo cùng bản nháp như field size, mỗi lần kéo là một thao tác undo. | Flow layout ưu tiên spacing/size, không ghi transform khi chỉ đo tọa độ. Hủy drag hoặc pointer capture mất trả về trước thao tác. Điều chỉnh theo zoom và theo tỷ lệ khi khóa aspect ratio. |
| **Link** | Sửa label ở node tĩnh; href riêng khi là literal và đích hợp lệ. | Liên kết thuộc Visual User Flow hiển thị đích và dẫn tới chỉnh edge bằng thao tác riêng. Publish giữ routing; validation cho URL sai hoặc đích không tồn tại. |
| **Image/media** | Ảnh tĩnh cho thay asset và alt khi source hỗ trợ, hiện loading/error, dùng lại asset picker. Media khác cho xem bounds/metadata tối thiểu. | Giữ aspect ratio mặc định; ảnh lỗi còn fallback. Với picture/srcset hoặc background nhiều lớp, chỉ sửa khi engine biết toàn bộ phạm vi. Canvas/SVG có thể chỉnh host, không sửa từng nét ở v1. |
| **Component props / variants** | Hiện tên/variant chỉ khi có mapping xác minh. Nếu chỉ nhận diện DOM, hiện tag và nội dung. | Đổi shared source/variant cho mọi instance, global token, multiselect và editing JSX props phức tạp ở phase sau. Mọi thao tác mở rộng phạm vi phải có danh sách ảnh hưởng và xác nhận trong UX. |

Giá trị shorthand chỉ hiển thị dạng tổng hợp khi represent được đầy đủ. Ví dụ top 8, bottom 16 thì field Vertical hiện Mixed. Gõ 12 vào Vertical chủ động đổi cả hai cạnh, giữ Left/Right. Value 0 là giá trị hợp lệ, ô rỗng đang gõ không tự đồng nghĩa với Clear.

## 5. Bản nháp, Save, undo và lỗi

**Trạng thái:** Idle → Selecting → Selected/Clean → Dirty → Saving → Saved. Invalid, conflict, save error và mất target là nhánh phục hồi riêng.

| Hành động hoặc tình huống | Kết quả |
|---|---|
| Gõ thay đổi hợp lệ | Áp patch tạm vào preview. Giữ focus/caret; đồng bộ outline, đo kích thước và nhóm phụ thuộc. Footer hiện Unsaved changes. |
| Giá trị chưa hoàn chỉnh hoặc sai | Giữ input để sửa, hiện lý do ngay tại field. Canvas giữ giá trị hợp lệ gần nhất. Disable Save khi còn thay đổi invalid. |
| Save hoặc Cmd/Ctrl+Enter | Validate toàn bộ patch, đối chiếu base revision, ghi một batch và một history entry. Double click/retry cùng ID không tạo thêm commit. Chỉ hiện Saved sau khi lưu được. |
| Discard / Reset draft | Khôi phục ảnh preview theo bản đã lưu và xóa patch nháp. Giữ selection nếu target vẫn tồn tại. Reset field là thao tác khác, chỉ xử lý override của field đó. |
| Undo/Redo | Khi sửa text ưu tiên native text undo. Ngoài input, hoàn tác draft theo thao tác; nếu clean, undo/redo lượt lưu gần nhất bằng revision mới. Chỉnh mới sau undo xóa redo của nhánh đó. |
| Đổi element trong cùng artifact/frame | Giữ draft của các target, footer hiện tổng số phần tử đã đổi. Quay lại target trước thấy bản nháp. Không trộn patch từ source/revision khác. |
| Đổi file, route, revision, tool, đóng editor | Nếu có dirty, hỏi Save / Discard / Stay. Trong khi Saving giữ chuyển hướng pending; khi lỗi thì ở lại với bản nháp. Đổi breakpoint ở cùng screen được phép xem lại draft, giữ scope đã đặt. Reload/đóng tab dùng cảnh báo rời trang nếu môi trường hỗ trợ. |
| File đổi do agent, external edit hoặc collaborator | So sánh base revision và source anchor. Nếu cùng field/target bị đổi hoặc mapping không còn duy nhất, hiển thị conflict và giá trị hai bên. Không ghi đè âm thầm; cho reload, sao chép thay đổi nháp hoặc áp lại sau xác nhận. |
| Lỗi ghi file/network/đĩa, timeout | Giữ draft, hiển thị Retry và nguyên nhân phù hợp. Khi timeout, kiểm tra thao tác trước đã commit chưa. Không đổi history, thumbnail, export hoặc review link sang revision chưa lưu được. |
| Save thành công nhưng render fail | Tách trạng thái file đã lưu khỏi trạng thái preview. Cho Refresh và Revert to previous revision. Giữ revision trước để phục hồi. |
| View-only, revision cũ hoặc bản đã publish | Cho Inspect. Disable Save; nếu cần sửa mở bản đang làm việc hoặc tạo revision dựa trên bản cũ. Bản publish giữ snapshot đã duyệt. |
| Escape | Đóng popup đang mở trước. Khi nhập text, Esc hủy input đang sửa nếu control hỗ trợ. Ngoài input, bỏ chọn khi clean hoặc áp quy tắc dirty. |

## 6. Edit with AI

- Nút xuất hiện cạnh field có lý do khóa, hoặc ở header để yêu cầu thay đổi phức tạp. Chọn phần tử chuẩn bị context trong composer. Agent chỉ chạy khi người dùng gửi yêu cầu.
- Payload có project/artifact, route, frame, viewport, revision, target ID, tag, breadcrumb, đoạn source có liên quan nếu tìm được, field cần đổi, phạm vi và yêu cầu. Dữ liệu nhạy cảm trong input runtime không đưa vào prompt. Nếu chỉ biết DOM, ghi rõ source chưa xác minh.
- Có bản nháp thì giải quyết Save / Discard / Stay trước. Giữ source anchor để chọn lại sau khi agent xong; nếu không xác định duy nhất thì báo và cho chọn lại.
- Agent đề xuất thay đổi có preview/diff. Review file và target bị ảnh hưởng trước khi accept. Nếu cần sửa parent, component dùng chung, route hoặc logic, nêu phạm vi và xin xác nhận trong sản phẩm trước khi áp dụng. Nếu agent offline/lỗi, giữ selection và prompt, cho retry.
- Ví dụ: heading có hai đoạn tĩnh ngăn bởi markup nên Value gộp bị khóa. Người dùng vẫn đổi size 44 → 40 trực tiếp. Muốn đổi câu, CTA tạo prompt scoped cho heading và yêu cầu giữ ngắt dòng/animation. Button label đơn thì sửa trực tiếp.

## 7. Mô hình lưu, responsive và tích hợp

- **Source of truth:** artifact source đã lưu theo revision. Preview, thumbnail, Export và Run Flow render cùng artifact/revision. Draft chỉ hiển thị trong editor cho tới khi lưu.
- **TargetRef:** `projectId, artifactId/path, screenId, route, frameId, renderSessionId, baseRevision, elementId, sourceAnchor?`. Ưu tiên `data-od-id` bền, sau đó source path đối chiếu tag/anchor. CSS selector hoặc DOM position đơn lẻ chỉ để tìm lại candidate, không dùng để commit nếu ambiguous.
- **Edit batch:** `operationId, baseRevision, scope, patches[]`; mỗi patch lưu target, property, typed value hoặc clear override, đơn vị và phạm vi. Lưu metadata của revision và bản trước để undo. Nguồn có scripts/DOM tạo runtime cần mapping tương ứng. v1 hỗ trợ HTML do proto.dsgn quản lý; JSX/TSX được inspect hoặc giao AI cho tới khi có adapter source map và patch theo AST.
- **Responsive:** mặc định ghi style base, hiện nhãn “All breakpoints”. Xem trong Mobile không tự tạo mobile override. Nếu nguồn có rule theo breakpoint nhưng chưa ghi an toàn, hiện computed value và nguồn, cho AI sửa rule. **This breakpoint** chỉ bật khi có mechanism lưu rule đã kiểm chứng. Đổi scale canvas không làm đổi CSS.
- **Flow:** node giữ liên kết tới screen/state/artifact, không giữ bản sao HTML. Đổi style/copy không tự sửa edge hoặc tạo node mới. Cập nhật thumbnail theo revision sau Save; lần Run Draft tiếp theo dùng cùng revision. Prototype revision đã chốt và phiên review đang pin revision tiếp tục dùng bản tương ứng. Khi Canvas/Screens là nguồn của một prototype revision riêng đã sinh, hiển thị revision nguồn và báo prototype cần tạo revision mới.
- **Bridge:** iframe ở trong sandbox; host nhận dữ liệu theo đúng frame/window, phiên render và schema cho phép. Chặn message stale và từ iframe khác. Validate text, URL, CSS và asset trước khi ghi; source preview bảo toàn cơ chế cách ly hiện có. Chừa thuộc tính nội bộ của bridge ra khỏi artifact được export.
- **Hiệu năng:** cập nhật outline cùng lịch paint; chỉ render panel cho active frame. Giữ scroll, selection và trạng thái UI khi có thể apply tại chỗ. Chỉ refresh preview nếu thao tác cần rebuild hoặc apply tại chỗ không còn an toàn, đồng thời báo rõ nếu mất form state.

### Đối chiếu repo

| Hiện có trong checkout | Việc triển khai |
|---|---|
| [PrototypeWorkspace.tsx](../../apps/web/src/components/PrototypeWorkspace.tsx) có Edit toolbar và dock Properties của Dev mode. Toolbar Edit kích hoạt toggle trong FileViewer qua DOM. | Điều khiển Edit bằng state/callback từ workspace, có đúng một active frame và một inspector dock. Giải quyết dirty trước khi đổi tool. |
| [FileViewer.tsx](../../apps/web/src/components/FileViewer.tsx) quản lý manual mode, preview, selection, draft, save, history và panel nổi. [ManualEditPanel.tsx](../../apps/web/src/components/ManualEditPanel.tsx) có field và adapter gọi style change. | Dùng lại các field và patch có sẵn, render panel phải. Rà lại các đường chỉnh style, drag và content để thống nhất hợp đồng preview tạm → Save 1 batch. |
| [bridge.ts](../../apps/web/src/edit-mode/bridge.ts), [types.ts](../../apps/web/src/edit-mode/types.ts) và [source-patches.ts](../../apps/web/src/edit-mode/source-patches.ts) có ID/path, bounds, nhóm field, serializer và xử lý link/image/text/style. | Bổ sung field capability và provenance, breadcrumb, bảo vệ revision, phạm vi instance/breakpoint, và mapping trường hợp động. Kiểm tra patch target duy nhất trước khi lưu. |
| [PropertiesPanel.tsx](../../apps/web/src/components/PropertiesPanel.tsx) là inspector riêng cho Dev mode. | Chia sẻ descriptor/các dòng hiển thị có thể tái sử dụng. Dev mode và Edit dùng chung thông tin target, với quyền ghi được quyết định rõ theo mode. |

## 8. Bổ sung từ Figma và Magic Patterns

Giữ luồng chọn → sửa → Save của Magic Patterns. Dùng Figma để làm rõ hai việc khó hơn: chọn đúng phần tử trong cấu trúc lồng nhau và biết mỗi thay đổi sẽ ảnh hưởng tới đâu. Các hành vi trong bảng dưới đây là đề xuất cho proto.dsgn.

| Tham chiếu | Quyết định cho proto.dsgn | Ưu tiên |
|---|---|---|
| Figma có Select Layer cho các đối tượng dưới con trỏ, điều hướng parent/child và highlight liên kết giữa layer list với canvas. [Select layers](https://help.figma.com/hc/en-us/articles/360040449873-Select-layers-and-objects) | Click vẫn chọn trực tiếp theo Magic Patterns. Thêm menu **Chọn phần tử…** từ nhãn tag để gỡ tình huống text, icon, wrapper hoặc lớp overlay nằm cùng chỗ. Rê qua một mục sẽ xem outline trước khi chọn. | V1 |
| Figma gom các thuộc tính component và nested instance đã expose vào panel phải. [Component properties](https://help.figma.com/hc/en-us/articles/5579474826519-Explore-component-properties) | Ưu tiên **Component properties** khi có khai báo đáng tin cậy. V1 chỉ expose field đã map được, ví dụ label literal. Sau v1 thêm variant, hiện/ẩn icon và đổi icon qua danh sách tương thích. | V1 có giới hạn + sau V1 |
| Figma cho reset từng override hoặc cả instance. [Apply changes to instances](https://help.figma.com/hc/en-us/articles/360039150733-Apply-changes-to-instances) | Hiển thị field đã chỉnh trong draft và field có override đã lưu. Cho **Bỏ thay đổi nháp của field** và **Gỡ override** đúng ngữ cảnh. Footer Discard bỏ toàn bộ draft. | V1 |
| Figma Dev Mode hiển thị tên biến, mode và giá trị sau khi resolve alias. [Variables in Dev Mode](https://help.figma.com/hc/en-us/articles/27882809912471-Variables-in-Dev-Mode) | Luôn ưu tiên tên token thực đang dùng. Khi mở chi tiết, thấy giá trị được resolve trong theme hiện tại, nguồn và danh sách token tương thích. Giá trị trùng màu chỉ là gợi ý. | V1 khi có nguồn xác minh |
| Figma dùng Fixed/Hug/Fill, với kết quả phụ thuộc vào layout của parent và child. [Auto layout](https://help.figma.com/hc/en-us/articles/360040451373-Guide-to-auto-layout-in-Figma) | Hiện cả **Sizing mode** và **Rendered size**. Cho xem ảnh hưởng lên parent/sibling trước khi lưu. Chỉ đề xuất các mode mà layout hiện tại hỗ trợ. | V1 |
| Figma có component playground trong Inspect để thử thuộc tính mà không đổi thiết kế. [Guide to inspecting](https://help.figma.com/hc/en-us/articles/22012921621015-Guide-to-inspecting) | Khi đã có variant mapping, thêm **Thử variant** trong inspector. Preview tạm trong vùng riêng, có nút rõ ràng để đưa lựa chọn vào draft của instance đang chọn. | Sau V1 |
| Magic Patterns dùng cùng selection cho Visual Edit và prompt có ngữ cảnh. [Point-and-Edit](https://www.magicpatterns.com/blog/aeo/blog/use-case-workflow/point-and-edit-in-ai-design-tools-tweak-one-element-without-re-prompting) | Cho mở chat từ field bị khóa và đánh dấu chính xác field cần sửa. Khi mở đề xuất, hiện trước/sau và các file hoặc instance bị ảnh hưởng. | V1 |

### 8.1 Chọn phần tử lồng nhau

- Menu **Chọn phần tử…** liệt kê các target hợp lệ tại vị trí click, gồm element đang chọn, cha gần nhất và các target khác có bounds trùng điểm. Mỗi dòng có tên ngắn, tag, loại component nếu biết và trạng thái khóa. Rê chuột hoặc focus một dòng highlight target mà chưa đổi selection.
- Menu dùng được bằng bàn phím. Enter trong menu chọn dòng. Escape đóng và trả focus về nơi mở menu. Tab giữ chức năng điều hướng focus của trình duyệt. Trong picker, breadcrumb và menu là đường dự phòng khi Shift không có trên thiết bị cảm ứng.
- Nếu target có nội dung lặp, thêm ngữ cảnh ngắn từ frame hoặc instance. Ví dụ `Pricing / Team / CTA` giúp phân biệt với `Pricing / Free / CTA`. Khi source không phân biệt được hai instance, cả hai vẫn Inspect được và field có nguy cơ ghi nhầm chuyển sang AI.

### 8.2 Phân cấp nhóm trong inspector

- Đầu panel đặt **tên phần tử, breadcrumb và scope**. Với instance có metadata, đặt nhóm **Component properties** trước. Chọn button thấy Label trước, chọn container thấy Layout trước, chọn ảnh thấy Asset và Alt text trước. Các field còn lại nằm trong Typography, Appearance và Layout.
- Duy trì trạng thái mở/đóng theo nhóm khi đổi target cùng loại. Không giữ focus ở field thuộc target cũ. Nếu một field có nhiều giá trị hoặc nhiều nguồn dữ liệu, hiển thị rõ **Mixed**, **Inherited** hoặc **Unknown** tùy trường hợp.
- Hover hoặc focus một dòng có ánh xạ tới phần tử con thì highlight phần tử đó. Một lần chọn Card có thể tìm thấy Label của CTA đã expose, còn các CSS chi tiết của CTA nằm ở selection của chính CTA.
- Với thay đổi bố cục, cho xem khung parent và vùng padding/gap khi người dùng focus field tương ứng. Ví dụ đổi CTA sang Fill trong row thì làm rõ hướng mở rộng và sibling nào bị đẩy. Khi quan hệ parent Hug/child Fill chưa có mapping an toàn, tắt lựa chọn và giải thích ngay tại field.

### 8.3 Phân biệt giá trị và phạm vi

| Nội dung hiển thị | Quy tắc |
|---|---|
| **Rendered value** | Kết quả ở viewport, theme và trạng thái hiện tại. Một link hiển thị rộng 113 px có thể đang Hug. Chỉ đổi sang Fixed khi người dùng chọn mode đó hoặc kéo tay nắm được phép ghi Fixed. |
| **Source value** | Giá trị thật trong source nếu xác minh được. Ví dụ `var(--color-action)`. Thông tin CSS rule/binding có thể mở từ dòng field. |
| **Draft** | Giá trị đang thử và chưa lưu. Dòng thay đổi cho xem trước/sau và có nút bỏ riêng field. Nếu quay về đúng giá trị đã lưu và cùng binding, bỏ cờ dirty của field. |
| **Override đã lưu** | Chỉ hiện khi app xác định được declaration/binding thuộc riêng target. **Gỡ override** tạo patch nháp, để cascade hoặc giá trị gốc của component áp lại. Khi một declaration kiểm soát nhiều field, cho xem những field bị ảnh hưởng trước khi gỡ. |
| **Scope** | Trong V1, UI nêu rõ instance/element và phạm vi all breakpoints. Đổi theme hoặc viewport chỉ đổi ngữ cảnh đang xem. Việc đổi định nghĩa component, token chung hoặc một breakpoint riêng cần thao tác với phạm vi tương ứng. |

Ví dụ: nút đang dùng `--color-action`. Nếu chọn token khác, patch lưu binding mới. Nếu người dùng chọn màu hex, panel báo instance sẽ dùng màu riêng ở các theme được áp dụng. Khi gỡ màu riêng, token đang có hiệu lực trở lại. Nếu chưa xác định được binding gốc, cho inspect màu đang render hoặc chuyển AI.

### 8.4 Review thay đổi trước Save

- Footer hiển thị số **phần tử đã sửa**. Bấm vào số đó mở danh sách patch nhóm theo element. Mỗi dòng có field, giá trị trước → sau, scope và nút bỏ riêng. Bấm tên element quay về selection nếu vẫn xác định được.
- **Xem bản đã lưu** cho chuyển nhanh giữa preview của revision gốc và draft bằng cùng viewport. Không làm mất draft. Trạng thái đang xem luôn hiện rõ; Save ghi draft dù người dùng vừa xem bản đã lưu.
- Với variant hoặc chỉnh nhiều instance ở phase sau, chỉ hiện field ghi được trên mọi target. `Mixed` thể hiện các giá trị khác nhau. Trước khi ghi, cho xem số instance, overrides sẽ giữ và overrides không còn tương thích. Không lưu một phần batch nếu có target không thể áp dụng.
- Các thao tác cấu trúc như đổi tag, di chuyển trong DOM, xóa phần tử hoặc đổi interaction phải xem xét liên kết của prototype. Nếu thao tác làm mất đích của flow edge, chặn Save của patch đó và chỉ rõ edge để người dùng xử lý. Các chỉnh sửa về style và copy không thay đổi graph.

## 9. Kịch bản nghiệm thu

| ID | Given / When | Then |
|---|---|---|
| VE-01 | Preview mode, bấm link hoặc nhập form | Prototype hoạt động. Bật E rồi bấm cùng chỗ thì chọn element và mở panel. |
| VE-02 | Bật Edit; hover qua text trong button rồi chọn parent bằng Shift/breadcrumb | Outline và panel cùng trỏ đến target hoặc parent; không click-through. |
| VE-03 | Heading động có field khóa; chỉnh size và color | UI preview đổi, Value giữ khóa, CTA AI nêu lý do. |
| VE-04 | Button có icon + một text node; sửa nhãn | Icon, aria/context tương ứng và click behavior giữ nguyên. Với nhiều text node thì field khóa hoặc yêu cầu chọn child. |
| VE-05 | Link literal; đổi label/href rồi chạy preview | Đích đúng với quyền/scope đã chọn. Link có edge thì UI dẫn đến sửa edge, không thay URL ngầm. |
| VE-06 | Container có padding Mixed và 1 cạnh border | Chỉnh vertical chỉ đổi hai cạnh. Add/Remove border cập nhật preview và undo được. |
| VE-07 | Parent flex; đổi row → column, gap, rồi Hug/Fill | Alignment và size đúng theo parent, không ép width fixed từ computed width. |
| VE-08 | Chọn container grid hoặc CSS expression unsupported | Panel inspect được, thao tác phá mô hình layout bị khóa kèm lý do. |
| VE-09 | Đổi font/weight, nhập size âm hoặc giá trị sai | Không ghi giá trị lỗi; có cách sửa, revert hoặc reset. Fallback font được phản ánh đúng. |
| VE-10 | Thay ảnh, asset tải lỗi | Giữ ảnh đang dùng và draft cho retry. Khi tải thành công giữ alt phù hợp và kích thước đã đặt. |
| VE-11 | Zoom/pan/scroll, đổi viewport hoặc mở dock | Bounds chính xác, không reload tùy tiện, selection còn nếu target vẫn tồn tại. |
| VE-12 | Sửa A → chọn B → sửa B → quay lại A | Hai draft còn nguyên, Save ghi đúng batch, reload tái hiện đúng UI. |
| VE-13 | Sửa rồi nhấn Esc, đóng panel hoặc đổi file | Hiện Save / Discard / Stay khi có draft. Discard phục hồi màn đã lưu. |
| VE-14 | Save, undo, redo, sửa mới | Mỗi mốc có history đúng; undo không xóa thay đổi ngoài phạm vi; nhánh redo cũ hết hiệu lực. |
| VE-15 | Timeout, lỗi persist hoặc render fail | Có trạng thái riêng và cách tiếp tục; không ghi trùng revision khi retry. |
| VE-16 | Agent hoặc file ngoài thay đổi target giữa phiên | Phát hiện conflict, không ghi nhầm vào sibling thay thế, có đường reselect/reapply. |
| VE-17 | Mở hai viewport dùng cùng artifact, chỉnh trên Mobile | Scope All breakpoints được báo trước; artifact lưu đúng, hai frame cùng nguồn refresh. |
| VE-18 | Luồng có node UI và nhánh lỗi; sửa copy màn lỗi | Run draft mới, canvas preview và export cùng revision cho kết quả phù hợp; điều kiện edge và snapshot publish giữ nguyên. |
| VE-19 | Chọn source không truy được hoặc ảnh chụp; user view-only | Có trạng thái inspect hoặc unavailable đúng nguyên nhân, Save không khả dụng. |
| VE-20 | Bấm Change with AI lúc dirty, khi agent offline, và sau source thay đổi | Dirty được giải quyết trước khi gửi, prompt còn khi offline, kết quả có diff theo phạm vi và reselect an toàn. |
| VE-21 | Dùng bàn phím, zoom canvas và phím tắt trong textbox | Focus rõ, trình đọc màn hình đọc target và trạng thái lưu; phím E/V/H/C không bắt khi gõ, không xung đột Meta/Ctrl hoặc IME. |
| VE-22 | Hai instance lặp cùng source hoặc cùng token | Sửa instance đúng nếu map được; khi không đủ bằng chứng, chỉ Inspect/AI và nêu phạm vi thay vì sửa cả nhóm. |
| VE-23 | Preview bridge reconnect hoặc nhận phản hồi từ frame đã đóng | UI chờ đúng render session, không apply patch từ session cũ; có nút Retry/Refresh. |
| VE-24 | Chọn element đang ở hover/error/modal state rồi ghi thay đổi | Panel nói rõ scope. Khi không map được pseudo-state hoặc runtime style, không ghi đè base style như thể chỉ đổi state đó. |

| VE-25 | Click vào vùng icon, text và wrapper chồng nhau, mở Chọn phần tử… | Hover/focus từng mục vẽ đúng outline. Chọn mục mới cập nhật breadcrumb và field, Escape trả focus về nhãn tag. |
| VE-26 | Chọn Card có CTA label đã được expose và chọn Card thiếu metadata | Card đầu mở control của CTA và highlight đúng child. Card sau chỉ hiện field DOM đã xác minh. |
| VE-27 | Field có token, chọn màu riêng, Save, rồi gỡ override | Panel phân biệt binding, giá trị đã resolve và override. Gỡ override tạo draft, trả đúng cascade sau Save. |
| VE-28 | Đổi theme khi đang có draft màu hoặc breakpoint khi đang có draft size | Panel cập nhật rendered value, cho thấy scope không đổi. Patch vẫn giữ nguyên giá trị và binding dự kiến. |
| VE-29 | Chọn Hug/Fill khi parent có constraints, rồi kéo handle sang Fixed | Rendered size và mode được phân biệt. Lựa chọn thiếu mapping bị khóa, thao tác Fixed có phạm vi rõ và undo được. |
| VE-30 | Sửa hai field của A và một field của B, mở danh sách thay đổi và bỏ một field | Số target đúng, các draft còn lại giữ nguyên. So sánh bản đã lưu và draft không phát sinh commit. |
| VE-31 | Dùng thao tác cấu trúc khiến một flow edge mất đích | Nêu rõ edge bị ảnh hưởng. Preview không ghi patch cấu trúc cho đến khi người dùng đã xử lý đích. |
| VE-32 | Sau V1, thử variant có label override hiện tại hoặc chọn nhiều instance có giá trị Mixed | Thử variant không tạo draft cho đến khi áp dụng. Danh sách thay đổi chỉ ra override tương thích/mất và số instance được đổi. Lỗi ở một target chặn batch. |

## 10. Thứ tự triển khai

1. **Chọn và inspect:** Dock phải, một Edit state, hover/selection/breadcrumb, menu chọn element lồng nhau, HTML source mapping và field capability. Kiểm tra heading, button, link, form và container.
2. **Chỉnh và lưu:** Content, typography, colors, border, size, spacing, flex cơ bản, image tĩnh; live draft, danh sách thay đổi, reset từng field, Save/Discard, history, refresh và conflict. Nghiệm thu VE-01–19 và VE-21–31 cho các field tương ứng trong bản phát hành.
3. **Sửa qua AI:** Context chip theo selection, xử lý dirty, review ảnh hưởng và kết quả; nghiệm thu VE-20. CTA chỉ xuất hiện khi có đường xử lý khả dụng, hoặc hiện rõ cách kết nối agent.
4. **Mở rộng sau v1:** Breakpoint override authoring, mapping TSX/AST, thử và đổi variant, thay component dùng chung, multi-select và global token edit. Nghiệm thu VE-32. Chốt bằng fixture có shared source và breakpoint thực trước khi đưa ra UI.

Bộ fixture nên có HTML tĩnh, heading bọc inline markup, form input, link có edge, ảnh, flex/grid, token CSS, CSS responsive và DOM lặp. Các lần thử save/reload, undo/redo và conflict phải dùng project thử nghiệm để xác nhận thay đổi thật sự nằm trong artifact.


## 11. Các quyết định trong bản chờ duyệt

| Quyết định | Đề xuất |
|---|---|
| Chọn phần tử | Click chọn trực tiếp trong Edit. Breadcrumb, Shift và Chọn phần tử… xử lý parent/child và target chồng nhau. |
| Phạm vi ghi trực tiếp | HTML được quản lý bởi proto.dsgn. Chỉnh một element/instance, thông báo rõ all breakpoints. JSX/TSX qua AI khi có source context. |
| Ghi thay đổi | Live preview theo draft. Có xem trước/sau và bỏ từng field. Save tạo một revision cho batch. |
| Độ sâu của component trong V1 | Chỉ đưa lên panel các thuộc tính có mapping xác minh. Để variant playground, multi-select và cập nhật component dùng chung sang giai đoạn sau. |
