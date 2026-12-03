# proto.dsgn · Visual Edit

Trạng thái: Bản 0.4 · Đề xuất bổ sung tiêu chí nghiệm thu cho dark workbench. Phần thao tác trực tiếp và Properties đã chốt ở bản 0.3.\
Phạm vi: Dark workbench mặc định của proto.dsgn, gồm Screens và Preview\
Baseline Visual Edit V1 đã push: `codex/visual-edit-v1` · `9f1d73a3`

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

### Kiểm tra lại trên Magic Patterns v3

| Mã | Thao tác bằng ego browser | Kết quả quan sát |
|---|---|---|
| MP-10 | Bật Visual Edit và chọn heading hero | Panel mở với hướng dẫn chọn element. Click ban đầu chưa chọn được. Sau Refresh Preview, click bắt đúng `motion.h1`, hiện breadcrumb và `Hero.tsx`. Value có trạng thái khóa và **Change with AI**, còn padding chỉnh được. Ngữ cảnh `motion.h1` xuất hiện trong chat. |
| MP-11 | Nhập padding ngang `12` rồi kéo tay nắm hồng bên trái vào trong | Nhập số tác động ngay lên preview và mở footer **Unsaved Changes / Reset / Save**. Sau khi kéo một cạnh, ô padding ngang chuyển sang **Multiple**. CTA AI báo cần xử lý thay đổi hiện tại trước. |
| MP-12 | Reset, chọn lại heading rồi bấm `div` cha trong breadcrumb | Reset bỏ selection và xóa trạng thái bản nháp. Chọn lại heading cho thấy padding về `0`. Chọn `div` cập nhật panel sang Fill, Size, Auto layout với Direction, Alignment, Gap, Padding và Margin. |

