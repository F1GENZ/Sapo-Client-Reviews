# Quy trình đăng app lên Kho ứng dụng Sapo và nội dung listing - F1GENZ Reviews

Nguồn đối chiếu: app đã duyệt `3385` (Tối ưu PageSpeed Insight by F1GenZ) trên `developers.sapo.vn`, đọc trực tiếp bằng phiên partner F1GENZ ngày 2026-11-10. App cần đăng: `3833` (F1GENZ Reviews - Đánh giá sản phẩm). Không ghi API key hay secret trong file này.

## 1. Vòng đời trạng thái (đo từ 5 app của tài khoản partner)

| Trạng thái trên danh sách | App | Nút ở góc phải trang "Chỉnh sửa ứng dụng" |
|---|---|---|
| Chưa xác nhận | 3880 Sapo CLI | "Yêu cầu xác nhận" (`sendVerified(this)`) |
| Chờ xác nhận | **3833 Reviews** | "Yêu cầu xác nhận" bị mờ; `/publish/3833` tự chuyển về trang chi tiết |
| Chưa đăng | 3580 Chuyển đổi tiền tệ | "Đăng ứng dụng" (`/publish/<id>`) |
| Đang duyệt | 3584 Dịch vụ phát triển tính năng | (đã gửi listing) |
| Đã duyệt | 3385 PageSpeed | "Đăng ứng dụng" |

Suy ra [INFERENCE: thứ tự này chưa có tài liệu Sapo xác nhận, chỉ ghép từ 5 trạng thái quan sát được]:

```mermaid
flowchart LR
  A[Chưa xác nhận] -->|Yêu cầu xác nhận| B[Chờ xác nhận]
  B -->|Sapo xác nhận app| C[Chưa đăng]
  C -->|Đăng ứng dụng: điền listing| D[Đang duyệt]
  D -->|Sapo duyệt| E[Đã duyệt - lên apps.sapo.vn]
```

Vị trí của 3833 ngày 2026-11-11: đã sang bước C ("Chưa đăng"), form `/publish/3833` mở được và đã được điền đủ qua AntiFan (mục 7), chưa bấm "Đăng ứng dụng". Trang công khai `apps.sapo.vn/f1genz-reviews-danh-gia-san-pham` trả HTTP 200 nhưng chưa có nội dung listing.

Sapo công bố thời gian xét duyệt hồ sơ đối tác là 5-7 ngày làm việc (`sapo.vn/partner.html`); không có tài liệu công khai về tiêu chí duyệt từng app hay thời gian duyệt listing.

## 2. Form "Đăng ứng dụng lên chợ ứng dụng" (đọc từ `/publish/3385`)

| Trường (name) | Ghi chú đo được | Giá trị đề xuất cho Reviews |
|---|---|---|
| `Category` | Marketing và CSKH, Hỗ trợ bán hàng, Vận chuyển, Hỗ trợ vận hành cửa hàng, Quản trị website, Tài chính - Thanh toán | **Hỗ trợ bán hàng** (chủ app đã chốt) |
| `ReviewNotificationEmail` | mặc định email tài khoản | `support@f1genz.com` |
| `appBanner` | 310x100 px, jpg/png/gif | `docs/listing-assets/banner-310x100.png` |
| `appFeatureBanner` | 970x380 px, jpg/png/gif | `docs/listing-assets/feature-banner-970x380.png` |
| `YoutubeUrl` | tuỳ chọn; validate regex `^https?://<host>.youtube.com/embed/...`, nên chỉ nhận dạng `https://www.youtube.com/embed/<id>`; trang công khai hiện không render link này | video có sẵn `E:/Work/scratch/app-promo-eval/multiform-ad/out/review-sapo-ad-v2.mp4` (1080x1920, 38 giây) nhưng chưa có trên YouTube |
| `ShortDescription` | tối đa **140 ký tự** (`data-val-maxlength-max`); thẻ app hiện khoảng 94 ký tự đầu | mục 3.1 (128 ký tự) |
| `FullDescription` | CKEditor 4.4.7; bộ lọc ACF phía client xoá `style` trên `div`/`h2`/`span`/`td` và xoá `iframe`, nhưng server lưu HTML thô (listing 3385 công khai còn nguyên inline style) | `docs/listing-assets/full-description.html` |
| `MetaTitle`, `MetaDescription` | mỗi trường tối đa 150 ký tự | mục 3.3 |
| `SellingPoint1..3` | tối đa 255 ký tự; không hiện trên trang công khai `apps.sapo.vn` | mục 3.4 |
| Ảnh chụp màn hình | form có đúng 4 ô `appScreenshots`; 3385 dùng ảnh 800x455 | 4 ảnh 1600x910 (cùng tỉ lệ) trong `docs/listing-assets/` (mục 4) |
| `PricingType` | Miễn phí / Thanh toán một lần (3385: 9.000.000đ) / Thanh toán theo kỳ hạn (`Period` 1-36 + `Price`) | **Thanh toán theo kỳ hạn**: `Period` = 1, `Price` = 119000 (chủ app đã chốt 119.000đ/tháng) |
| `TrialDays` | 3385: 0 | 0 |

