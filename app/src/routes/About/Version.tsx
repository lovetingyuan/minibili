import Constants from "expo-constants";
import * as Updates from "expo-updates";
import { Alert } from "react-native";

import { useAppUpdateInfo } from "@/api/check-update";
import { serverUrl } from "@/constants";
import { theme } from "@/constants/colors.tw";
import { useAppUpdateDownload } from "@/features/app-update/useAppUpdateDownload";
import useResolvedColor from "@/hooks/useResolvedColor";

import TextAction from "./TextAction";

export default Version;

function Version() {
  const updateHighlightColor = useResolvedColor(theme.secondary.text);
  const downloadingColor = useResolvedColor(theme.text.muted);
  const updateTime: string = Updates.createdAt
    ? `${Updates.createdAt.toLocaleDateString()} ${Updates.createdAt.toLocaleTimeString()}`
    : Constants.expoConfig?.extra?.buildTime;
  const {
    currentVersion,
    checkUpdate,
    loading: checkingUpdate,
    hasUpdate,
    showUpdateDialog,
  } = useAppUpdateInfo();
  const downloadState = useAppUpdateDownload();
  const downloading = downloadState !== null;
  const actionText = downloading
    ? downloadState.percent !== null
      ? `正在下载（${downloadState.percent}%）`
      : "正在下载…"
    : hasUpdate
      ? "APP有更新🎉"
      : "检查更新";

  const handleCheckUpdate = () => {
    if (downloading) {
      return;
    }
    if (hasUpdate) {
      showUpdateDialog();
    } else if (!checkingUpdate) {
      void checkUpdate();
    }
  };
  return (
    <TextAction
      text={`当前版本：${currentVersion}`}
      onTextLongPress={() => {
        Alert.alert(
          "版本信息",
          [
            `版本频道：${Updates.runtimeVersion}(${Updates.channel})`,
            `更新时间：${updateTime || "-"}`,
            Updates.updateId && `更新ID：${Updates.updateId}`,
            __DEV__ && `本地接口地址：${serverUrl}`,
          ]
            .filter(Boolean)
            .join("\n"),
        );
      }}
      buttons={
        process.env.EXPO_OS === "android"
          ? [
              {
                key: "app-update-action",
                text: actionText,
                loading: downloading || hasUpdate ? false : checkingUpdate,
                disabled: downloading,
                onPress: handleCheckUpdate,
                color: downloading
                  ? downloadingColor
                  : hasUpdate
                    ? updateHighlightColor
                    : undefined,
              },
            ]
          : []
      }
    />
  );
}