Phiên thử v3 kết thúc sau Reset và project vẫn ở `v3`. Bản ghi chat có sẵn cho thấy một lượt Visual Edit trước đó tạo Version 3. Save/reload, ghi TSX, resize/gap bằng drag và undo của Magic Patterns chưa được kiểm tra bằng thao tác trong phiên này. [Project thử](https://www.magicpatterns.com/c/3ynbmcarmh2tc2qn1uhepr) · [Hướng dẫn Point-and-Edit](https://www.magicpatterns.com/blog/aeo/blog/use-case-workflow/point-and-edit-in-ai-design-tools-tweak-one-element-without-re-prompting)

### Đối chiếu Collab

| Phần | Hành vi trong code Collab | Quyết định cho proto.dsgn |
|---|---|---|
| Chọn đúng element | Iframe đo DOM/CSS, gửi selection ra workspace. Anchor đối chiếu selector, tag, fingerprint và có ID runtime trong phiên. [Inspector](https://github.com/anhphamwork99/collab/blob/main/public/refine-frame-inspector.js#L68) · [Identity](https://github.com/anhphamwork99/collab/blob/main/public/refine-frame-identity.js#L126) | Dùng bridge hiện tại của proto. Trước khi Save phải xác minh source anchor duy nhất bằng dữ liệu của đúng frame và revision. |
| Thao tác trực tiếp | Kéo resize/spacing, scrub số hoặc nhập field đều có preview tạm. Kết thúc thao tác mới ghi một nhóm thay đổi cho undo. [Picker](https://github.com/anhphamwork99/collab/blob/main/public/refine-frame-picker.js#L1538) · [Draft và history](https://github.com/anhphamwork99/collab/blob/main/ui/refine-draft.ts#L482) | Dùng một bản nháp cho panel và canvas. Giữ Save ghi HTML của proto và tạo lịch sử revision theo cơ chế hiện có. |
| Component động | React props và preview state do component đăng ký trước. [React bridge](https://github.com/anhphamwork99/collab/blob/main/src/refine-bridge-react.js#L72) | V1 hỗ trợ phần tử map được vào HTML. Field động có Inspect hoặc Edit with AI. Control theo props cần metadata rõ trước khi mở rộng. |

Triển khai bằng code của proto.dsgn, tham khảo hành vi Collab theo các nguồn trên. [Giấy phép Collab](https://github.com/anhphamwork99/collab/blob/main/LICENSE.md#noncompete)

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

### Thao tác trực tiếp trên canvas

- **Tay nắm.** Viền chọn có tay nắm resize khi field kích thước có thể ghi. Hover vùng padding hiện tay nắm theo cạnh và số đo. Với flex/grid có gap xác định được, hiện tay nắm giữa hai item hoặc hai track. Nếu `row-gap` và `column-gap` khác nhau, tay nắm chỉnh đúng trục. Margin chỉnh trong panel ở đợt này.
- **Đồng bộ.** Kéo theo cạnh cập nhật CSS px của đúng thuộc tính và panel theo từng lần vẽ. Ở zoom 50%, quãng kéo 10 px trên màn hình tương ứng 20 CSS px cho frame không có transform riêng. Nếu hệ tọa độ của element không thể quy đổi đáng tin cậy, dùng field trong panel. Pan, scroll và đổi kích thước viewport cập nhật vị trí overlay.
- **Ranh giới một lần kéo.** Bắt đầu giữ target, thuộc tính và giá trị gốc. Kéo chỉ thay đổi preview và số hiển thị. Thả chuột đưa giá trị cuối hợp lệ vào draft với một bước undo. `Esc`, mất pointer capture hoặc frame đổi phiên hủy phần thay đổi của lần kéo đó và giữ các draft trước. Kéo không đổi giá trị thì không tạo lịch sử. Mọi tay nắm đều có field tương ứng dùng được bằng bàn phím.
- **Responsive.** Với `Hug`/`Fill`, hiển thị kích thước đo bên cạnh mode. Nếu resize đòi đổi sang `Fixed`, báo trước khi ghi vào draft và cho undo cả mode lẫn kích thước trong một bước. Với giá trị liên kết token hoặc `auto`/`var()` mà thao tác kéo sẽ tạo override, hiển thị rõ hệ quả trước khi người dùng áp dụng.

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

| Hiện có trong dark workbench | Việc triển khai |
|---|---|
| [Workbench](../../apps/web/app/_workbench/workbench.tsx) điều khiển tab, Edit, selection, draft và lịch sử Atlas. [Screens board](../../apps/web/app/_workbench/screens-board.tsx) hiển thị frame, pan và zoom. | Dùng một luồng Visual Edit cho cả hai tab. Giữ draft khi đổi frame và gắn selection với đúng revision. |
| [VisualEditPanel](../../apps/web/src/components/VisualEditPanel.tsx) có Properties, undo và Save. [Canvas handles](../../apps/web/src/edit-mode/canvas-handles.ts) tính bounds và gửi các giai đoạn kéo. | Bổ sung resize theo trục, nhãn số đo, thông tin override và trạng thái khóa theo field. |
| [Source patches](../../apps/web/src/edit-mode/source-patches.ts) áp dụng thay đổi vào HTML đã xác minh. | Kiểm tra target duy nhất, ghi đúng artifact theo revision và thử lại với phiên trình duyệt mới. |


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
| VE-33 | Đặt padding ngang 12, kéo cạnh trái ở zoom 50%, kiểm tra cả Screens và Preview | Chỉ cạnh trái đổi. Ô ngang hiện Mixed, mở bốn cạnh thấy giá trị của từng cạnh. `Cmd/Ctrl+Z` một lần trả cả panel và canvas về 12. |
| VE-34 | Kéo gap trên flex hoặc grid có hai giá trị gap, rồi nhấn Esc hoặc đổi frame trong lúc kéo | Preview trả về giá trị trước lần kéo. Gap trục còn lại và draft đã có vẫn giữ nguyên. |
| VE-35 | Chỉnh size, padding và gap, chọn element khác trong cùng screen, rồi Save và reload | Footer giữ số target đã đổi. Ghi một batch, sau reload Screens và Preview đọc đúng giá trị đã lưu. |

## 10. Thứ tự triển khai

1. **Chọn và inspect:** Dock phải, một Edit state, hover/selection/breadcrumb, menu chọn element lồng nhau, HTML source mapping và field capability. Kiểm tra heading, button, link, form và container.
2. **Chỉnh và lưu:** Content, typography, colors, border, size, spacing, flex cơ bản, image tĩnh; live draft, danh sách thay đổi, reset từng field, Save/Discard, history, refresh và conflict. Nghiệm thu VE-01–19 và VE-21–31 cho các field tương ứng trong bản phát hành.
3. **Sửa qua AI:** Context chip theo selection, xử lý dirty, review ảnh hưởng và kết quả; nghiệm thu VE-20. CTA chỉ xuất hiện khi có đường xử lý khả dụng, hoặc hiện rõ cách kết nối agent.
4. **Mở rộng sau v1:** Breakpoint override authoring, mapping TSX/AST, thử và đổi variant, thay component dùng chung, multi-select và global token edit. Nghiệm thu VE-32. Chốt bằng fixture có shared source và breakpoint thực trước khi đưa ra UI.

**Ưu tiên của bản 0.3.** Thực hiện trên dark workbench và dùng chung `VisualEditPanel` cùng engine cập nhật HTML hiện có. Chốt hợp đồng thao tác resize và lịch sử trước, sau đó thêm tay nắm padding và gap trên Screens và Preview. Nghiệm thu VE-33–35 trên cùng một fixture có heading và container flex/grid.

Bộ fixture nên có HTML tĩnh, heading bọc inline markup, form input, link có edge, ảnh, flex/grid, token CSS, CSS responsive và DOM lặp. Các lần thử save/reload, undo/redo và conflict phải dùng project thử nghiệm để xác nhận thay đổi thật sự nằm trong artifact.


## 11. Các quyết định đã chốt ở v0.3

| Quyết định | Đề xuất |
|---|---|
| Chọn phần tử | Click chọn trực tiếp trong Edit. Breadcrumb, Shift và Chọn phần tử… xử lý parent/child và target chồng nhau. |
| Phạm vi ghi trực tiếp | HTML được quản lý bởi proto.dsgn. Chỉnh một element/instance, thông báo rõ all breakpoints. JSX/TSX qua AI khi có source context. |
| Ghi thay đổi | Live preview theo draft. Có xem trước/sau và bỏ từng field. Save tạo một revision cho batch. |
| Độ sâu của component trong V1 | Chỉ đưa lên panel các thuộc tính có mapping xác minh. Để variant playground, multi-select và cập nhật component dùng chung sang giai đoạn sau. |


## 12. Bổ sung v0.4 cho dark workbench

### 12.1 Hiện trạng và điều kiện nghiệm thu

Mở app local ở `/` phải vào dark workbench. Kiểm thử trên **Screens** và **Preview** trong giao diện đó. Các lượt kiểm tra hiện có đã chứng minh kéo một cạnh padding, resize từ một góc, kéo một trục gap, đồng bộ giá trị cơ bản với Properties và tải lại bản đã lưu của Atlas. Đây là phần đã có để xây tiếp. Nghiệm thu đầy đủ còn cần kiểm tra các điểm nắm theo trục, số đo trong lúc kéo, cảnh báo override, hai trục gap với giá trị khác nhau, giữ draft qua đổi màn và lưu vào artifact của project.

Atlas là dữ liệu mẫu để kiểm tra tương tác. Thay đổi Atlas hiện lưu theo trình duyệt. Để nghiệm thu persistence cho project thật, dùng một project thử có ít nhất hai màn và kiểm tra HTML đã ghi, tải lại trong phiên mới, mở màn đó ở cả hai tab, rồi kiểm tra export cùng revision.

### 12.2 Luồng chọn và kéo

1. Nhấn `E` hoặc nút bút. Di chuột trong frame để thấy viền hover của phần tử dưới con trỏ. Click để khóa selection và mở **Properties**. `Shift+Click` hoặc breadcrumb chọn parent. Trên Screens, mở đúng frame đang chọn. Trên Preview, click trong Edit dùng để chọn, còn click ở chế độ xem chạy tương tác của prototype.
2. Viền chọn và nhãn tag giữ vị trí khi pan, zoom, cuộn hoặc thay đổi viewport. Canvas và Properties cùng trỏ tới một phần tử. Cả hai tab dùng chung quy tắc chọn và cùng đọc bản nháp của màn đó.
3. Hover tay nắm hiển thị tên thuộc tính và giá trị hiện tại. Khi kéo, nhãn hiển thị giá trị px cạnh con trỏ và Properties cập nhật theo. Nhãn tránh che tay nắm. Khi có nhiều tay nắm sát nhau, tăng vùng bắt con trỏ và ưu tiên điểm gần nhất. Các ô tương ứng trong Properties dùng được bằng bàn phím.
4. Khi thả chuột, tạo một bước undo nếu giá trị thực sự đổi. `Esc`, mất pointer capture, rời frame đang chỉnh hoặc chuyển tool trong lúc kéo trả giá trị và mode về trước lần kéo. Bản nháp đã có được giữ. Thao tác click nhẹ hoặc kéo về đúng giá trị gốc không tạo bước undo.

### 12.3 Hợp đồng giữa canvas và Properties

| Tương tác | Canvas | Properties và kết quả lưu |
|---|---|---|
| Resize ngang | Kéo cạnh phải để chỉnh chiều rộng. | Chỉ đổi Width. Hiện giá trị khai báo và kích thước thực tế ở viewport nếu chúng khác nhau. |
| Resize dọc | Kéo cạnh dưới để chỉnh chiều cao. | Chỉ đổi Height. Có thể undo riêng lần kéo đó. |
| Resize hai trục | Kéo góc dưới phải. Giữ `Shift` để giữ tỷ lệ, ảnh mặc định giữ tỷ lệ. | Width và Height cập nhật theo cùng một lần kéo. Khi chiều nào bị min/max CSS giới hạn, hiện kích thước thực và ràng buộc đang áp dụng. |
| Padding | Bốn tay nắm theo cạnh. Kéo vào trong để tăng, kéo ra để giảm, chặn ở 0. | Chỉ ghi longhand của cạnh đã kéo. Ô gộp hiện **Mixed** khi hai cạnh khác nhau. Sửa ô gộp cập nhật hai cạnh tương ứng và tạo một bước undo. |
| Gap | Chọn container flex/grid. Hiện tay nắm theo khoảng trống giữa item hoặc track có thể đo, kể cả khi gap bằng 0. | Kéo ngang đổi Column gap. Kéo dọc đổi Row gap. Giá trị của trục còn lại giữ nguyên. Ô Layout cho biết trục nào đang áp dụng cho cách xếp item hiện tại. |
| Giá trị theo nội dung, container hoặc token | Trước khi kéo, tooltip chỉ rõ resize sẽ chuyển chiều liên quan sang **Fixed** hoặc thêm giá trị px riêng cho phần tử. Với tọa độ không đáng tin cậy, tay nắm ẩn và panel nêu lý do. | Phạm vi mặc định là **This element · All breakpoints**. Undo khôi phục cả giá trị lẫn mode hoặc binding trước kéo. Ô số dùng cùng đường ghi thay đổi với thao tác kéo. |

Properties chia nhóm theo phần tử được chọn. **Content** dành cho text, link hoặc ảnh có thể sửa. **Typography** chỉ hiện khi có text. **Appearance**, **Border**, **Layout** và **Spacing** hiển thị khi áp dụng được. Mỗi field có thể ở trạng thái sửa được, chỉ xem, có override cục bộ hoặc Mixed. Với field chỉ xem, thông báo nêu lý do và cho chuyển sang agent nếu đã kết nối.

### 12.4 Draft, Save và lỗi

- Draft theo project, revision gốc, màn và target. Khi click target khác hoặc đổi Screens ↔ Preview trong cùng project, giữ toàn bộ draft và số phần tử đã chỉnh. Bản xem mỗi màn áp dụng đúng draft của màn đó.
- Footer hiển thị số thay đổi, **Discard** và **Save**. Đổi project, đổi revision hoặc đóng workspace khi còn draft mở lựa chọn **Save / Discard / Stay**. Save tạo một revision cho cả batch và giữ scope của từng field. Draft bị lỗi chỉ rõ màn và field cần sửa.
- Khi lưu thất bại, giữ draft và cho retry. Nếu nguồn đổi giữa phiên, so sánh revision gốc và hiển thị conflict trước khi ghi. Khi reload sau Save, Properties và canvas đọc từ cùng bản đã lưu.
- Với build local, route mặc định và link tương thích đều mở dark workbench, dùng chung một triển khai Visual Edit. Test liên quan dữ liệu project phải dùng artifact của project, kèm một lượt reload bằng phiên trình duyệt mới.

### 12.5 Tiêu chí nghiệm thu bổ sung

| ID | Thử trên dark workbench | Kết quả |
|---|---|---|
| VE-36 | Kéo ngang 10 px ở zoom 50%, sau đó kéo dọc và kéo góc với `Shift`. | Kéo ngang thay đổi 20 CSS px. Hai thao tác theo cạnh chỉ đổi một chiều. Kéo góc giữ tỷ lệ. Số đo, viền và Properties khớp khi pan hoặc cuộn. |
| VE-37 | Chọn phần tử Fill có padding liên kết token. Kéo một cạnh padding rồi resize ngang. | Tooltip nêu override trước khi kéo. Undo riêng lần resize trả Width về Fill. Undo lần padding trả đúng binding token. |
| VE-38 | Grid có Row gap 16 và Column gap 24. Kéo lần lượt cả hai trục, hủy lần kéo thứ hai. | Trục thứ nhất giữ draft. Trục thứ hai trả về giá trị trước khi kéo. Layout và canvas khớp ở cả hai tab. |
| VE-39 | Chỉnh A, đổi sang B ở Screens rồi mở Preview của A. | Draft hai màn còn nguyên. Footer đếm đúng. Save và mở lại bằng phiên mới thấy kết quả đã ghi; export dùng cùng revision. |
| VE-40 | Kéo một grip rồi pan/scroll, đổi viewport hoặc mất pointer capture. Thử lại với element có CSS transform. | Gesture hoặc tiếp tục đúng tọa độ hoặc hủy sạch khi đổi phiên frame. Với transform không được hỗ trợ, dùng field Properties và thấy lý do ngay tại panel. |
| VE-41 | Dùng bàn phím mở Edit, di chuyển focus tới các field và thử thay giá trị. | Nhãn trường rõ, outline focus đủ tương phản trong dark mode. Gõ vào trường không kích hoạt shortcut toolbar. Save/undo đọc đúng cùng draft. |

### 12.6 Liên kết với User Flow

Tab **User Flow** hiển thị màn hình từ cùng revision với Preview. Graph nhận liên kết giữa các màn hiện có, hỗ trợ nối node bằng tay, thêm decision và đặt tên nhánh. **Import flow steps** nhận các dòng dạng `Màn A -> Màn B | Hành động`. Tiền tố `?` tạo decision. Khi người dùng mở một screen card, chuyển sang Preview của đúng màn và bật Visual Edit. Đường nối tạo trong graph phục vụ mô tả flow và lưu theo trình duyệt của workspace Atlas.

Đã có resize theo chiều ngang, dọc và góc, nhãn số đo, padding theo cạnh, gap theo trục và phím bổ trợ khi kéo padding. Properties có Horizontal, Vertical, Grid, lưới alignment, wrap, distribution, min/max và radius theo góc. Tiêu chí về lưu artifact của project thật ở VE-39 vẫn cần lượt nghiệm thu riêng.

**Thứ tự thực hiện.** Hoàn thành tay nắm resize theo từng trục, nhãn số đo và đồng bộ Properties trước. Tiếp theo là override, gap hai trục và hủy gesture. Cuối cùng nghiệm thu draft xuyên màn và persistence trên artifact project ở cả Screens và Preview.
