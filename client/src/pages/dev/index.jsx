import Link from "../../components/StoreLink";
import AdminLayout from "../../components/layout/AdminLayout";
import { getStoreDomain } from "../../common/AuthStorage";
import { toast } from "../../common/toast";
import { Breadcrumb, Button, Card, Flex, Tag, Typography } from "antd";
import { CheckCircleOutlined, CopyOutlined, HomeOutlined, InfoCircleOutlined } from "@ant-design/icons";

const { Title, Text } = Typography;

const STORE_DOMAIN_PLACEHOLDER = "ten-cua-hang.mysapo.net";

const buildSnippets = ({ storeDomain }) => ({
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
        Sao chép
      </Button>
    </div>
  );
};

const stepBadgeStyle = {
  width: 26,
  height: 26,
  borderRadius: "50%",
  background: "#1677ff",
  color: "#fff",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  flex: "0 0 auto",
  fontSize: 13,
  fontWeight: 600,
};

const StepCard = ({ index, title, chip, where, note, code }) => (
  <Card
    size="small"
    data-step={index}
    style={{ borderRadius: 12, marginBottom: 16 }}
    styles={{ body: { padding: "16px 20px" } }}
  >
    <Flex align="center" gap={10} wrap="wrap" style={{ marginBottom: 8 }}>
      <span style={stepBadgeStyle}>{index}</span>
      <Text strong style={{ fontSize: 15 }}>{title}</Text>
      <Tag color="blue" style={{ marginInlineEnd: 0 }}>{chip}</Tag>
    </Flex>
    <Text type="secondary">{where}</Text>
    <CodeBlock code={code} />
    <Flex align="flex-start" gap={6} style={{ marginTop: 12 }}>
      <InfoCircleOutlined style={{ color: "#8c8c8c", marginTop: 3 }} />
      <Text type="secondary" style={{ fontSize: 12.5 }}>{note}</Text>
    </Flex>
  </Card>
);

const checks = [
  {
    key: "pdp",
    text: <>Mở một sản phẩm đã có đánh giá duyệt: khối đánh giá hiện đúng vị trí, form gửi đánh giá mở được.</>,
  },
  {
    key: "list",
    text: <>Trang danh sách và trang chủ: badge số sao hiện dưới tên sản phẩm, không có hai badge.</>,
  },
  {
    key: "console",
    text: <>Console không có lỗi <Text code>[f1genz-storefront]</Text>; <Text code>No API URL</Text> nghĩa là widget chưa tải được.</>,
  },
  {
    key: "rich",
    text: <>Rich Results Test thấy <Text code>Offers</Text> và <Text code>AggregateRating</Text> hợp lệ.</>,
  },
  {
    key: "theme",
    text: <>Đổi theme thì dán lại hai đoạn trên.</>,
  },
];

const DevGuidePage = () => {
  const snippets = buildSnippets({
    storeDomain: getStoreDomain() || STORE_DOMAIN_PLACEHOLDER,
  });

  return (
    <AdminLayout>
      <div className="f1g-dev-page">
        <Breadcrumb
          items={[
            { title: <Link to="/"><HomeOutlined /></Link> },
            { title: <Link to="/guide">Hướng dẫn & Hỗ trợ</Link> },
            { title: "Gắn mã vào theme" },
          ]}
          style={{ marginBottom: 16 }}
        />

        <Flex align="flex-start" justify="space-between" gap={16} wrap="wrap" style={{ marginBottom: 16 }}>
          <div style={{ minWidth: 0 }}>
            <Title level={4} style={{ margin: 0 }}>Hướng dẫn gắn mã vào theme</Title>
            <Text type="secondary" style={{ fontSize: 13 }}>
              Bộ tải Script Tag đã tự động gắn khi cài đặt. Chỉ cần dán 2 thẻ ngắn vào theme: một cho trang sản phẩm, một cho thẻ sản phẩm.
            </Text>
          </div>
          <Flex gap={8} wrap="wrap">
            <Button href="/huong-dan/#video" target="_blank" rel="noopener noreferrer">
              Xem video hướng dẫn
            </Button>
            <Link to="/guide">
              <Button>Quay lại Hướng dẫn</Button>
            </Link>
          </Flex>
        </Flex>

        <StepCard
          index={1}
          title="Khối đánh giá và hỏi đáp"
          chip="Trang sản phẩm"
          where="Dán vào product.bwt, ngay dưới mô tả sản phẩm hoặc trong tab Đánh giá. Cột dọc hay 2 tab do trang Cấu hình quyết định."
          note="Phần tử tự tải widget và JSON-LD của trang; không cần thêm đoạn script nào."
          code={snippets.productWidget}
        />

        <StepCard
          index={2}
          title="Badge số sao"
          chip="Thẻ sản phẩm"
          where="Dán ngay sau khối giá trong product card của theme (product-item.bwt hoặc file thẻ sản phẩm tương ứng)."
          note={
            <>
              Chỉ dùng badge, không dán thêm <Text code>f1genz-reviews</Text> vào thẻ. Theme còn badge{" "}
              <Text code>sapo-product-reviews-badge</Text> thì gỡ hoặc bọc trong <Text code>{`{% comment %}`}</Text> để không hiện hai badge.
            </>
          }
          code={snippets.cardBadge}
        />

        <Card
          size="small"
          title={
            <Flex align="center" gap={8}>
              <CheckCircleOutlined style={{ color: "#52c41a" }} />
              <Text strong>Kiểm tra sau khi gắn</Text>
            </Flex>
          }
          style={{ borderRadius: 12 }}
          styles={{ header: { minHeight: 46 }, body: { padding: "12px 20px 16px" } }}
        >
          <Flex vertical gap={10}>
            {checks.map((item) => (
              <Flex key={item.key} align="flex-start" gap={8}>
                <CheckCircleOutlined style={{ color: "#52c41a", marginTop: 3 }} />
                <Text type="secondary">{item.text}</Text>
              </Flex>
            ))}
          </Flex>
        </Card>
      </div>

      <style>
        {`
          .f1g-dev-page { max-width: 100%; min-width: 0; overflow-x: clip; }
          .f1g-dev-page .ant-card,
          .f1g-dev-page .ant-typography { overflow-wrap: anywhere; }
        `}
      </style>
    </AdminLayout>
  );
};

export default DevGuidePage;
