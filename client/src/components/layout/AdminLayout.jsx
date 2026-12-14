import { useEffect, useMemo, useState } from "react";
import { useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Alert, ConfigProvider, Layout, Menu, Space, Typography, Button } from "antd";
import {
  ApiOutlined,
  ClockCircleOutlined,
  HomeOutlined,
  StarOutlined,
  QuestionCircleOutlined,
  SettingOutlined,
  BookOutlined,
  CreditCardOutlined,
  ShopOutlined,
  MenuOutlined,
  CloseOutlined,
  ExportOutlined,
  ReadOutlined,
  WarningOutlined,
} from "@ant-design/icons";
import { fetchAppSession } from "../../common/ApiService";
import { getStoreDomain } from "../../common/AuthStorage";
import { INTEGRATIONS_HIDDEN } from "../../common/featureFlags";
import { APP_ANTD_THEME } from "../../common/antdTheme";
import { shopQueryKeys } from "../../common/queryKeys";
import { ToastProvider } from "../../common/toast";
import {
  buildSapoAppsBillingUrl,
  formatCountdownCompact,
  formatTrialDateTime,
  resolveTrialState,
} from "../../common/trialCountdown";
import { useStoreNavigate } from "../../hooks/useStoreRoute";
import Link from "../StoreLink";

const { Sider, Content } = Layout;
const { Text } = Typography;

const SIDER_WIDTH = 252;
const MOBILE_BP = 768;
const SIDEBAR_BG = "#001529";
const SIDEBAR_BORDER = "rgba(255, 255, 255, 0.10)";
const CONTENT_MAX_WIDTH = 1560;

const menuItems = [
  { key: "/", icon: <HomeOutlined />, label: "Tổng quan" },
  { key: "/reviews", icon: <StarOutlined />, label: "Đánh giá" },
  { key: "/qna", icon: <QuestionCircleOutlined />, label: "Hỏi đáp" },
  { key: "/settings", icon: <SettingOutlined />, label: "Cấu hình" },
  { key: "/billing", icon: <CreditCardOutlined />, label: "Gói dịch vụ" },
  { key: "/guide", icon: <BookOutlined />, label: "Hướng dẫn & Hỗ trợ" },
  { key: "/integrations", icon: <ApiOutlined />, label: "Tích hợp" },
].filter((item) => !INTEGRATIONS_HIDDEN || item.key !== "/integrations");

