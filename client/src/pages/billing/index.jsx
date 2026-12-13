import { useQuery } from "@tanstack/react-query";
import {
  Alert,
  Breadcrumb,
  Button,
  Card,
  Col,
  Divider,
  Flex,
  Row,
  Space,
  Spin,
  Tag,
  Typography,
} from "antd";
import {
  CheckCircleFilled,
  CopyOutlined,
  CreditCardOutlined,
  CustomerServiceOutlined,
  ExportOutlined,
  HomeOutlined,
  MailOutlined,
  MessageOutlined,
  ReadOutlined,
  SafetyCertificateOutlined,
  ShopOutlined,
} from "@ant-design/icons";
import AdminLayout from "../../components/layout/AdminLayout";
import Link from "../../components/StoreLink";
import { fetchAppSession } from "../../common/ApiService";
import { getStoreDomain } from "../../common/AuthStorage";
import { shopQueryKeys } from "../../common/queryKeys";
import { toast } from "../../common/toast";

const { Title, Text, Paragraph } = Typography;

const PRO_FEATURES = [
  "Hiển thị đánh giá & hỏi đáp sản phẩm (Danh sách, Lưới, Xếp gạch, 2 tab)",
  "Huy hiệu số sao trên thẻ sản phẩm & JSON-LD AggregateRating chuẩn SEO Google",
  "Khách hàng đính kèm hình ảnh, video trực tiếp trong đánh giá",
  "Xác minh nhãn “Đã mua hàng” tự động từ đơn hàng Sapo",
  "Gửi email xin đánh giá tự động sau khi hoàn tất đơn, kèm mã giảm giá",
  "Popup bằng chứng xã hội & dải đánh giá nổi bật (slider) tăng chuyển đổi",
  "Gợi ý phản hồi & tóm tắt điểm nổi bật bằng AI",
  "Nhập / xuất đánh giá & hỏi đáp hàng loạt (CSV/JSON) và hỗ trợ gắn theme miễn phí",
];

