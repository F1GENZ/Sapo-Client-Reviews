import Link from "../../components/StoreLink";
import AdminLayout from "../../components/layout/AdminLayout";
import { getStoreDomain } from "../../common/AuthStorage";
import { toast } from "../../common/toast";
import ThemeInstallCard from "./ThemeInstallCard";
import { Alert, Breadcrumb, Button, Card, Collapse, Flex, Tag, Typography } from "antd";
import { CopyOutlined, HomeOutlined } from "@ant-design/icons";

const { Title, Text, Paragraph } = Typography;

const STORE_DOMAIN_PLACEHOLDER = "ten-cua-hang.mysapo.net";
const API_URL_PLACEHOLDER = "https://API_HOST";

const buildSnippets = ({ apiUrl, storeDomain }) => ({
  assets: `<script>
  window.__F1GENZ_STOREFRONT_CONFIG = {
    apiUrl: "${apiUrl}",
    storeDomain: "${storeDomain}"
  };
</script>
<link rel="stylesheet" href="${apiUrl}/storefront/f1genz-storefront.css">
<script src="${apiUrl}/storefront/f1genz-storefront.js" defer></script>`,

  productWidget: `<f1genz-reviews
  product-id="{{ product.id }}"
  storeDomain="${storeDomain}"
  customer-email="{{ customer.email | escape }}"
  customer-phone="{{ customer.phone | escape }}"
></f1genz-reviews>`,

  cardBadge: `<f1genz-rating-badge
  product-id="{{ product.id }}"
  storeDomain="${storeDomain}"
></f1genz-rating-badge>`,
});

const CodeBlock = ({ code }) => {
  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      toast.success("Đã sao chép");
    } catch {
      toast.error("Không thể sao chép");
    }
  };

  return (
    <div style={{ position: "relative", marginTop: 10, minWidth: 0, maxWidth: "100%" }}>
      <pre
        style={{
          background: "#0d1117",
          borderRadius: 8,
          boxSizing: "border-box",
          color: "#e6edf3",
          fontFamily: "'Cascadia Code', Consolas, monospace",
          fontSize: 12.5,
          lineHeight: 1.7,
          margin: 0,
          maxWidth: "100%",
          overflowX: "auto",
          padding: "14px 52px 14px 16px",
          width: "100%",
        }}
      >
        {code}
      </pre>
      <Button
        type="text"
        size="small"
        icon={<CopyOutlined />}
        onClick={handleCopy}
        style={{
          position: "absolute",
          top: 8,
          right: 8,
          color: "#c9d1d9",
          background: "rgba(255,255,255,0.07)",
          border: "1px solid rgba(255,255,255,0.12)",
        }}
      >
        Copy
      </Button>
    </div>
  );
};

const buildManualSteps = (snippets) => [
  {
    key: "assets",
    label: <Text strong>1. Loader CSS/JS (layout)</Text>,
    children: (
      <>
        <Paragraph type="secondary" style={{ marginBottom: 0 }}>
          Dán trước <Text code>{`</body>`}</Text> trong layout chính. <Text code>apiUrl</Text> là host API của app, không phải domain Pages admin
          (nếu bản build chưa có <Text code>VITE_STOREFRONT_API_URL</Text>, thay <Text code>{API_URL_PLACEHOLDER}</Text>).
          <Text code>storeDomain</Text> luôn là tên miền <Text code>.mysapo.net</Text> của shop.
        </Paragraph>
        <CodeBlock code={snippets.assets} />
      </>
    ),
  },
  {
    key: "product-widget",
    label: <Text strong>2. Khối đánh giá và hỏi đáp (trang sản phẩm)</Text>,
    children: (
      <>
        <Paragraph type="secondary" style={{ marginBottom: 0 }}>
          Dán dưới mô tả hoặc tab đánh giá. Xếp dọc hay 2 tab do trang Cấu hình quyết định.
        </Paragraph>
        <CodeBlock code={snippets.productWidget} />
      </>
    ),
  },
  {
    key: "product-card",
    label: <Text strong>3. Badge số sao (thẻ sản phẩm)</Text>,
    children: (
      <>
        <Paragraph type="secondary" style={{ marginBottom: 0 }}>
          Dán ngay sau khối giá trong product card. Chỉ dùng badge, không dán <Text code>f1genz-reviews</Text>. Theme đang có badge
          <Text code>sapo-product-reviews-badge</Text> thì gỡ hoặc bọc trong <Text code>{`{% comment %}`}</Text> để không hiện hai badge.
        </Paragraph>
        <CodeBlock code={snippets.cardBadge} />
      </>
    ),
  },
];

const DevGuidePage = () => {
  const snippets = buildSnippets({
    apiUrl: (import.meta.env.VITE_STOREFRONT_API_URL || "").replace(/\/+$/, "") || API_URL_PLACEHOLDER,
    storeDomain: getStoreDomain() || STORE_DOMAIN_PLACEHOLDER,
  });

  return (
    <AdminLayout>
      <div className="f1g-dev-page">
        <Breadcrumb
          items={[{ title: <Link to="/"><HomeOutlined /></Link> }, { title: "Hướng dẫn kỹ thuật" }]}
          style={{ marginBottom: 16 }}
        />

        <Flex align="flex-start" justify="space-between" gap={16} wrap="wrap" style={{ marginBottom: 16 }}>
          <div style={{ minWidth: 0 }}>
            <Title level={4} style={{ margin: 0 }}>Hướng dẫn kỹ thuật</Title>
            <Text type="secondary" style={{ fontSize: 13 }}>Cài widget vào theme tự động, hoặc dán tay.</Text>
          </div>
          <Link to="/guide">
            <Tag color="blue" style={{ padding: "4px 10px", margin: 0 }}>Hướng dẫn vận hành</Tag>
          </Link>
        </Flex>

        <ThemeInstallCard />

        <Card size="small" style={{ borderRadius: 12, marginBottom: 16 }} styles={{ body: { padding: "12px 16px" } }}>
          <Text strong>Dán tay </Text>
          <Text type="secondary">khi theme tuỳ biến nhiều và cài tự động không phù hợp. Mỗi thành phần chỉ dán một lần.</Text>
          <Collapse ghost expandIconPosition="end" items={buildManualSteps(snippets)} style={{ marginTop: 8 }} />
        </Card>

        <Alert
          type="info"
          showIcon
          message="Kiểm tra sau khi gắn"
          description={
            <Flex vertical gap={4}>
              <Text type="secondary">Mở sản phẩm có đánh giá đã duyệt: khối đánh giá hiện, badge hiện ở trang danh sách.</Text>
              <Text type="secondary">Console không có lỗi <Text code>[f1genz-storefront]</Text>; <Text code>No API URL</Text> nghĩa là thiếu <Text code>apiUrl</Text> ở mục 1.</Text>
              <Text type="secondary">Rich Results Test thấy <Text code>Offers</Text> và <Text code>AggregateRating</Text> hợp lệ.</Text>
              <Text type="secondary">Đổi theme thì chạy lại Cài tự động hoặc dán lại các đoạn trên.</Text>
            </Flex>
          }
        />
      </div>

      <style>
        {`
          .f1g-dev-page { max-width: 100%; min-width: 0; overflow-x: clip; }
          .f1g-dev-page .ant-alert-description,
          .f1g-dev-page .ant-typography { overflow-wrap: anywhere; }
        `}
      </style>
    </AdminLayout>
  );
};

export default DevGuidePage;
