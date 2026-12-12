import { type RouteProp, useIsFocused, useNavigation, useRoute } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { Text } from "@/components/Text";
import { ThemedIcon } from "@/components/ThemedIcon";
import UpName from "@/components/UpName";
import { clsx } from "clsx";
import * as Clipboard from "expo-clipboard";
import React from "react";
import { EllipsisVertical, Radio } from "lucide-react-native";
import { Pressable, View } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import {
  Menu,
  MenuOption,
  MenuOptions,
  MenuTrigger,
  menuTriggerIconButtonStyles,
} from "@/components/Menu";

import { useLivingInfo } from "@/api/living-info";
import { useUserRelation } from "@/api/user-relation";
import { formatVideoQuality } from "@/api/play-dash";
import { useVideoDownloadQualities } from "@/api/play-url";
import type { VideoQuality } from "@/api/play-url.types";
import { useVideoInfo } from "@/api/video-info";
import { theme } from "@/constants/colors.tw";
import { useBilibiliSessionState } from "@/features/bilibili-session/useBilibiliSession";
import { isDownloadingVideo } from "@/features/video-download/controller";
import { useVideoDownload } from "@/features/video-download/useVideoDownload";
import { useWatchLaterActions } from "@/hooks/useWatchLaterActions";
import { useStore } from "@/store";
import { useFollowedUpsMap } from "@/store/derives";
import type { NavigationProps, RootStackParamList } from "@/types";
import { parseNumber, showToast } from "@/utils";

import { isDownloadRestricted } from "./video-access";

function PlayHeaderLiveButton(props: { onPress: () => void }) {
  const focused = useIsFocused();
  const reducedMotion = useReducedMotion();
  const pulse = useSharedValue(0);
  const animate = focused && !reducedMotion;

  React.useEffect(() => {
    pulse.value = 0;
    if (animate) {
      pulse.value = withRepeat(
        withTiming(1, { duration: 550, easing: Easing.inOut(Easing.ease) }),
        -1,
        true,
      );
    }
    return () => cancelAnimation(pulse);
  }, [animate, pulse]);

  const iconStyle = useAnimatedStyle(() => ({
    opacity: 1 - pulse.value * 0.45,
    transform: [{ scale: 1 + pulse.value * 0.15 }],
  }));

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="UP正在直播，进入直播间"
      hitSlop={6}
      className={clsx(
        "ml-2 shrink-0 flex-row items-center gap-1 rounded-full px-2 py-0.5 active:opacity-70",
        theme.primary.tint,
      )}
      onPress={props.onPress}
    >
      <Animated.View style={iconStyle}>
        <ThemedIcon icon={Radio} size={13} colorClassName={theme.primary.text} />
      </Animated.View>
      <Text className={clsx("text-xs font-medium leading-4", theme.primary.text)} numberOfLines={1}>
        直播中
      </Text>
    </Pressable>
  );
}

export function PlayHeaderTitle() {
  const route = useRoute<RouteProp<RootStackParamList, "Play">>();
  const navigation = useNavigation<NavigationProps["navigation"]>();
  const { data: vi } = useVideoInfo(route.params.bvid);
  const upMid = route.params?.mid || vi?.mid;
  const upName = route.params?.name || vi?.name || "";
  const { data: fans } = useUserRelation(upMid);
  const { livingUrl, roomId } = useLivingInfo(upMid);
  const _followedUpsMap = useFollowedUpsMap();
  const followed = Boolean(upMid && upMid in _followedUpsMap);
  const isLiving = Boolean(upMid && livingUrl && roomId);

  function openLiveRoom() {
    if (!upMid || !livingUrl || !roomId) {
      return;
    }
    navigation.push("Living", {
      title: upName ? `${upName}的直播间` : "直播间",
      user: upName ? { mid: upMid, name: upName } : undefined,
      url: livingUrl,
    });
  }

  return (
    <View className="relative left-[-10px] min-w-0 max-w-full shrink flex-row items-center">
      <UpName
        mid={upMid}
        numberOfLines={1}
        ellipsizeMode="tail"
        className={clsx("min-w-0 shrink text-lg font-semibold", followed && theme.secondary.text)}
      >
        {upName}
      </UpName>
      {fans ? (
        <Text
          className={clsx("ml-2 shrink-0 text-sm", theme.text.muted)}
          numberOfLines={1}
          onPress={() => {
            showToast(`粉丝：${fans.follower}`);
          }}
        >
          {parseNumber(fans.follower)}粉丝
        </Text>
      ) : null}
      {isLiving ? <PlayHeaderLiveButton onPress={openLiveRoom} /> : null}
    </View>
  );
}

