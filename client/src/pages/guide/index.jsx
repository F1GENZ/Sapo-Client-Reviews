import Link from "../../components/StoreLink";
import AdminLayout from "../../components/layout/AdminLayout";
import {
  Breadcrumb,
  Button,
  Card,
  Collapse,
  Flex,
  Space,
  Steps,
  Typography,
} from "antd";
import {
  CheckCircleOutlined,
  CodeOutlined,
  CustomerServiceOutlined,
  HomeOutlined,
  ImportOutlined,
  PlayCircleOutlined,
  QuestionCircleOutlined,
  ReadOutlined,
  RocketOutlined,
  SettingOutlined,
  StarOutlined,
  SyncOutlined,
} from "@ant-design/icons";

const { Title, Text, Paragraph } = Typography;

const faqItems = [
  {
    key: "reviews-not-showing",
    label: "Đánh giá chưa hiện ngoài storefront?",
    children: (
      <Paragraph type="secondary" style={{ margin: 0, lineHeight: 1.7 }}>
        Kiểm tra đánh giá đã ở trạng thái <Text strong>Đã duyệt</Text>, sản phẩm có đúng mã{" "}
        <Text code>productId</Text>, và giao diện cửa hàng đã gắn 2 đoạn mã theo mục{" "}
        <Link to="/dev">Hướng dẫn gắn vào theme</Link>.
      </Paragraph>
    ),
  },
  {
    key: "google-stars",
    label: "Sao đánh giá chưa hiện trong kết quả Google?",
    children: (
      <Paragraph type="secondary" style={{ margin: 0, lineHeight: 1.7 }}>
        Kiểm tra đường dẫn trang sản phẩm bằng công cụ Google Rich Results Test: cần thấy cả{" "}
        <Text code>Offers</Text> và <Text code>AggregateRating</Text>. Thẻ{" "}
        <Text code>{"<f1genz-reviews>"}</Text> sẽ tự tải dữ liệu đánh giá cho sản phẩm khi có ít nhất 1 đánh giá đã duyệt.
      </Paragraph>
    ),
  },
  {
    key: "qna",
    label: "Hỏi đáp khác gì đánh giá?",
    children: (
      <Paragraph type="secondary" style={{ margin: 0, lineHeight: 1.7 }}>
        Hỏi đáp dùng để khách đặt câu hỏi trước khi mua. Câu hỏi có thể chờ duyệt, đã trả lời hoặc đã ẩn.
        Đánh giá dùng cho chấm điểm sao, hình ảnh/video thực tế, phản hồi cửa hàng và dữ liệu sao Google.
      </Paragraph>
    ),
  },
  {
    key: "import",
    label: "Nhập dữ liệu CSV/JSON nên dùng lúc nào?",
    children: (
      <Paragraph type="secondary" style={{ margin: 0, lineHeight: 1.7 }}>
        Dùng khi cửa hàng cần chuyển đánh giá hoặc hỏi đáp từ hệ thống khác sang ứng dụng. Vào màn{" "}
        <Text strong>Đánh giá</Text> hoặc <Text strong>Hỏi đáp</Text>, bấm{" "}
        <Text strong>Nhập CSV/JSON</Text> để chọn tệp hoặc dán nội dung. Mỗi lần nhập tối đa{" "}
        <Text strong>2.000 dòng</Text>; luôn bấm <Text strong>Kiểm tra dữ liệu</Text> trước khi ghi thật.
      </Paragraph>
    ),
  },
  {
    key: "settings",
    label: "Thay đổi cấu hình giao diện có ảnh hưởng dữ liệu cũ không?",
    children: (
      <Paragraph type="secondary" style={{ margin: 0, lineHeight: 1.7 }}>
        Không. Cấu hình chỉ điều chỉnh cách hiển thị form, màu sắc, số mục mỗi trang và các tùy chọn ngoài cửa hàng.
        Toàn bộ đánh giá và hỏi đáp vẫn được lưu an toàn.
      </Paragraph>
    ),
  },
  {
    key: "purchase-gate",
    label: "Bật chỉ khách đã mua mới được đánh giá thì cần gì?",
    children: (
      <Paragraph type="secondary" style={{ margin: 0, lineHeight: 1.7 }}>
        Giao diện cần truyền <Text code>customer-email</Text> hoặc <Text code>customer-phone</Text> vào thẻ widget theo{" "}
        <Link to="/dev">Hướng dẫn gắn vào theme</Link>. Khách chưa đăng nhập sẽ thấy nút đăng nhập; khách đã đăng nhập nhưng chưa có đơn hàng đã thanh toán hoặc hoàn tất sẽ không mở được biểu mẫu gửi đánh giá.
      </Paragraph>
    ),
  },
];