const formatDateTime = (value) => {
  if (!value) return "Chưa ghi nhận";
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return "Chưa ghi nhận";
  return new Date(parsed).toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const getBillingStatusView = (shopInfo) => {
  const status =
    shopInfo?.billingStatus ||
    (shopInfo?.featuresUnlocked === false
      ? "inactive"
      : shopInfo?.rawPlan === "paid"
        ? "active"
        : "shadow_active");

  if (status === "active") {
    return {
      status,
      tagColor: "success",
      tagLabel: "Đã kích hoạt",
      summary: "Gói F1GENZ Review Pro đang hoạt động đầy đủ tính năng trên cửa hàng của bạn.",
    };
  }
  if (status === "inactive") {
    return {
      status,
      tagColor: "warning",
      tagLabel: "Chưa kích hoạt",
      summary: "Vui lòng hoàn tất thanh toán hoặc liên hệ đội ngũ F1GENZ để kích hoạt đầy đủ tính năng Pro.",
    };
  }
  return {
    status: "shadow_active",
    tagColor: "processing",
    tagLabel: "Đang mở đầy đủ tính năng",
    summary: "Cửa hàng đang sử dụng đầy đủ tính năng trong giai đoạn kết nối cổng thanh toán đối tác Sapo.",
  };
};

const BillingPage = () => {
  const storeDomain = getStoreDomain();
  const { data: shopInfo, isLoading } = useQuery({
    queryKey: shopQueryKeys.shopInfo(storeDomain),
    queryFn: fetchAppSession,
    staleTime: 2 * 60_000,
    enabled: !!storeDomain,
  });

  const domain = shopInfo?.storeDomain || storeDomain || "";
  const primaryDomain = shopInfo?.primaryDomain || shopInfo?.shopDomain || domain;
  const shopName = shopInfo?.shopName || primaryDomain || domain || "Cửa hàng Sapo";
  const priceVnd = Number(shopInfo?.planPriceVnd || 119000);
  const priceFormatted = `${priceVnd.toLocaleString("vi-VN")}đ`;
  const statusView = getBillingStatusView(shopInfo);

  const mailSubject = encodeURIComponent(`[F1GENZ Review Sapo] Kích hoạt gói Pro - ${domain || shopName}`);
  const mailBody = encodeURIComponent(
    `Xin chào F1GENZ,\n\nTôi muốn kích hoạt / hỗ trợ thanh toán gói F1GENZ Review Pro (${priceFormatted}/tháng) cho cửa hàng Sapo:\n- Tên cửa hàng: ${shopName}\n- Tên miền Sapo: ${domain || "(chưa rõ)"}\n\nCảm ơn đội ngũ hỗ trợ.`,
  );
  const mailHref = `mailto:support@f1genz.com?subject=${mailSubject}&body=${mailBody}`;

  const handleCopyDomain = async () => {
    if (!domain) return;
    try {
      await navigator.clipboard.writeText(domain);
      toast.success("Đã sao chép tên miền cửa hàng");
    } catch {
      toast.error("Không thể sao chép tên miền");
    }
  };

  return (
    <AdminLayout>
      <Breadcrumb
        items={[
          { title: <Link to="/"><HomeOutlined /></Link> },
          { title: "Gói dịch vụ" },
        ]}
        style={{ marginBottom: 16 }}
      />

      <Flex justify="space-between" align="flex-start" gap={12} wrap="wrap" style={{ marginBottom: 18 }}>
        <div>
          <Title level={4} style={{ margin: 0 }}>
            Gói dịch vụ & Thanh toán
          </Title>
          <Text type="secondary" style={{ fontSize: 13 }}>
            Quản lý gói sử dụng F1GENZ Review và trạng thái kích hoạt cho cửa hàng Sapo của bạn.
          </Text>
        </div>
        <Button
          icon={<ReadOutlined />}
          href="/huong-dan/"
          target="_blank"
          rel="noopener noreferrer"
        >
          Xem hướng dẫn cài đặt
        </Button>
      </Flex>

      {isLoading ? (
        <Flex justify="center" style={{ padding: "64px 0" }}>
          <Spin size="large" />
        </Flex>
      ) : (
        <Row gutter={[16, 16]}>
          <Col xs={24} lg={14}>
            <Card
              style={{ borderRadius: 12, height: "100%" }}
              styles={{ body: { padding: 24 } }}
            >
              <Flex justify="space-between" align="flex-start" gap={12} wrap="wrap">
                <div>
                  <Tag color="blue" icon={<CreditCardOutlined />} style={{ marginBottom: 8 }}>
                    Gói trọn bộ cho Sapo
                  </Tag>
                  <Title level={4} style={{ margin: 0 }}>
                    F1GENZ Review Pro
                  </Title>
                  <Text type="secondary" style={{ fontSize: 13 }}>
                    Đầy đủ đánh giá, hỏi đáp, SEO sao Google, email tự động và hỗ trợ gắn theme.
                  </Text>
                </div>
                <div style={{ textAlign: "right" }}>
                  <div style={{ fontSize: 28, fontWeight: 800, color: "#0f172a", lineHeight: 1.1 }}>
                    {priceFormatted}
                  </div>
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    mỗi tháng · niêm yết trên Sapo App Store
                  </Text>
                </div>
              </Flex>

              <Divider style={{ margin: "18px 0" }} />

              <Text strong style={{ display: "block", marginBottom: 12, fontSize: 14 }}>
                Quyền lợi bao gồm trong gói
              </Text>
              <Flex vertical gap={10}>
                {PRO_FEATURES.map((feature) => (
                  <Flex key={feature} align="flex-start" gap={10}>
                    <CheckCircleFilled style={{ color: "#16a34a", fontSize: 15, marginTop: 3, flexShrink: 0 }} />
                    <Text style={{ fontSize: 13, lineHeight: 1.5 }}>{feature}</Text>
                  </Flex>
                ))}
              </Flex>
            </Card>
          </Col>

          <Col xs={24} lg={10}>
            <Flex vertical gap={16}>
              <Card
                style={{ borderRadius: 12 }}
                styles={{ body: { padding: 20 } }}
              >
                <Flex justify="space-between" align="center" gap={8} wrap="wrap" style={{ marginBottom: 14 }}>
                  <Flex align="center" gap={8}>
                    <ShopOutlined style={{ color: "#1d4ed8", fontSize: 16 }} />
                    <Text strong style={{ fontSize: 15 }}>Cửa hàng đang kết nối</Text>
                  </Flex>
                  <Tag color={statusView.tagColor} style={{ margin: 0 }}>
                    {statusView.tagLabel}
                  </Tag>
                </Flex>

                <Flex vertical gap={10}>
                  <Flex justify="space-between" gap={12}>
                    <Text type="secondary" style={{ fontSize: 13 }}>Tên cửa hàng</Text>
                    <Text strong style={{ fontSize: 13, textAlign: "right" }}>{shopName}</Text>
                  </Flex>
                  <Flex justify="space-between" align="center" gap={12}>
                    <Text type="secondary" style={{ fontSize: 13 }}>Tên miền Sapo</Text>
                    <Flex align="center" gap={6}>
                      <Text code style={{ fontSize: 12 }}>{domain || "Chưa xác định"}</Text>
                      {domain ? (
                        <Button
                          size="small"
                          type="text"
                          icon={<CopyOutlined />}
                          onClick={handleCopyDomain}
                          aria-label="Sao chép tên miền Sapo"
                        />
                      ) : null}
                    </Flex>
                  </Flex>
                  {primaryDomain && primaryDomain !== domain ? (
                    <Flex justify="space-between" gap={12}>
                      <Text type="secondary" style={{ fontSize: 13 }}>Tên miền chính</Text>
                      <Text style={{ fontSize: 13, textAlign: "right" }}>{primaryDomain}</Text>
                    </Flex>
                  ) : null}
                  <Flex justify="space-between" gap={12}>
                    <Text type="secondary" style={{ fontSize: 13 }}>Ngày cài đặt</Text>
                    <Text style={{ fontSize: 13 }}>{formatDateTime(shopInfo?.installedAt)}</Text>
                  </Flex>
                </Flex>

                <Divider style={{ margin: "14px 0" }} />
                <Text type="secondary" style={{ fontSize: 13, display: "block", lineHeight: 1.55 }}>
                  {statusView.summary}
                </Text>
              </Card>

              <Card
                style={{ borderRadius: 12 }}
                styles={{ body: { padding: 20 } }}
                data-section="billing-checkout"
              >
                <Flex align="center" gap={8} style={{ marginBottom: 10 }}>
                  <SafetyCertificateOutlined style={{ color: "#1d4ed8", fontSize: 16 }} />
                  <Text strong style={{ fontSize: 15 }}>Thanh toán & Kích hoạt gói</Text>
                </Flex>

                <Alert
                  type="info"
                  showIcon
                  style={{ marginBottom: 14 }}
                  message="Kết nối thanh toán đối tác Sapo"
                  description="Hệ thống đang hoàn tất đồng bộ cổng thanh toán tự động với đối tác Sapo. Trong thời gian này, cửa hàng có thể trải nghiệm ngay hoặc liên hệ F1GENZ để xác nhận kích hoạt gói và xuất hóa đơn nhanh."
                />

                <Paragraph type="secondary" style={{ fontSize: 13, marginBottom: 14 }}>
                  Khi liên hệ kích hoạt, vui lòng cung cấp tên miền <Text strong>{domain || "ten-cua-hang.mysapo.net"}</Text> để đội ngũ đối soát và kích hoạt trong vài phút.
                </Paragraph>

                <Space direction="vertical" size={10} style={{ width: "100%" }}>
                  <Button
                    type="primary"
                    block
                    icon={<MessageOutlined />}
                    href="https://zalo.me/f1genz"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Liên hệ kích hoạt qua Zalo OA <ExportOutlined />
                  </Button>
                  <Button
                    block
                    icon={<MailOutlined />}
                    href={mailHref}
                  >
                    Gửi yêu cầu kích hoạt qua Email
                  </Button>
                  <Link to="/contact" style={{ display: "block" }}>
                    <Button block type="default" icon={<CustomerServiceOutlined />}>
                      Xem đầy đủ kênh hỗ trợ
                    </Button>
                  </Link>
                </Space>
              </Card>
            </Flex>
          </Col>
        </Row>
      )}
    </AdminLayout>
  );
};

export default BillingPage;