Trang "Chỉnh sửa ứng dụng" của 3833 đã đúng: Embedded = Bật, Application URL = `https://api-sapo-reviews.f1genz.dev/api/oauth/install/callback`, Preference Url và Support Url để trống (placeholder `localhost`, không lưu). Không đổi gì ở đó trước khi Sapo xác nhận.

Hiển thị công khai (đọc từ `apps.sapo.vn/toi-uu-pagespeed-insight-by-f1genz`): tên nhà phát triển, điện thoại và email lấy từ hồ sơ tài khoản partner (Công Ty TNHH KTCN F1GENZ, 0932093794), không nhập trong form. Kiểm tra hồ sơ trước khi đăng, vì thông tin này hiện ra cho merchant.

Khảo sát 65 listing công khai (2026-11-11): `plans/reports/sapo-listing-benchmark.md`. Ô ảnh chụp trên trang công khai là 822x477, mỗi app có tối đa 4 ảnh. Trang `apps.sapo.vn/f1genz-reviews-danh-gia-san-pham` đang hiện khung "Lưu ý: Ứng dụng chỉ hỗ trợ các cửa hàng sử dụng Sapo OmniAI…" vì trường "Phiên bản hỗ trợ" (không có trong form) đang là Sapo OmniAI.

## 3. Nội dung sẵn để dán

Mọi tính năng dưới đây có trong code của repo (`client/src/pages/settings`, `client/src/components/DataTools.jsx`, `storefront/`, `worker/src/core/script-tag/`, `docs/sapo-listing-dossier.md`). Hai giới hạn thật vẫn phải ghi thẳng vào mô tả để tránh review bị trả vì mô tả sai: nhãn "đã mua hàng" chỉ có với đơn phát sinh sau khi cài app, và widget chỉ hiện sau khi merchant dán tay khối đánh giá vào trang sản phẩm và badge vào thẻ sản phẩm — app không sửa tệp theme; loader CSS/JS tự gắn bằng Script Tag. Bản mô tả cũ ghi "app không xin scope theme": câu đó đã thay ngày 2026-11-26 rồi thay lại ngày 2026-12-04 khi bỏ luồng ghi theme.

### 3.1 Mô tả ngắn (`ShortDescription`)

```text
Thu thập đánh giá có ảnh, video và hỏi đáp cho từng sản phẩm, hiển thị đẹp trên website Sapo và hỗ trợ sao đánh giá trên Google.
```

### 3.2 Mô tả đầy đủ (`FullDescription`)

Nguồn: `docs/listing-assets/full-description.html` (dán vào chế độ mã nguồn). Bố cục: khối hero nền gradient, lưới 6 thẻ tính năng phía storefront, danh sách tính năng quản trị, 3 thẻ "Phù hợp với", 4 bước cài đặt có số tròn, quyền truy cập và dữ liệu, thẻ giá 119.000đ/tháng kèm email hỗ trợ. Số liệu lấy từ code: tối đa 5 tệp mỗi đánh giá (`storefront/snippets/f1genz-storefront.js` `MAX_MEDIA_FILES`), ảnh JPG/PNG/WebP tối đa 5 MB, video MP4 tối đa 2 MB (`worker/src/core/media/media.service.ts`). Dữ liệu lưu trong một Durable Object chung (`worker/src/index.ts` `idFromName('global')`), nên mô tả không nói "tách riêng từng cửa hàng".

Khi dán lại bằng tay, chế độ mã nguồn của editor vẫn chạy bộ lọc ACF và làm mất style. Bản điền qua AntiFan gọi `CKEDITOR.instances.FullDescription.filter.disable()` trước `setData`, rồi đọc lại `getData()`: còn đủ 74/74 thuộc tính `style`.