const GuidePage = () => (
  <AdminLayout>
    <Breadcrumb
      items={[
        { title: <Link to="/"><HomeOutlined /></Link> },
        { title: "Hướng dẫn & Hỗ trợ" },
      ]}
      style={{ marginBottom: 16 }}
    />

    <Flex
      align="flex-start"
      justify="space-between"
      gap={16}
      wrap="wrap"
      style={{ marginBottom: 18 }}
    >
      <div>
        <Title level={4} style={{ margin: 0 }}>Hướng dẫn & Hỗ trợ</Title>
        <Text type="secondary" style={{ fontSize: 13 }}>
          Quy trình cài đặt, gắn widget vào giao diện Sapo và vận hành cho chủ cửa hàng.
        </Text>
      </div>
      <Space wrap size={8}>
        <Button
          type="primary"
          icon={<PlayCircleOutlined />}
          href="/huong-dan/#video"
          target="_blank"
          rel="noopener noreferrer"
        >
          Video hướng dẫn
        </Button>
        <Button
          icon={<ReadOutlined />}
          href="/huong-dan/"
          target="_blank"
          rel="noopener noreferrer"
        >
          Tài liệu công khai
        </Button>
        <Link to="/dev">
          <Button icon={<CodeOutlined />}>Gắn mã vào theme</Button>
        </Link>
        <Link to="/contact">
          <Button icon={<CustomerServiceOutlined />}>Liên hệ hỗ trợ</Button>
        </Link>
      </Space>
    </Flex>

    <div
      style={{
        display: "grid",
        gridTemplateColumns: "minmax(0, 1.4fr) minmax(280px, 0.8fr)",
        gap: 16,
        alignItems: "start",
      }}
      className="f1g-guide-grid"
    >
      <Card size="small" style={{ borderRadius: 12 }} styles={{ body: { padding: "20px 24px" } }}>
        <Flex align="center" gap={8} style={{ marginBottom: 18 }}>
          <RocketOutlined style={{ color: "#1d4ed8", fontSize: 17 }} />
          <Text strong style={{ fontSize: 15 }}>Luồng bắt đầu nhanh</Text>
        </Flex>
        <Steps
          direction="vertical"
          current={0}
          status="process"
          items={[
            {
              title: "Gắn vị trí hiển thị widget vào theme",
              description: (
                <>
                  Bộ tải JS/CSS đã được ứng dụng tự động gắn qua Script Tag. Chỉ cần dán 2 thẻ ngắn theo{" "}
                  <Link to="/dev">Hướng dẫn gắn vào theme</Link> (trang sản phẩm và thẻ sản phẩm), hoặc nhờ đội ngũ F1GENZ hỗ trợ gắn miễn phí.
                </>
              ),
              icon: <CodeOutlined />,
            },
            {
              title: "Theo dõi số liệu tại Tổng quan",
              description: "Xem tổng số đánh giá, điểm trung bình, câu hỏi chưa trả lời và sản phẩm cần chú ý ngay tại trang Tổng quan.",
              icon: <CheckCircleOutlined />,
            },
            {
              title: "Tùy chỉnh giao diện & tính năng",
              description: "Vào mục Cấu hình để chọn màu sắc, bố cục, kiểm duyệt tự động, email xin đánh giá và popup bằng chứng xã hội.",
              icon: <SettingOutlined />,
            },
            {
              title: "Quản lý đánh giá",
              description: "Duyệt, ẩn, đánh dấu spam, ghim đánh giá nổi bật, phản hồi khách hàng (có gợi ý AI) hoặc tạo đánh giá mới.",
              icon: <StarOutlined />,
            },
            {
              title: "Quản lý hỏi đáp",
              description: "Duyệt câu hỏi, trả lời khách trước khi mua, ẩn nội dung không phù hợp và lọc nhanh câu chưa trả lời.",
              icon: <QuestionCircleOutlined />,
            },
            {
              title: "Nhập dữ liệu hàng loạt khi cần",
              description: "Dùng nút Nhập CSV/JSON trong màn Đánh giá hoặc Hỏi đáp (tối đa 2.000 dòng/lần). Luôn kiểm tra dữ liệu trước khi lưu.",
              icon: <ImportOutlined />,
            },
            {
              title: "Kiểm tra & đồng bộ cửa hàng",
              description: "Khi cần đồng bộ lại danh mục sản phẩm hoặc kiểm tra kết nối, mở mục Chẩn đoán kỹ thuật ở cuối trang Cấu hình.",
              icon: <SyncOutlined />,
            },
          ]}
        />
      </Card>

      <Flex vertical gap={16}>
        <Card size="small" style={{ borderRadius: 12 }} styles={{ body: { padding: "18px 20px" } }}>
          <Flex align="center" gap={8} style={{ marginBottom: 12 }}>
            <CheckCircleOutlined style={{ color: "#16a34a", fontSize: 16 }} />
            <Text strong>Checklist trước khi vận hành</Text>
          </Flex>
          <Flex vertical gap={10}>
            <Text type="secondary">1. Giao diện đã dán đủ 2 thẻ theo <Link to="/dev">Hướng dẫn gắn vào theme</Link>.</Text>
            <Text type="secondary">2. Các trường bắt buộc của biểu mẫu khớp với nhu cầu cửa hàng.</Text>
            <Text type="secondary">3. Nếu bật chỉ khách đã mua mới đánh giá, theme đã truyền email hoặc số điện thoại khách.</Text>
            <Text type="secondary">4. Đánh giá mẫu hiển thị đúng ở trang sản phẩm và thẻ sản phẩm.</Text>
            <Text type="secondary">5. Câu hỏi mẫu hiển thị đúng trạng thái đã trả lời hoặc chờ trả lời.</Text>
            <Text type="secondary">6. Dữ liệu có cấu trúc JSON-LD hợp lệ khi kiểm tra bằng Google Rich Results Test.</Text>
          </Flex>
        </Card>

        <Card size="small" style={{ borderRadius: 12 }} styles={{ body: { padding: "18px 20px" } }}>
          <Flex align="center" gap={8} style={{ marginBottom: 8 }}>
            <CustomerServiceOutlined style={{ color: "#1d4ed8", fontSize: 16 }} />
            <Text strong>Cần đội ngũ F1GENZ hỗ trợ gắn miễn phí?</Text>
          </Flex>
          <Paragraph type="secondary" style={{ fontSize: 13, marginBottom: 12 }}>
            Nếu bạn không rành chỉnh sửa file giao diện <Text code>.bwt</Text>, hãy nhắn Zalo hoặc gửi email kèm tên miền cửa hàng — kỹ thuật F1GENZ sẽ gắn giúp miễn phí.
          </Paragraph>
          <Space wrap size={8}>
            <Button type="primary" href="https://zalo.me/0345641195" target="_blank" rel="noopener noreferrer">
              Nhắn Zalo hỗ trợ
            </Button>
            <Link to="/contact">
              <Button>Xem thông tin liên hệ</Button>
            </Link>
          </Space>
        </Card>
      </Flex>
    </div>

    <Card
      size="small"
      style={{ borderRadius: 12, marginTop: 16 }}
      styles={{ body: { padding: "16px 20px" } }}
    >
      <Flex align="center" gap={8} style={{ marginBottom: 12 }}>
        <QuestionCircleOutlined style={{ color: "#1d4ed8", fontSize: 16 }} />
        <Text strong>Câu hỏi thường gặp</Text>
      </Flex>
      <Collapse ghost items={faqItems} expandIconPosition="end" />
    </Card>

    <style>
      {`
        @media (max-width: 960px) {
          .f1g-guide-grid {
            grid-template-columns: 1fr !important;
          }
        }
      `}
    </style>
  </AdminLayout>
);

export default GuidePage;
