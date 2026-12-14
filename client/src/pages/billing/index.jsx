import { useEffect, useMemo, useState } from "react";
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
  ClockCircleOutlined,
  CopyOutlined,
  CreditCardOutlined,
  CustomerServiceOutlined,
  ExportOutlined,
  HomeOutlined,
  ReadOutlined,
  SafetyCertificateOutlined,
  ShopOutlined,
  WarningOutlined,
} from "@ant-design/icons";
import AdminLayout from "../../components/layout/AdminLayout";
import Link from "../../components/StoreLink";
import { fetchAppSession } from "../../common/ApiService";
import { getStoreDomain } from "../../common/AuthStorage";
import { shopQueryKeys } from "../../common/queryKeys";
import { toast } from "../../common/toast";
import {
  buildSapoAppsBillingUrl,
  formatCountdownLong,
  formatTrialDateTime,
  resolveTrialState,
} from "../../common/trialCountdown";

const { Title, Text } = Typography;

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

const getBillingStatusView = (shopInfo, trial) => {
  if (trial.isPaid) {
    return {
      status: "active",
      tagColor: "success",
      tagLabel: "Đã kích hoạt",
      summary: "Gói F1GENZ Review Pro đang hoạt động đầy đủ tính năng trên cửa hàng của bạn.",
    };
  }
  if (trial.isExpired) {
    return {
      status: "trial_expired",
      tagColor: "error",
      tagLabel: "Hết hạn dùng thử",
      summary: `Thời hạn dùng thử ${trial.trialDays} ngày đã kết thúc lúc ${formatTrialDateTime(trial.trialEndsAtMs)}. Vui lòng thanh toán gói dịch vụ trên Sapo Admin để tiếp tục sử dụng.`,
    };
  }
  if (trial.isActiveTrial) {
    return {
      status: "trial_active",
      tagColor: trial.isUrgent ? "warning" : "processing",
      tagLabel: `Đang dùng thử ${trial.trialDays} ngày`,
      summary: `Cửa hàng đang sử dụng miễn phí toàn bộ tính năng trong ${trial.trialDays} ngày dùng thử (hết hạn lúc ${formatTrialDateTime(trial.trialEndsAtMs)}).`,
    };
  }
  if (shopInfo?.featuresUnlocked === false || shopInfo?.billingStatus === "inactive") {
    return {
      status: "inactive",
      tagColor: "warning",
      tagLabel: "Chưa kích hoạt",
      summary: "Vui lòng hoàn tất thanh toán trên Sapo Admin để kích hoạt đầy đủ tính năng Pro.",
    };
  }
  return {
    status: "shadow_active",
    tagColor: "processing",
    tagLabel: "Đang hoạt động",
    summary: "Cửa hàng đang sử dụng đầy đủ tính năng F1GENZ Review Pro.",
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

  const [nowMs, setNowMs] = useState(() => Date.now());
  const trial = useMemo(() => resolveTrialState(shopInfo, nowMs), [shopInfo, nowMs]);

  useEffect(() => {
    if (!trial.isActiveTrial) return undefined;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [trial.isActiveTrial]);

  const domain = shopInfo?.storeDomain || storeDomain || "";
  const primaryDomain = shopInfo?.primaryDomain || shopInfo?.shopDomain || domain;
  const shopName = shopInfo?.shopName || primaryDomain || domain || "Cửa hàng Sapo";
  const sapoAppsBillingUrl = buildSapoAppsBillingUrl(domain);
  const priceVnd = Number(shopInfo?.planPriceVnd || 119000);
  const priceFormatted = `${priceVnd.toLocaleString("vi-VN")}đ`;
  const statusView = getBillingStatusView(shopInfo, trial);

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
            Quản lý thời hạn dùng thử và gói sử dụng F1GENZ Review cho cửa hàng Sapo của bạn.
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
                  <Space size={6} wrap style={{ marginBottom: 8 }}>
                    <Tag color="blue" icon={<CreditCardOutlined />} style={{ margin: 0 }}>
                      Gói trọn bộ cho Sapo
                    </Tag>
                    {trial.trialDays > 0 ? (
                      <Tag color="green" icon={<ClockCircleOutlined />} style={{ margin: 0 }}>
                        Dùng thử miễn phí {trial.trialDays} ngày
                      </Tag>
                    ) : null}
                  </Space>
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
                    <Text style={{ fontSize: 13 }}>{formatTrialDateTime(shopInfo?.installedAt)}</Text>
                  </Flex>
                  {trial.hasTrialWindow ? (
                    <>
                      <Flex justify="space-between" gap={12}>
                        <Text type="secondary" style={{ fontSize: 13 }}>Thời hạn dùng thử</Text>
                        <Text strong style={{ fontSize: 13 }}>{trial.trialDays} ngày</Text>
                      </Flex>
                      <Flex justify="space-between" gap={12}>
                        <Text type="secondary" style={{ fontSize: 13 }}>Hết hạn dùng thử</Text>
                        <Text style={{ fontSize: 13 }}>{formatTrialDateTime(trial.trialEndsAtMs)}</Text>
                      </Flex>
                      <Flex justify="space-between" align="center" gap={12}>
                        <Text type="secondary" style={{ fontSize: 13 }}>Đếm ngược hết hạn</Text>
                        {trial.isExpired ? (
                          <Tag color="error" icon={<WarningOutlined />} style={{ margin: 0 }}>
                            Đã hết hạn dùng thử
                          </Tag>
                        ) : (
                          <Text
                            strong
                            data-trial-countdown="true"
                            style={{
                              fontSize: 13,
                              color: trial.isUrgent ? "#b45309" : "#1d4ed8",
                              fontVariantNumeric: "tabular-nums",
                              textAlign: "right",
                            }}
                          >
                            {formatCountdownLong(trial.remainingMs)}
                          </Text>
                        )}
                      </Flex>
                    </>
                  ) : null}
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

                {trial.isExpired ? (
                  <Alert
                    type="error"
                    showIcon
                    style={{ marginBottom: 14 }}
                    message={`Đã hết hạn dùng thử ${trial.trialDays} ngày`}
                    description={`Thời hạn dùng thử đã kết thúc lúc ${formatTrialDateTime(trial.trialEndsAtMs)}. Vui lòng mở Sapo Admin → Ứng dụng → chọn F1GENZ Reviews → Thanh toán để gia hạn gói Pro (${priceFormatted}/tháng).`}
                  />
                ) : trial.isActiveTrial ? (
                  <Alert
                    type={trial.isUrgent ? "warning" : "info"}
                    showIcon
                    style={{ marginBottom: 14 }}
                    message={`Đang dùng thử miễn phí ${trial.trialDays} ngày · Còn ${formatCountdownLong(trial.remainingMs)}`}
                    description={`Cửa hàng được trải nghiệm đầy đủ tính năng đến ${formatTrialDateTime(trial.trialEndsAtMs)}. Khi muốn thanh toán hoặc gia hạn gói Pro (${priceFormatted}/tháng), truy cập Sapo Admin → Ứng dụng → chọn F1GENZ Reviews → Thanh toán.`}
                  />
                ) : (
                  <Alert
                    type={trial.isPaid ? "success" : "info"}
                    showIcon
                    style={{ marginBottom: 14 }}
                    message={trial.isPaid ? "Gói Pro đang hoạt động" : "Thanh toán qua Sapo App Store"}
                    description={
                      trial.isPaid
                        ? "Gói F1GENZ Review Pro đã được kích hoạt cho cửa hàng của bạn."
                        : `Quản lý thanh toán và gia hạn gói F1GENZ Review Pro (${priceFormatted}/tháng) trực tiếp tại Sapo Admin → Ứng dụng.`
                    }
                  />
                )}

                <Space direction="vertical" size={10} style={{ width: "100%" }}>
                  {sapoAppsBillingUrl && !trial.isPaid ? (
                    <Button
                      type="primary"
                      danger={trial.isExpired}
                      block
                      icon={<CreditCardOutlined />}
                      href={sapoAppsBillingUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Thanh toán tại Ứng dụng Sapo <ExportOutlined />
                    </Button>
                  ) : null}
                  <Link to="/guide" style={{ display: "block" }}>
                    <Button block type="default" icon={<CustomerServiceOutlined />}>
                      Hướng dẫn & Hỗ trợ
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