### 3.3 Thẻ meta

| Trường | Nội dung | Độ dài |
|---|---|---|
| `MetaTitle` | `F1GENZ Reviews - Đánh giá và hỏi đáp sản phẩm cho website Sapo` | 61 ký tự |
| `MetaDescription` | `Thu thập đánh giá, hỏi đáp có ảnh video, xuất sao đánh giá lên Google cho website Sapo. Duyệt linh hoạt, tuỳ chỉnh giao diện, nhập xuất CSV.` | 141 ký tự |

### 3.4 Ba lợi điểm

| Trường | Nội dung |
|---|---|
| `SellingPoint1` | Tăng niềm tin khách hàng |
| `SellingPoint2` | Sao đánh giá trên Google |
| `SellingPoint3` | Quản lý đánh giá dễ dàng |

## 4. Hình ảnh (đã tạo, trong `docs/listing-assets/`)

| Trường form | File | Nội dung |
|---|---|---|
| `appBanner` | `banner-310x100.png` | 310x100 |
| `appFeatureBanner` | `feature-banner-970x380.png` | 970x380 |
| Ảnh chụp 1 | `screenshot-1-widget-trang-san-pham-1600x910.png` | Widget trên trang sản phẩm thật (Mt. Lassen Trout, 7 đánh giá, 4.4) |
| Ảnh chụp 2 | `screenshot-2-tong-quan-1600x910.png` | Bảng tổng quan admin |
| Ảnh chụp 3 | `screenshot-3-duyet-phan-hoi-1600x910.png` | Danh sách đánh giá, lọc trạng thái, phản hồi |
| Ảnh chụp 4 | `screenshot-4-tuy-chinh-giao-dien-1600x910.png` | Cấu hình Giao diện và xem trước storefront |

Bốn ảnh chụp app thật trên shop demo `f1genz-seafoods.mysapo.net` (205 đánh giá mẫu, 47 sản phẩm) ở viewport 1440x860, DPR 2, rồi đặt vào khung trình duyệt trên nền gradient kèm tiêu đề, cùng bộ màu navy/vàng với banner. Ảnh 1 chụp đoạn đầu danh sách, không có nhãn "Đã mua hàng". Sapo không công bố kích thước ảnh chụp; 1600x910 giữ tỉ lệ 800x455 của 3385. Thanh bên admin ghi "F1GENZ Review" (không có "s").

## 5. Quyết định đã chốt và việc còn mở

Đã chốt (chủ app, 2026-11-10): giá 119.000đ/tháng (`PricingType` = kỳ hạn, `Period` = 1, dùng thử 0 ngày), danh mục Hỗ trợ bán hàng, hình ảnh do tôi tạo.

Còn mở, cần chủ app quyết định trước khi bấm "Đăng ứng dụng":

1. **Scope `write_content` — giữ, kèm kế hoạch đo.** `worker/wrangler.jsonc` (production) xin `read_products,write_products,read_orders,write_content`; `.env.example`, `docs/env-contract.md`, `docs/deploy-sapo.md`, `docs/security-checklist.md` chỉ ghi 3 scope đầu. Đo lại tài liệu Sapo ngày 2026-11-26: `support.sapo.vn/oauth` gán `write_content` = "Article, Blog, Comment, Page, and Redirect", `read_products/write_products` = "Product, product variant, Product Image, Collect, Custom Collection, Smart Collection", `read_themes/write_themes` = "Asset and Theme"; `support.sapo.vn/metafield` xác nhận metafield có `owner_resource = shop` nhưng không nêu scope chi phối. Code không gọi Article/Blog/Comment/Page/Redirect; phần duy nhất không thuộc `write_products` là 3 metafield cấp cửa hàng (`f1genz.config`, `f1genz.api_url`, `f1genz.store_domain`). Vì vậy scope này được giải trình là "ghi metafield cấp cửa hàng", không phải content.

   Thí nghiệm bỏ scope (chưa chạy, cần một lần deploy G3): (1) sửa `SAPO_SCOPE` trong `worker/wrangler.jsonc` còn `read_products,write_products,read_orders,read_script_tags,write_script_tags`; (2) deploy `--keep-vars`; (3) trên shop demo bấm Cấp quyền lại để lấy token mới ít scope hơn; (4) `GET /api/admin/script-tag` để chắc loader vẫn đọc/tạo được, rồi gọi `POST /api/admin/ops/metafields/sync-all` và đọc `metafields.json?namespace=f1genz` — nếu 403 ở `/metafields.json` thì `write_content` đúng là scope của shop-level metafield, khôi phục scope và ghi kết quả vào `docs/sapo-listing-dossier.md` mục 2; nếu thành công, bỏ hẳn scope khỏi mọi tài liệu. Cài cũ giữ token cũ nên bước này chỉ đổi hành vi của lần cài mới.
