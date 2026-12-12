import { useBackHandler } from "@react-native-community/hooks";
import { useIsFocused } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { Text } from "@/components/Text";
import { clsx } from "clsx";
import { StatusBar } from "expo-status-bar";
import React from "react";
import { Alert, ScrollView, View } from "react-native";

import { getApiErrorCode } from "@/api/fetcher";
import { useVideoRelation } from "@/api/useVideoFavorites";
import { useWatchingCount } from "@/api/watching-count";
import { toPositiveSentryId } from "@/config/sentry-context";
import { isLoginRequiredError } from "@/features/bilibili-session/login-required";
import { bilibiliSession } from "@/features/bilibili-session/session";
import { useBilibiliSessionState } from "@/features/bilibili-session/useBilibiliSession";
import useResponsiveLayout from "@/hooks/useResponsiveLayout";
import { useSentryRouteContext } from "@/hooks/useSentryRouteContext";
import useUpdateNavigationOptions from "@/hooks/useUpdateNavigationOptions";
import { useWatchProgressRefresh } from "@/hooks/useWatchProgressRefresh";
import { showToast } from "@/utils";

import { useVideoInfo } from "../../api/video-info";
import CommentList from "@/components/Comment";
import type { RootStackParamList } from "../../types";
import { PlayHeaderRight, PlayHeaderTitle } from "./Header";
import NativePlayer from "./native/NativePlayer";
import Player from "./Player";
import {
  DEFAULT_PLAYBACK_MODE,
  resolveNextPageOnEnded,
  toggleAutoNextMode,
  toggleLoopMode,
  type PlayEndedEvent,
} from "./playback-mode";
import { PLAYER_MODE } from "./player-mode";
import type { VideoPreviewReason } from "./video-access.types";
import VideoInfo from "./VideoInfo";

// https://www.bilibili.com/blackboard/webplayer/mbplayer.html?aid=1501398719&bvid=BV1HS421w7wG&cid=1458260037&p=1
// https://www.bilibili.com/blackboard/html5mobileplayer.html?&bvid=BV1aX4y1B7n7&cid=1103612055&wmode=transparent&as_wide=1&crossDomain=1&lite=0&danmaku=0
// https://www.bilibili.com/blackboard/newplayer.html?crossDomain=true&bvid=BV1cB4y1n7v8&as_wide=1&page=1&autoplay=0&poster=1
// https://player.bilibili.com/player.html?aid=899458592&bvid=BV1BN4y1G7tx&cid=802365081&page=1

type Props = NativeStackScreenProps<RootStackParamList, "Play">;