const BrandMark = ({ size = 24 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 64 64"
    fill="none"
    aria-hidden="true"
    style={{ flexShrink: 0, display: "block" }}
  >
    <rect width="64" height="64" rx="16" fill="#0f172a" />
    <rect x="4" y="4" width="56" height="56" rx="13" fill="#1d4ed8" />
    <path
      d="M32 14.5L36.7 24.4L47.6 25.8L39.6 33.4L41.6 44.2L32 38.9L22.4 44.2L24.4 33.4L16.4 25.8L27.3 24.4L32 14.5Z"
      fill="#fbbf24"
    />
    <circle cx="48" cy="17" r="4" fill="#93c5fd" />
  </svg>
);

const formatPriceVnd = (value) => {
  const numeric = Number(value || 119000);
  return `${numeric.toLocaleString("vi-VN")}đ/tháng`;
};

const resolvePlanMeta = (shopInfo, trial) => {
  const priceText = formatPriceVnd(shopInfo?.planPriceVnd);
  const billingStatus =
    shopInfo?.billingStatus ||
    (shopInfo?.featuresUnlocked === false
      ? "inactive"
      : shopInfo?.rawPlan === "paid"
        ? "active"
        : "shadow_active");

  if (trial?.isPaid || billingStatus === "active") {
    return {
      status: "active",
      badgeText: "Gói Pro · Đang hoạt động",
      shortText: "Gói Pro",
      bg: "#ecfdf5",
      border: "#a7f3d0",
      color: "#047857",
      siderBg: "rgba(16, 185, 129, 0.16)",
      siderColor: "#6ee7b7",
      icon: "card",
    };
  }
  if (trial?.isExpired) {
    return {
      status: "trial_expired",
      badgeText: `Hết hạn dùng thử ${trial.trialDays} ngày · Gia hạn`,
      shortText: "Hết hạn dùng thử",
      bg: "#fef2f2",
      border: "#fecaca",
      color: "#b91c1c",
      siderBg: "rgba(239, 68, 68, 0.22)",
      siderColor: "#fca5a5",
      icon: "warning",
    };
  }
  if (trial?.isActiveTrial) {
    const countdown = formatCountdownCompact(trial.remainingMs);
    return {
      status: "trial_active",
      badgeText: `Dùng thử ${trial.trialDays} ngày · ${countdown}`,
      shortText: `Dùng thử · ${countdown}`,
      bg: trial.isUrgent ? "#fffbeb" : "#eff6ff",
      border: trial.isUrgent ? "#fde68a" : "#bfdbfe",
      color: trial.isUrgent ? "#b45309" : "#1d4ed8",
      siderBg: trial.isUrgent ? "rgba(245, 158, 11, 0.20)" : "rgba(59, 130, 246, 0.18)",
      siderColor: trial.isUrgent ? "#fcd34d" : "#93c5fd",
      icon: "clock",
    };
  }
  if (billingStatus === "inactive") {
    return {
      status: "inactive",
      badgeText: "Chưa kích hoạt · Thanh toán ngay",
      shortText: "Cần kích hoạt",
      bg: "#fffbeb",
      border: "#fde68a",
      color: "#b45309",
      siderBg: "rgba(245, 158, 11, 0.18)",
      siderColor: "#fcd34d",
      icon: "card",
    };
  }
  return {
    status: "shadow_active",
    badgeText: `Gói Pro · ${priceText}`,
    shortText: `Pro · ${priceText}`,
    bg: "#eff6ff",
    border: "#bfdbfe",
    color: "#1d4ed8",
    siderBg: "rgba(59, 130, 246, 0.18)",
    siderColor: "#93c5fd",
    icon: "card",
  };
};

const AdminLayoutContent = ({ children }) => {
  const location = useLocation();
  const navigate = useStoreNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(() => (
    typeof window !== "undefined"
      ? window.matchMedia(`(max-width: ${MOBILE_BP - 1}px)`).matches
      : false
  ));

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const media = window.matchMedia(`(max-width: ${MOBILE_BP - 1}px)`);
    const onChange = (event) => {
      setIsMobile(event.matches);
      if (!event.matches) setMobileOpen(false);
    };
    setIsMobile(media.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    if (isMobile) setMobileOpen(false);
  }, [location.pathname, isMobile]);

  const storeDomain = getStoreDomain();
  const { data: shopInfo } = useQuery({
    queryKey: shopQueryKeys.shopInfo(storeDomain),
    queryFn: fetchAppSession,
    staleTime: 5 * 60_000,
    enabled: !!storeDomain,
  });

  const [nowMs, setNowMs] = useState(() => Date.now());
  const trial = useMemo(() => resolveTrialState(shopInfo, nowMs), [shopInfo, nowMs]);

  useEffect(() => {
    if (!trial.isActiveTrial) return undefined;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [trial.isActiveTrial]);

  const storeCtx = useMemo(() => {
    const domain = shopInfo?.storeDomain || storeDomain || "";
    const primaryDomain = shopInfo?.primaryDomain || shopInfo?.shopDomain || domain;
    const shopName = shopInfo?.shopName || primaryDomain || domain || "Cửa hàng Sapo";
    const storefrontUrl = shopInfo?.storefrontUrl || (primaryDomain ? `https://${primaryDomain}` : "");
    const sapoAdminUrl = shopInfo?.sapoAdminUrl || (domain ? `https://${domain}/admin` : "");
    const sapoAppsBillingUrl = buildSapoAppsBillingUrl(domain);
    const showSecondaryDomain = Boolean(
      primaryDomain && shopName && shopName.toLowerCase() !== primaryDomain.toLowerCase(),
    );
    return {
      domain,
      primaryDomain,
      shopName,
      storefrontUrl,
      sapoAdminUrl,
      sapoAppsBillingUrl,
      showSecondaryDomain,
      plan: resolvePlanMeta(shopInfo, trial),
    };
  }, [shopInfo, storeDomain, trial]);

  const selectedKey = useMemo(() => {
    const path = location.pathname || "/";
    if (path.startsWith("/dev") || path.startsWith("/contact")) return "/guide";
    if (path.startsWith("/health") || path.startsWith("/ops")) return "/settings";
    return (
      menuItems
        .filter((item) => item.key !== "/")
        .find((item) => path.startsWith(item.key))?.key || "/"
    );
  }, [location.pathname]);

  return (
    <Layout className="f1g-admin-layout" style={{ minHeight: "100vh", background: "#f5f7fb" }}>
      {isMobile && mobileOpen && (
        <div
          onClick={() => setMobileOpen(false)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 9,
            background: "rgba(0,0,0,0.35)",
            transition: "opacity 0.2s",
          }}
        />
      )}

      {isMobile && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            height: 48,
            zIndex: 11,
            background: SIDEBAR_BG,
            borderBottom: `1px solid ${SIDEBAR_BORDER}`,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "0 12px",
            gap: 10,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
            <Button
              type="text"
              icon={mobileOpen ? <CloseOutlined /> : <MenuOutlined />}
              onClick={() => setMobileOpen((value) => !value)}
              aria-label="Mở menu điều hướng"
              style={{ color: "#fff", flexShrink: 0 }}
            />
            <BrandMark size={22} />
            <Text strong style={{ fontSize: 14, color: "#fff", whiteSpace: "nowrap" }}>
              F1GENZ Review
            </Text>
          </div>
          {storeCtx.primaryDomain ? (
            <Text
              style={{
                fontSize: 12,
                color: "rgba(255, 255, 255, 0.82)",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                maxWidth: "46%",
              }}
              title={storeCtx.primaryDomain}
            >
              {storeCtx.shopName}
            </Text>
          ) : null}
        </div>
      )}

      <Sider
        width={SIDER_WIDTH}
        theme="dark"
        className="f1g-admin-sider"
        style={{
          borderRight: `1px solid ${SIDEBAR_BORDER}`,
          background: SIDEBAR_BG,
          position: "fixed",
          left: isMobile ? (mobileOpen ? 0 : -SIDER_WIDTH) : 0,
          top: isMobile ? 48 : 0,
          bottom: 0,
          zIndex: 10,
          transition: "left 0.25s cubic-bezier(0.4, 0, 0.2, 1)",
          boxShadow:
            isMobile && mobileOpen ? "4px 0 16px rgba(0,0,0,0.18)" : "none",
        }}
      >
        {!isMobile && (
          <div
            style={{
              padding: "14px 16px",
              borderBottom: `1px solid ${SIDEBAR_BORDER}`,
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              cursor: "pointer",
              background: SIDEBAR_BG,
              flexShrink: 0,
            }}
            onClick={() => navigate("/")}
            role="button"
            tabIndex={0}
            aria-label="Trang chủ F1GENZ Review"
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                navigate("/");
              }
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
              <BrandMark size={26} />
              <div style={{ minWidth: 0 }}>
                <Text strong style={{ fontSize: 15, color: "#fff", display: "block", lineHeight: 1.2 }}>
                  F1GENZ Review
                </Text>
                <Text style={{ fontSize: 12, color: "rgba(255, 255, 255, 0.64)", display: "block", lineHeight: 1.25 }}>
                  Ứng dụng Sapo
                </Text>
              </div>
            </div>
          </div>
        )}

        <div className="f1g-admin-sider__scroll">
          <Menu
            theme="dark"
            className="f1g-admin-menu"
            mode="inline"
            selectedKeys={[selectedKey]}
            items={menuItems}
            onClick={({ key }) => navigate(key)}
            style={{ borderRight: 0, background: SIDEBAR_BG }}
          />
        </div>

        <div className="f1g-admin-sider__footer">
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div
              style={{
                width: 34,
                height: 34,
                borderRadius: 8,
                background: "linear-gradient(135deg, #2563eb, #1d4ed8)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
              }}
            >
              <ShopOutlined style={{ color: "#fff", fontSize: 15 }} />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <Text
                strong
                style={{
                  fontSize: 13,
                  color: "#fff",
                  display: "block",
                  lineHeight: 1.3,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
                title={storeCtx.shopName}
              >
                {storeCtx.shopName}
              </Text>
              {storeCtx.primaryDomain ? (
                <Text
                  style={{
                    fontSize: 12,
                    color: "rgba(255, 255, 255, 0.72)",
                    display: "block",
                    lineHeight: 1.3,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                  title={storeCtx.primaryDomain}
                >
                  {storeCtx.primaryDomain}
                </Text>
              ) : null}
            </div>
          </div>

          <Link
            to="/billing"
            className="f1g-sider-plan-link"
            style={{
              background: storeCtx.plan.siderBg,
              color: storeCtx.plan.siderColor,
            }}
          >
            {storeCtx.plan.icon === "warning" ? (
              <WarningOutlined />
            ) : storeCtx.plan.icon === "clock" ? (
              <ClockCircleOutlined />
            ) : (
              <CreditCardOutlined />
            )}
            <span>{storeCtx.plan.shortText}</span>
          </Link>
        </div>
      </Sider>

      <Layout
        style={{
          marginLeft: isMobile ? 0 : SIDER_WIDTH,
          paddingTop: isMobile ? 48 : 0,
          background: "#f5f7fb",
          transition: "margin-left 0.25s",
          minWidth: 0,
        }}
      >
        <header className="f1g-topbar" aria-label="Thông tin cửa hàng Sapo">
          <div className="f1g-topbar__inner" style={{ maxWidth: CONTENT_MAX_WIDTH }}>
            <div className="f1g-topbar__store">
              <span className="f1g-topbar__store-icon" aria-hidden="true">
                <ShopOutlined />
              </span>
              <div className="f1g-topbar__store-meta">
                <div className="f1g-topbar__store-row">
                  <span className="f1g-topbar__store-name" title={storeCtx.shopName}>
                    {storeCtx.shopName}
                  </span>
                  <span className="f1g-topbar__platform-chip">Sapo</span>
                </div>
                {storeCtx.showSecondaryDomain ? (
                  <span className="f1g-topbar__store-domain" title={storeCtx.primaryDomain}>
                    {storeCtx.primaryDomain}
                  </span>
                ) : storeCtx.domain ? (
                  <span className="f1g-topbar__store-domain" title={storeCtx.domain}>
                    {storeCtx.domain}
                  </span>
                ) : null}
              </div>
            </div>

            <div className="f1g-topbar__actions">
              <Link
                to="/billing"
                className="f1g-topbar__plan-pill"
                style={{
                  background: storeCtx.plan.bg,
                  borderColor: storeCtx.plan.border,
                  color: storeCtx.plan.color,
                }}
              >
                {storeCtx.plan.icon === "warning" ? (
                  <WarningOutlined />
                ) : storeCtx.plan.icon === "clock" ? (
                  <ClockCircleOutlined />
                ) : (
                  <CreditCardOutlined />
                )}
                <span>{storeCtx.plan.badgeText}</span>
              </Link>

              <a
                href="/huong-dan/"
                target="_blank"
                rel="noopener noreferrer"
                className="f1g-topbar__action-link"
              >
                <ReadOutlined />
                <span>Hướng dẫn</span>
              </a>

              {storeCtx.storefrontUrl ? (
                <a
                  href={storeCtx.storefrontUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="f1g-topbar__action-link"
                >
                  <span>Xem website</span>
                  <ExportOutlined />
                </a>
              ) : null}

              {storeCtx.sapoAdminUrl ? (
                <a
                  href={storeCtx.sapoAdminUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="f1g-topbar__action-link f1g-topbar__action-link--primary"
                >
                  <ShopOutlined />
                  <span>Về Sapo Admin</span>
                  <ExportOutlined />
                </a>
              ) : null}
            </div>
          </div>
        </header>

        <Content
          style={{
            padding: isMobile ? 14 : 24,
            minHeight: isMobile ? "calc(100svh - 104px)" : "calc(100vh - 56px)",
            minWidth: 0,
          }}
        >
          <div
            className="f1g-admin-content-shell"
            style={{
              width: "100%",
              maxWidth: CONTENT_MAX_WIDTH,
              margin: "0 auto",
            }}
          >
            {trial.isExpired ? (
              <Alert
                type="error"
                showIcon
                data-banner="trial-expired"
                style={{ marginBottom: 16, borderRadius: 10 }}
                message={`Thời hạn dùng thử ${trial.trialDays} ngày đã hết hạn`}
                description={`Giai đoạn dùng thử của cửa hàng ${storeCtx.shopName} đã kết thúc lúc ${formatTrialDateTime(trial.trialEndsAtMs)}. Vui lòng vào Sapo Admin → Ứng dụng → Thanh toán để hoàn tất gói F1GENZ Review Pro (${formatPriceVnd(shopInfo?.planPriceVnd)}) và tiếp tục sử dụng không gián đoạn.`}
                action={
                  <Space wrap size={8}>
                    {storeCtx.sapoAppsBillingUrl ? (
                      <Button
                        type="primary"
                        danger
                        size="small"
                        href={storeCtx.sapoAppsBillingUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Thanh toán trên Sapo <ExportOutlined />
                      </Button>
                    ) : null}
                    {location.pathname !== "/billing" ? (
                      <Link to="/billing">
                        <Button size="small">Xem gói dịch vụ</Button>
                      </Link>
                    ) : null}
                  </Space>
                }
              />
            ) : trial.isActiveTrial && trial.isUrgent ? (
              <Alert
                type="warning"
                showIcon
                data-banner="trial-ending-soon"
                style={{ marginBottom: 16, borderRadius: 10 }}
                message={`Thời hạn dùng thử ${trial.trialDays} ngày sắp kết thúc (${formatCountdownCompact(trial.remainingMs)})`}
                description={`Giai đoạn dùng thử sẽ kết thúc lúc ${formatTrialDateTime(trial.trialEndsAtMs)}. Bạn có thể thanh toán trước tại Sapo Admin → Ứng dụng → Thanh toán để không bị gián đoạn.`}
                action={
                  storeCtx.sapoAppsBillingUrl ? (
                    <Button
                      size="small"
                      href={storeCtx.sapoAppsBillingUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Mở Ứng dụng Sapo <ExportOutlined />
                    </Button>
                  ) : null
                }
              />
            ) : null}
            {children}
          </div>
        </Content>
      </Layout>
    </Layout>
  );
};

const AdminLayout = ({ children }) => (
  <ConfigProvider theme={APP_ANTD_THEME}>
    <ToastProvider>
      <AdminLayoutContent>{children}</AdminLayoutContent>
    </ToastProvider>
  </ConfigProvider>
);

export default AdminLayout;