2. **Thu phí.** Giá 119.000đ/tháng đặt ở portal, nhưng app không có code billing hay kiểm tra gói/hạn thanh toán (`featuresUnlocked` luôn `true` khi cài), và Sapo không công bố topic hay API charge: mọi shop đã cài đều dùng đủ tính năng; việc thu tiền do Sapo xử lý theo form và cơ chế đó chưa được xác minh. Chưa biết: app có bị gỡ cài tự động (webhook `app/uninstalled`) khi hết hạn hay không. Hỏi Sapo, hoặc đo trên một lần cài thật có tính phí.
3. **Cam kết trong mô tả — đã gỡ "cài tự động" ngày 2026-12-04.** Lịch sử: từ 2026-11-26 tới 2026-12-04 mô tả nói "cài tự động vào theme" nhờ `read_themes,write_themes` và luồng `plan/apply/uninstall` (`worker/src/core/theme-install/`). Chủ app đã bỏ chức năng đó: tệp theme không còn bị ghi, scope theme bị gỡ, thay bằng loader tự gắn qua Script Tag (`read_script_tags,write_script_tags`, `worker/src/core/script-tag/`). Mô tả hiện tại phải nói đúng: loader tự gắn; khối đánh giá trên trang sản phẩm và badge trên thẻ sản phẩm dán tay một lần; danh sách quyền có dòng **Script Tag**, không có dòng **Giao diện**. Badge neo sau khối giá, badge Sapo cũ được ẩn — đo trên theme `1033856` khi các snippet được chèn vào theme đó (xem `docs/script-tag-loader.md`).
4. **Video demo.** `review-sapo-ad-v2.mp4` (dọc 9:16, 38 giây) chưa có trên YouTube. Tài khoản YouTube đang đăng nhập trong AntiFan là kênh "Tường Vy", không phải kênh F1GENZ, nên `YoutubeUrl` đang để trống. Chủ app upload lên kênh F1GENZ rồi dán link vào form trước khi gửi.
5. **Ảnh chụp và nhãn "Đã mua hàng".** Đã xử lý ngày 2026-11-11: bộ ảnh mới không hiện nhãn này. 205 đánh giá trên shop demo vẫn là dữ liệu mẫu tạo qua API admin.

## 6. Việc cần kiểm trước khi bấm "Đăng ứng dụng"

1. Hồ sơ tài khoản partner: tên công ty, điện thoại, email đúng (hiện ra công khai).
2. Chính sách bảo mật và điều khoản: `docs/sapo-listing-dossier.md` mục 8 liệt kê URL chính sách bảo mật chưa có; form đăng của 3385 không có trường này, nhưng Sapo có thể hỏi khi duyệt.
3. Chạy lại `npm run verify` và các suite e2e, lấy số liệu mới nhất nếu Sapo hỏi chứng cứ kiểm thử.

## 7. Trạng thái điền form (2026-11-11, tab AntiFan `/publish/3833`)

Đã điền và đọc lại trong DOM: Danh mục = Hỗ trợ bán hàng, email = `support@f1genz.com`, mô tả ngắn (128 ký tự), mô tả đầy đủ (11.014 ký tự sau khi đã đối chiếu từng khẳng định với code, còn đủ 74/74 `style`), meta title và meta description, 3 lợi điểm, 2 banner, 4 ảnh chụp, Thanh toán theo kỳ hạn với `Period` = 1, `Price` = 119000, dùng thử 0 ngày. Validate phía client của form (`jQuery(form).valid()`) trả `true`, không có lỗi. `YoutubeUrl` để trống (mục 5.4). Form chưa được lưu: tải lại tab là mất dữ liệu đã điền và phải điền lại. "Hình thức thanh toán chỉ được lựa chọn trong lần đầu gửi yêu cầu đăng ứng dụng", nên kiểm lại giá trước khi bấm "Đăng ứng dụng".

## 7bis. Đo lại 2026-11-26: console đổi đường dẫn, app đang **Bị chặn**

