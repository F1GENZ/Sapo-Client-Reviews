# Loader qua Script Tag + hai chỗ dán tay

Ứng dụng không sửa file theme để gắn loader. Loader CSS/JS được đăng ký bằng Script Tag của Sapo, nên phủ toàn bộ trang (layout, trang chủ, trang sản phẩm, trang danh sách) mà không cần merchant dán gì vào layout.

Code: `worker/src/core/script-tag/` (service + controller), client card `client/src/pages/dev/ScriptTagCard.jsx`, route `/api/admin/script-tag`.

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

## Chưa kiểm

- Sapo có giữ nguyên query string trong `src` của Script Tag hay không. Nếu Sapo cắt `?storeDomain=`, widget vẫn chạy khi element mang `storeDomain` (chế độ dán tay) nhưng badge/popup trên trang không dán tay sẽ thiếu store domain — cần đo trên shop demo trước khi tuyên bố loader tự đủ.
- Script Tag có nạp trên mọi theme và mọi loại trang của Sapo hay chỉ theme mặc định; và thời điểm nạp so với render `f1genz-*` (element tự upgrade nên thứ tự không chặn, nhưng chưa đo trên theme thật).
- `SAPO_SCOPE` mới cần một lần deploy `--keep-vars` (G3) rồi cấp quyền lại trên shop để lấy token có `read_script_tags,write_script_tags`.
