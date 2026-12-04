import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Card, Flex, Popconfirm, Tag, Typography } from "antd";
import { ApiOutlined } from "@ant-design/icons";
import { disableScriptTag, enableScriptTag, fetchScriptTag } from "../../common/ApiService";
import { getStoreDomain } from "../../common/AuthStorage";
import { navigateTopLevel } from "../../common/authFlow";
import { getErrorMessage } from "../../common/getErrorMessage";
import { shopQueryKeys } from "../../common/queryKeys";
import { toast } from "../../common/toast";

const { Text, Paragraph } = Typography;

const errorCode = (error) => error?.response?.data?.code;

const ScriptTagCard = () => {
  const storeDomain = getStoreDomain();
  const queryClient = useQueryClient();

  const statusQuery = useQuery({
    queryKey: shopQueryKeys.scriptTag(storeDomain),
    queryFn: fetchScriptTag,
    enabled: !!storeDomain,
    retry: false,
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: shopQueryKeys.scriptTag(storeDomain) });

  const enableMutation = useMutation({
    mutationFn: enableScriptTag,
    onSuccess: () => {
      toast.success("Đã bật loader cho cửa hàng");
      refresh();
    },
    onError: (error) => toast.error(getErrorMessage(error, "Không bật được loader")),
  });

  const disableMutation = useMutation({
    mutationFn: disableScriptTag,
    onSuccess: () => {
      toast.success("Đã tắt loader");
      refresh();
    },
    onError: (error) => toast.error(getErrorMessage(error, "Không tắt được loader")),
  });

  const reauthorize = () =>
    navigateTopLevel(`/api/oauth/install/start?storeDomain=${encodeURIComponent(storeDomain || "")}`);

  const status = statusQuery.data;
  const needsScope = errorCode(statusQuery.error) === "script_tag_scope_missing";

  return (
    <Card size="small" style={{ borderRadius: 12, marginBottom: 16 }} styles={{ body: { padding: "16px 20px" } }}>
      <Flex align="center" gap={8} style={{ marginBottom: 8 }} wrap="wrap">
        <ApiOutlined style={{ color: "#1677ff" }} />
        <Text strong>Loader CSS/JS tự động</Text>
        {status ? (
          <Tag color={status.installed ? "green" : "default"}>{status.installed ? "Đang bật" : "Đang tắt"}</Tag>
        ) : null}
      </Flex>
      <Paragraph type="secondary" style={{ marginBottom: 12 }}>
        Ứng dụng tự đăng ký một Script Tag cho toàn bộ trang của cửa hàng (layout, trang chủ, trang sản phẩm), nên không cần dán
        loader vào layout. Nếu tắt, widget và badge sẽ không tải cho tới khi bật lại. Khối đánh giá trên trang sản phẩm và badge
        số sao trên thẻ sản phẩm vẫn dán tay một lần — xem mục Hướng dẫn kỹ thuật.
      </Paragraph>

      {needsScope ? (
        <Alert
          type="warning"
          showIcon
          message="Cần cấp quyền Script Tag"
          description="Ứng dụng chưa có quyền đọc/ghi Script Tag của cửa hàng. Cấp quyền một lần rồi quay lại trang này."
          action={<Button size="small" type="primary" onClick={reauthorize}>Cấp quyền</Button>}
        />
      ) : statusQuery.isError ? (
        <Alert type="error" showIcon message={getErrorMessage(statusQuery.error, "Không đọc được trạng thái loader")} />
      ) : (
        <Flex gap={8} wrap="wrap" align="center">
          <Button
            type="primary"
            loading={enableMutation.isPending}
            disabled={statusQuery.isLoading || !!status?.installed}
            onClick={() => enableMutation.mutate()}
          >
            Bật loader
          </Button>
          <Popconfirm
            title="Tắt loader?"
            description="Toàn bộ widget đánh giá và badge sẽ ngừng tải trên cửa hàng."
            okText="Tắt"
            cancelText="Huỷ"
            onConfirm={() => disableMutation.mutate()}
          >
            <Button danger loading={disableMutation.isPending} disabled={statusQuery.isLoading || !status?.installed}>
              Tắt loader
            </Button>
          </Popconfirm>
          {status?.src ? <Text code copyable={{ text: status.src }}>{status.src}</Text> : null}
        </Flex>
      )}
    </Card>
  );
};

export default ScriptTagCard;