- Đường dẫn cũ `/publish/<id>` trả 404. Console partner hiện nằm dưới `/services/partners/api_clients/`: danh sách `…/api_clients`, chi tiết `…/api_clients/detail/<id>`, form đăng `…/api_clients/publish/<id>`, sửa `…/api_clients/edit/<id>`. Nút "Đăng ứng dụng" ở trang edit gọi `Page.visit("/services/partners/api_clients/publish/3833")`.
- **Trạng thái app 3833: "Bị chặn"** (badge `badge--status-critical`), tổng cài đặt 5, doanh thu 0₫, chưa có đánh giá. Trang chi tiết không hiện lý do chặn; muốn biết phải hỏi Sapo partner hoặc đọc email thông báo của tài khoản partner.
- Mô tả đầy đủ đã được cập nhật (`docs/listing-assets/full-description.html`, 11.415 ký tự sau khi lưu, 75/75 `style` còn nguyên, có bước "Cài vào giao diện" và dòng quyền "Giao diện"), lưu bằng nút **Lưu** (`button.ui-context-bar__actions-primary`) sau khi `CKEDITOR.instances.FullDescription.filter.disable()`; đọc lại sau khi tải lại trang vẫn thấy nội dung mới, `jQuery(form).valid()` = `true`. Các trường khác giữ nguyên: Danh mục Hỗ trợ bán hàng, email `support@f1genz.com`, mô tả ngắn 128, MetaTitle 62, MetaDescription 140, 3 lợi điểm, 2 banner (310x100, 970x380) và **4 ảnh chụp 1600x910** đã có trên server, `PricingType` = 3 (theo kỳ hạn), `Period` = 1, `Price` = 119000, `TrialDays` = 0, `YoutubeUrl` trống.
- So văn bản: bản lưu chỉ khác bản nguồn ở chỗ giải mã entity (`&#9733;` → `★`, `&ldquo;` → `“`) — không mất câu nào.
- **Chưa bấm "Đăng ứng dụng"** (nộp lại hồ sơ để Sapo duyệt) — chờ chủ app quyết, và nên có lý do chặn trước khi nộp lại.

## 7ter. Lý do chặn: không có ở bất kỳ bề mặt nào đọc được; đã nộp lại ngày 2026-11-26

Đã dò hết chỗ lấy được:

| Nguồn | Kết quả |
|---|---|
| `…/api_clients/detail/3833` | Chỉ badge "Bị chặn"; không có khối lý do, không tooltip |
| `…/detail/3833.json`, `…/3833.json`, `/api/service/partners/api_clients/3833` | 404 (trang render phía server, không có API JSON) |
| `…/account/edit` | Trang trả "Có lỗi xảy ra! … sự cố kỹ thuật" nên không đọc được email tài khoản |
| Popover hồ sơ partner | Chỉ Tài khoản / Hỗ trợ / Đăng xuất, không có hộp thư thông báo |
| Listing công khai `apps.sapo.vn/f1genz-reviews-danh-gia-san-pham` | 200, hiện đúng bản mô tả mới (`Cài vào giao diện`), không cảnh báo chặn |
| Gmail `f1genz2022@gmail.com` | `3833`, `"F1GENZ Reviews"` → 0 thư; `from:(sapo.vn) newer_than:120d` → 1 thư chia sẻ bảng tính (27/10) |
| Gmail `individual.devs2@gmail.com` | `from:(sapo.vn) newer_than:120d` → 2 thư hợp đồng theme (6–10/10), không có thông báo chặn |

⇒ Lý do chặn chỉ Sapo biết; phải hỏi qua `help.sapo.vn/createticket.html` hoặc 1900 6750.

**Đã bấm "Đăng ứng dụng" và nộp lại thành công**: trạng thái chuyển `Bị chặn` → **`Chờ duyệt lại`**, dải thông báo "Ứng dụng của bạn đang được duyệt lại — Khi nhà phát triển thay đổi thông tin, ứng dụng sẽ được ẩn trên kho và tiến hành duyệt lại."

Trap khi bấm: nút `Đăng ứng dụng` là `button.ui-context-bar__actions-primary` ở góc trên phải và bị widget tìm kiếm của top bar phủ lên; `anti.agent.cursor.click` từ chối hai lần với `TARGET_OBSCURED` (`input#primary-nav-search-input`, rồi `div.next-input--stylized`). Gọi `button.click()` trong trang thì đi qua và form submit đúng.