function Play({ route }: Props) {
  const { bvid } = route.params;

  const { data, error, mutate: refreshVideoInfo } = useVideoInfo(bvid);
  // 离开播放页时把刚看完的进度同步到封面进度条
  useWatchProgressRefresh();
  const videoInfo = {
    ...route.params,
    ...data,
  };
  const [currentPage, setCurrentPage] = React.useState(1);
  const currentPageRef = React.useRef(currentPage);
  // 播放结束等异步回调需要读取分P，改在提交后同步，避免渲染阶段写 ref
  React.useEffect(() => {
    currentPageRef.current = currentPage;
  }, [currentPage]);
  const [playbackMode, setPlaybackMode] = React.useState(DEFAULT_PLAYBACK_MODE);
  // 试看类型由播放器判定后上报，交给播放器下方的视频信息区展示说明
  const [previewReason, setPreviewReason] = React.useState<VideoPreviewReason | null>(null);
  const pageInfo = videoInfo.pages?.[currentPage - 1];
  // 观看人数和下载用当前分P 的 cid，没有分P 信息时退回视频自身的 cid
  const currentCid = pageInfo?.cid ?? videoInfo.cid ?? 0;
  const { data: watchingCount, mutate: refreshWatchingCount } = useWatchingCount(bvid, currentCid);
  const { account } = useBilibiliSessionState();
  const currentAccount = account && bilibiliSession.isCurrentAccount(account) ? account : null;
  const relation = useVideoRelation(
    currentAccount,
    videoInfo.aid ? { aid: String(videoInfo.aid), bvid } : null,
  );

  async function refresh() {
    await Promise.allSettled([
      refreshVideoInfo(),
      refreshWatchingCount(),
      currentAccount && videoInfo.aid && bilibiliSession.isCurrentAccount(currentAccount)
        ? relation.mutate()
        : undefined,
    ]);
  }

  const hasVideoInfo = Boolean(data);
  const errorShowedRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (!error || hasVideoInfo) {
      errorShowedRef.current = null;
      return;
    }
    if (isLoginRequiredError(error)) {
      return;
    }

    const code = getApiErrorCode(error);
    const unavailable = code === -403 || code === -404;
    const notificationKey = `${bvid}:${unavailable ? "unavailable" : "request"}`;
    // 自动重试不重复提示；网络失败后若确认视频不可用，仍需展示对应说明。
    if (errorShowedRef.current === notificationKey) {
      return;
    }
    errorShowedRef.current = notificationKey;

    if (unavailable) {
      Alert.alert("视频不可用", "视频不存在、已被删除或没有访问权限");
    } else {
      showToast("视频信息加载失败，请检查网络后重试");
    }
  }, [bvid, error, hasVideoInfo]);

  const [fullscreen, setFullscreen] = React.useState(false);
  useSentryRouteContext({
    type: "video",
    bvid,
    aid: toPositiveSentryId(videoInfo.aid),
    cid: toPositiveSentryId(currentCid),
    page: currentPage,
    pageCount: videoInfo.pages?.length,
    upMid: toPositiveSentryId(videoInfo.mid),
    upName: videoInfo.name,
    title: videoInfo.title,
    playerMode: PLAYER_MODE,
    fullscreen,
  });
  const { width, height, isTabletLayout, useSplitDetailLayout, splitCommentWidth } =
    useResponsiveLayout();
  const isSplit = useSplitDetailLayout;
  const playerWidth = isSplit ? Math.max(0, width - splitCommentWidth) : width;
  const maxInlineHeight = isSplit
    ? Math.round(height * 0.6)
    : isTabletLayout
      ? Math.round(height * 0.52)
      : undefined;

  const isFocused = useIsFocused();
  // 全屏时返回键先退出全屏，而不是直接退出播放页
  useBackHandler(() => {
    if (fullscreen && isFocused) {
      setFullscreen(false);
      return true;
    }
    return false;
  });

  useUpdateNavigationOptions({
    headerTitle: () => <PlayHeaderTitle />,
    headerShown: !fullscreen,
    headerRight: () => (
      <PlayHeaderRight cid={currentCid} page={currentPage} pageTitle={pageInfo?.title} />
    ),
  });

  const handlePlayEnd = (ended: PlayEndedEvent) => {
    const activePage = currentPageRef.current;
    const activePageInfo = videoInfo.pages?.[activePage - 1];
    const nextPage = resolveNextPageOnEnded({
      currentCid: activePageInfo?.cid ?? videoInfo.cid ?? 0,
      currentPage: activePage,
      ended,
      mode: playbackMode,
      pageCount: videoInfo.pages?.length ?? 1,
    });
    if (nextPage !== null) {
      const nextPageTitle = videoInfo.pages?.[nextPage - 1]?.title?.trim();
      showToast(
        nextPageTitle ? `正在播放 P${nextPage}：${nextPageTitle}` : `正在播放 P${nextPage}`,
      );
      currentPageRef.current = nextPage;
      setCurrentPage(nextPage);
    }
  };

  const handleSelectPage = (page: number) => {
    // 先同步失效旧播放源，避免状态提交前收到旧播放器的结束事件后跳到下一P。
    currentPageRef.current = page;
    setCurrentPage(page);
  };

  const videoInfoElement = (
    <VideoInfo
      currentPage={currentPage}
      previewReason={previewReason}
      setCurrentPage={handleSelectPage}
      watchingCount={watchingCount}
    />
  );

  return (
    <View className={clsx("flex-1", isSplit && !fullscreen ? "flex-row" : "flex-col")}>
      <StatusBar hidden={fullscreen} style="auto" />
      <View
        className={
          fullscreen
            ? "flex-1"
            : isSplit
              ? "min-w-0 flex-1 border-r border-divider"
              : "w-full shrink-0"
        }
      >
        {PLAYER_MODE === "web" ? (
          <Player
            currentPage={currentPage}
            onPlayEnded={handlePlayEnd}
            containerWidth={playerWidth}
            maxInlineHeight={maxInlineHeight}
          />
        ) : (
          <NativePlayer
            currentPage={currentPage}
            onPlayEnded={handlePlayEnd}
            onPreviewReasonChange={setPreviewReason}
            playbackMode={playbackMode}
            showAutoNext={(videoInfo.pages?.length ?? 0) > 1}
            onToggleAutoNext={() => {
              const next = toggleAutoNextMode(playbackMode);
              setPlaybackMode(next);
              showToast(next.autoNext ? "自动分 P 已开启：播完后继续下一 P" : "自动分 P 已关闭");
            }}
            onToggleLoop={() => {
              const next = toggleLoopMode(playbackMode);
              setPlaybackMode(next);
              showToast(next.loop ? "循环播放已开启：当前分 P 将重复播放" : "循环播放已关闭");
            }}
            fullscreen={fullscreen}
            onFullscreenChange={setFullscreen}
            containerWidth={playerWidth}
            maxInlineHeight={maxInlineHeight}
          />
        )}
        {isSplit && !fullscreen ? (
          <ScrollView className="flex-1 bg-surface" contentContainerClassName="px-4 py-3">
            {videoInfoElement}
          </ScrollView>
        ) : null}
      </View>
      <View
        className={fullscreen ? "hidden" : isSplit ? "shrink-0" : "flex-1"}
        style={isSplit && !fullscreen ? { width: splitCommentWidth } : undefined}
      >
        <CommentList
          commentId={videoInfo?.aid || ""}
          commentCount={videoInfo.replyNum}
          commentType={1}
          sourceUrl={`https://www.bilibili.com/video/${bvid}/`}
          onRefresh={refresh}
          dividerRight={
            <View className="flex-row items-center">
              <Text className="text-xs text-muted">{videoInfo?.tag}</Text>
            </View>
          }
        >
          {isSplit ? null : videoInfoElement}
        </CommentList>
      </View>
    </View>
  );
}

export default Play;
