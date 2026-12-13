import { Button, Flex, Modal, Tag, Typography } from "antd";
import { CreditCardOutlined, SafetyCertificateOutlined } from "@ant-design/icons";
import { useStoreNavigate } from "../hooks/useStoreRoute";

const { Text, Paragraph } = Typography;

export const isPlanUpgradeError = (error) =>
  error?.response?.status === 403 && error?.response?.data?.code === "plan_upgrade_required";

const UpgradePromptModal = ({ open, onClose, featureName = "tính năng nâng cao" }) => {
  const navigate = useStoreNavigate();

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      width={480}
      destroyOnHidden
      title={
        <Flex align="center" gap={8}>
          <CreditCardOutlined style={{ color: "#1d4ed8" }} />
          <span>Cần kích hoạt gói F1GENZ Review Pro</span>
        </Flex>
      }
    >
      <Flex vertical gap={12} style={{ marginTop: 8 }}>
        <Paragraph style={{ margin: 0, fontSize: 14, lineHeight: 1.6 }}>
          Tính năng <Text strong>{featureName}</Text> thuộc gói{" "}
          <Text strong>F1GENZ Review Pro (119.000đ/tháng)</Text>. Vui lòng kích hoạt gói để mở khóa đầy đủ quyền lợi cho cửa hàng Sapo của bạn.
        </Paragraph>
        <Flex align="center" gap={8}>
          <Tag color="blue" icon={<SafetyCertificateOutlined />} style={{ margin: 0 }}>
            119.000đ/tháng · Hỗ trợ gắn theme miễn phí
          </Tag>
        </Flex>
        <Flex justify="end" gap={8} style={{ marginTop: 8 }}>
          <Button onClick={onClose}>Để sau</Button>
          <Button
            type="primary"
            icon={<CreditCardOutlined />}
            onClick={() => {
              onClose?.();
              navigate("/billing");
            }}
          >
            Xem gói dịch vụ & Thanh toán
          </Button>
        </Flex>
      </Flex>
    </Modal>
  );
};

export default UpgradePromptModal;
