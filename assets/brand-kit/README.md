# Proto.dsgn — Brand Identity Kit v1.0 (Final · Symbol 03: XOR Frames)

Bộ nhận diện chính thức cho **Proto.dsgn** theo phong cách **Monochrome Pixel (2 màu Trắng – Đen thuần vô sắc)**, chốt trên biểu tượng **XOR Frames (`6×6` Pixel Matrix)**.

---

## 1. Cấu trúc gói tài nguyên (`proto-dsgn-brand-kit/`)

```text
proto-dsgn-brand-kit/
├── README.md
├── brand-kit.html                         # Trang xem nhanh toàn bộ bộ nhận diện & loop loader
├── svg/
│   ├── logo-mark.svg                      # Symbol 64×64 (currentColor — ưu tiên cho web/React)
│   ├── logo-mark-dark.svg                 # Symbol #FFFFFF cho nền tối
│   ├── logo-mark-light.svg                # Symbol #0A0A0A cho nền sáng
│   ├── lockup-horizontal-dark.svg         # Lockup ngang cho nền tối
│   ├── lockup-horizontal-light.svg        # Lockup ngang cho nền sáng
│   ├── lockup-stacked-dark.svg            # Lockup dọc cho nền tối
│   ├── lockup-stacked-light.svg           # Lockup dọc cho nền sáng
│   ├── app-icon-dark.svg                  # App icon squircle 512×512 (Dark)
│   ├── app-icon-light.svg                 # App icon squircle 512×512 (Light)
│   ├── favicon.svg                        # SVG favicon cho trình duyệt
│   └── motion/
│       ├── agent-frame-01.svg             # 01 · FRAME A
│       ├── agent-frame-02.svg             # 02 · SHIFT
│       ├── agent-frame-03.svg             # 03 · XOR (trạng thái tĩnh mặc định)
│       ├── agent-frame-04.svg             # 04 · LINKED
│       └── agent-loader.svg               # Animated SVG loop (currentColor)
├── motion/                                # Bộ animation Loading State chạy loop (4 frames · 360ms/step)
│   ├── proto-loader.svg                   # Animated SVG (currentColor, hỗ trợ prefers-reduced-motion)
│   ├── proto-loader-dark.svg              # Animated SVG #FFFFFF (nền trong suốt)
│   ├── proto-loader-light.svg             # Animated SVG #0A0A0A (nền trong suốt)
│   ├── proto-loader-badge-dark.svg        # Animated SVG kèm nền vuông bo #0A0A0A
│   ├── proto-loader-dark.gif              # GIF loop 256×256 nền tối (Notion/Slack/Slide)
│   ├── proto-loader-light.gif             # GIF loop 256×256 nền sáng
│   ├── proto-loader-transparent.webp      # Animated WebP lossless nền trong suốt
│   ├── proto-loader-dark.webp             # Animated WebP lossless nền tối
│   ├── proto-loader.lottie.json           # Lottie JSON v5.7.4 (25fps, 36 frames = 1.44s loop)
│   ├── proto-loader-spritesheet.png       # Sprite sheet 4 frames (256×64 @1x)
│   ├── proto-loader-spritesheet@2x.png    # Sprite sheet 4 frames (512×128 @2x)
│   ├── ProtoLoader.tsx                    # React + TypeScript component (tự pause khi off-screen)
│   └── proto-loader.css                   # Stylesheet đi kèm ProtoLoader.tsx
├── png/
│   ├── logo-mark-dark-512.png
│   ├── logo-mark-light-512.png
│   ├── app-icon-dark-1024.png / 512.png
│   ├── app-icon-light-1024.png / 512.png
│   ├── apple-touch-icon-180.png
│   ├── favicon-32.png / favicon-16.png
│   └── og-card-dark-1200x630.png / light-1200x630.png
└── tokens/
    ├── tokens.css                         # CSS custom properties (Dark default + Light theme)
    └── tokens.json                        # W3C Design Tokens JSON (code & Figma Tokens Studio)
```

---

## 2. Quy chuẩn biểu tượng & Loading State

- **Biểu tượng chính (`XOR Frames`):** Ma trận `6×6` (`22` pixel sáng, `gap = 0.85u`, `rx = 0.4u` trên `viewBox="0 0 64 64"`). Khoảng an toàn tối thiểu `0.5×` cạnh biểu tượng; kích thước nhỏ nhất `16×16px`.
- **Wordmark:** `proto▪dsgn` dùng `Inter` / `Geist` (`proto` weight `600`, `-0.035em`; dấu chấm vuông pixel `▪`; `dsgn` weight `400`).
- **Loading Animation (`4 Frames · 360ms/step · 1.44s/loop`):**
  1. `01 · FRAME A` — Khung gốc trên trái (`4×4`)
  2. `02 · SHIFT` — Khung thứ hai trượt chéo `+1` ô
  3. `03 · XOR` — Chồng khớp Boolean Exclude (trạng thái logo tĩnh & fallback khi bật `prefers-reduced-motion`)
  4. `04 · LINKED` — Khóa liên kết luồng tại giao điểm trung tâm
- **Cách dùng nhanh trong React:**
  ```tsx
  import { ProtoLoader } from "./motion/ProtoLoader";

  <ProtoLoader size={24} stepMs={360} label="Generating prototype" />
  ```

---

## 3. Hệ màu 2 sắc thuần vô sắc (`OKLCH Chroma = 0`)

| Token | Hex | Độ tương phản đã đo (WCAG 2.2) |
| --- | --- | --- |
| `--proto-black` | `#0A0A0A` | `19.80:1` trên `#FFFFFF` (AAA) |
| `--proto-white` | `#FFFFFF` | `19.80:1` trên `#0A0A0A` (AAA) |
| `--proto-neutral-900` / `-100` | `#141414` / `#F5F5F5` | Surface phụ Dark / Light |
| `--proto-neutral-400` / `-600` | `#A3A3A3` / `#525252` | Text phụ `7.85:1` (Dark) · `7.81:1` (Light) — AAA |
| `--proto-neutral-550` / `-500` | `#666666` / `#737373` | Control border `3.21:1` (Dark) · `4.74:1` (Light) — AA 1.4.11 |
