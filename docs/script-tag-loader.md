# Loader qua Script Tag + hai chỗ dán tay

Ứng dụng không sửa file theme để gắn loader. Loader CSS/JS được đăng ký bằng Script Tag của Sapo, nên phủ toàn bộ trang (layout, trang chủ, trang sản phẩm, trang danh sách) mà không cần merchant dán gì vào layout.

Code: `worker/src/core/script-tag/` (service + controller), route `/api/admin/script-tag`. Không có UI bật/tắt trong admin: loader gắn tự động khi cài ứng dụng, muốn tắt thì gọi `DELETE` (dùng khi hỗ trợ).

## Script Tag được tạo thế nào

`src = {API_BASE_URL}/storefront/f1genz-storefront.js?storeDomain={shop}.mysapo.net`, `event = onload`.

- `SapoService.processInstallCallback` gọi `ScriptTagService.ensure` trong `postInstallWork` (best-effort: lỗi chỉ log, không chặn handoff). Lần cài hoặc lần cấp quyền lại cũng đưa `src` về bản đúng.
- `ensure` idempotent: tag đúng `src` thì giữ, tag cùng tiền tố nhưng `src` cũ (đổi `API_BASE_URL`, dính shop khác) thì `PUT` thành `src` mới, tag trùng thì xoá bớt. Không tạo tag thứ hai cho cùng cửa hàng.
- Gỡ ứng dụng khỏi shop thì Sapo tự xoá Script Tag; app không cần dọn.
- `?storeDomain=` là đường dự phòng: runtime đọc tham số đó từ chính `src` của thẻ script nó được nạp (`readScriptParam` trong `worker/public/storefront/f1genz-storefront.js`) khi trang không đặt `window.__F1GENZ_STOREFRONT_CONFIG` và không có element nào mang `storeDomain`. Nhờ vậy merchant không phải khai báo `storeDomain` thêm lần nữa.

## API (session + bearer như mọi route `/api/admin/*`)

| Route | Kết quả |
|---|---|
| `GET /api/admin/script-tag` | `{ installed, src }` |
| `POST /api/admin/script-tag` | `ensure` rồi trả `{ installed, src }` |
| `DELETE /api/admin/script-tag` | xoá mọi tag của app, trả `{ installed: false, src }` |

Thiếu quyền Script Tag: `SapoApiService` trả `403` với `code: script_tag_scope_missing`; thẻ trong admin hiện nút *Cấp quyền* (`/api/oauth/install/start?storeDomain=…`).

## Scope

`SAPO_SCOPE` production: `read_products,write_products,read_orders,write_content,read_script_tags,write_script_tags` (`worker/wrangler.jsonc`, `worker/src/env.ts`, `docs/env-contract.md`). Bỏ `read_themes,write_themes` cùng với luồng ghi theme. Shop đã cài trước khi đổi scope phải cấp quyền lại một lần; cho tới lúc đó `GET /api/admin/script-tag` trả `script_tag_scope_missing` và loader không tự gắn, widget vẫn chạy nếu merchant đã dán tay cả ba khối theo cách cũ.

## Hai chỗ dán tay

Loader đã tự gắn; còn lại hai khối phải dán vào theme đúng một lần (trang `/dev`, mục *Dán tay*):

1. **Trang sản phẩm** — `<f1genz-reviews product-id="{{ product.id }}" storeDomain="…">` dưới mô tả hoặc trong tab đánh giá, kèm `{% include 'f1genz-product-schema' %}` để JSON-LD có `offers` + `aggregateRating` (file mẫu `storefront/theme/f1genz-product-schema.bwt`).
2. **Thẻ sản phẩm** — `<f1genz-rating-badge product-id="{{ product.id }}" storeDomain="…">` ngay sau khối giá; theme đang có badge `sapo-product-reviews-badge` thì gỡ hoặc bọc `{% comment %}`.

Cú pháp `.bwt` hai khối này đã chạy trên theme Sapo thật (`1033856` của `f1genz-seafoods.mysapo.net`): badge nằm ngay sau `.product-item-detail-price`, badge Sapo cũ không render, trang sản phẩm không có lỗi Liquid.

## Đã đo trên shop thật (04/12/2026, `f1genz-seafoods.mysapo.net`)

Worker `ac84984f-cd8b-4c0a-9f0b-51c22171df35` + Pages `11ef3dc5`; cấp quyền lại qua `/api/oauth/install/start` với scope mới `read_script_tags,write_script_tags`.

- Script Tag được tạo ngay trong callback cài đặt: `id 257432`, `src …f1genz-storefront.js?storeDomain=f1genz-seafoods.mysapo.net`, `display_scope: all`. Sapo **giữ nguyên query string** (chỉ nối thêm `&store=<domain>` khi render).
- Idempotent: cấp quyền lại lần hai không tạo tag mới — `/admin/script_tags.json` vẫn đúng 1 tag của app.
- Sapo render Script Tag vào bộ nạp runtime (`var urls = [...]` trong HTML) trên cả trang chủ lẫn trang sản phẩm theme 1033856; đo trong tab thật: thẻ `…/f1genz-storefront.js?storeDomain=…&store=…` tải xong 330 ms và `window.__f1genzSapoReviewStorefrontRuntimeBooted === true`.
- Route live: `/api/admin/script-tag` trả 401 khi chưa có session (đúng guard), `/api/admin/theme-install/*` trả 404 (đã gỡ), bundle loader đã deploy chứa `readScriptParam`.
- Bật/tắt đã bấm thử trên shop thật trước khi gỡ card: `DELETE` xoá đúng tag của app (`/admin/script_tags.json` từ 3 xuống 2 tag), `POST` tạo lại tag mới (`id 257433`) giữ nguyên `?storeDomain=`, storefront render lại trong `urls=[...]`. Card đã gỡ khỏi admin (04/12/2026) vì loader vốn tự gắn khi cài; API giữ lại cho hỗ trợ.

## Chưa kiểm

- Script Tag có nạp trên **theme Sapo khác** (mới đo theme 1033856) và thứ tự nạp so với render `f1genz-*` trên theme lạ.
- Theme demo từng còn khối `<script>` cũ trong `layouts/theme.bwt` tự nạp `f1genz-storefront.js` không tham số; đã gỡ ngày 04/12/2026 (layout 3061 → 2470 B, đo lại storefront: 1 CSS + 1 JS từ Script Tag, widget 1, badge 14, JSON-LD 1, 0 lỗi Liquid). Runtime vẫn chống boot lần hai bằng `window.__f1genzSapoReviewStorefrontRuntimeBooted` cho shop chưa gỡ tay.

## Ngân sách gzip runtime (quyết định 04/12/2026)

`storefront/snippets/f1genz-storefront.js` là 34 991 B gzip sau khi thêm curated slider, AI highlights và social-proof popup. Ngân sách cũ 30 KiB (30 720 B) bị vượt từ commit `9d4531d` (30 052 B), và chưa có blob nào cắt được 4.3 KiB khi repo chưa có bước minify. Owner chốt nâng ngân sách lên **36 KiB** ở cả hai nơi đo (`client/e2e/storefront-widget.cjs` và `client/scripts/check-performance-budget.js`) để giữ ~4% headroom; lần vượt kế tiếp phải tách popup/AI highlights thành file lazy thay vì nâng số.