export function PlayHeaderRight(props: { cid?: number; page?: number; pageTitle?: string }) {
  const [visible, setVisible] = React.useState(false);
  const hideMenu = () => setVisible(false);
  const showMenu = () => setVisible(true);
  const route = useRoute<NativeStackScreenProps<RootStackParamList, "Play">["route"]>();
  const navigation = useNavigation();
  const { data } = useVideoInfo(route.params.bvid);
  const watchLater = useWatchLaterActions();
  const { setImagesList, setCurrentImageIndex, setOverlayButtons } = useStore();
  const { task: downloadTask, start: startDownload, cancel: cancelDownload } = useVideoDownload();
  const { account, control } = useBilibiliSessionState();
  const downloadQualities = useVideoDownloadQualities(
    visible ? route.params.bvid : "",
    props.cid,
    `${control.generation}:${control.phase}:${account?.mid ?? "anonymous"}`,
  );
  const videoInfo = {
    ...route.params,
    ...data,
  };
  const downloading = isDownloadingVideo(downloadTask, videoInfo.bvid ?? "", props.cid ?? 0);
  // 受限内容（充电专属、付费、会员番剧）取不到可下载的地址，隐藏入口避免二次误导
  const downloadRestricted = isDownloadRestricted({
    redirectUrl: videoInfo.redirectUrl ?? "",
    isUpowerExclusive: videoInfo.isUpowerExclusive ?? false,
    isSteinGate: videoInfo.interactive ?? false,
    payRights: videoInfo.payRights ?? { arcPay: 0, pay: 0, ugcPay: 0 },
  });

  /**
   * 下载当前分P：地址解析阶段的失败原因即时用 toast 反馈，
   * 下载过程中的进度与结果由通知展示，这里不再等待。
   */
  async function handleDownloadVideo(quality: VideoQuality) {
    if (!props.cid) {
      showToast("稍后再试");
      return;
    }
    const result = await startDownload({
      bvid: videoInfo.bvid ?? "",
      cid: props.cid,
      quality,
      title: videoInfo.title,
      page: props.page,
      pageTitle: props.pageTitle,
    });
    if (result === "busy") {
      showToast("已有下载任务进行中");
      return;
    }
    if (result === "unsupported") {
      showToast("该清晰度暂不可下载");
      return;
    }
    if (result === "failed") {
      showToast("下载失败，请稍后重试");
    }
  }

  async function showDownloadQualities() {
    if (!props.cid) {
      showToast("稍后再试");
      return;
    }
    try {
      const qualities = await downloadQualities.retry();
      if (!navigation.isFocused()) {
        return;
      }
      if (!qualities.length) {
        showToast("暂不支持下载");
        return;
      }
      setOverlayButtons(
        qualities.map((quality) => ({
          text: formatVideoQuality(quality),
          onPress: () => void handleDownloadVideo(quality),
        })),
      );
    } catch {
      showToast("清晰度加载失败，请重试");
    }
  }

  return (
    <View className="flex-row items-center gap-2">
      <Menu opened={visible} onBackdropPress={hideMenu} onClose={hideMenu}>
        <MenuTrigger
          accessibilityRole="button"
          accessibilityLabel="更多操作"
          customStyles={menuTriggerIconButtonStyles}
          onPress={showMenu}
        >
          <ThemedIcon icon={EllipsisVertical} />
        </MenuTrigger>
        <MenuOptions>
          <MenuOption
            text={watchLater.isAdded(videoInfo.aid) ? "从稍后再看移除" : "添加到稍后再看"}
            onSelect={() => {
              hideMenu();
              void watchLater.toggle({ aid: videoInfo.aid });
            }}
          />
          {downloadRestricted ? null : (
            <MenuOption
              text={downloading ? "取消下载" : "下载视频"}
              onSelect={() => {
                hideMenu();
                if (downloading) {
                  cancelDownload();
                  return;
                }
                void showDownloadQualities();
              }}
            />
          )}
          <MenuOption
            text="查看封面"
            onSelect={() => {
              hideMenu();
              if (!videoInfo.cover) {
                showToast("暂时无法获取封面");
                return;
              }

              setImagesList([{ src: videoInfo.cover, width: 0, height: 0, ratio: 16 / 9 }]);
              setCurrentImageIndex(0);
            }}
          />
          <MenuOption
            text="复制视频ID"
            onSelect={() => {
              Clipboard.setStringAsync(videoInfo.bvid).then(() => {
                showToast(`已复制视频ID：${videoInfo.bvid}`);
                hideMenu();
              });
            }}
          />
        </MenuOptions>
      </Menu>
    </View>
  );
}
