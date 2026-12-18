import { type RouteProp, useFocusEffect, useRoute } from "@react-navigation/native";
import { CheckBox } from "@/components/CheckBox";
import { ThemedIcon } from "@/components/ThemedIcon";
import * as KeepAwake from "expo-keep-awake";
import { Play } from "lucide-react-native";
import React from "react";
import {
  ActivityIndicator,
  ImageBackground,
  Pressable,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import type { WebViewMessageEvent } from "react-native-webview";
import BilibiliWebView from "@/components/BilibiliWebView";
import { LoadErrorText } from "@/components/LoadErrorText";

import { useVideoMp4Url } from "@/api/play-url";
import { UA } from "@/constants";
import { theme } from "@/constants/colors.tw";
import { useRecoverableWebView } from "@/hooks/useRecoverableWebView";
import type { RootStackParamList } from "@/types";
import { shouldAllowWebViewRequest } from "@/utils/webview-url";

import { useVideoInfo } from "../../api/video-info";
import { useAppStateChange } from "../../hooks/useAppState";
import { useStore } from "../../store";
import { getImagePixelDimensions, parseDuration, parseImgUrl, showToast } from "../../utils";
import { INJECTED_JAVASCRIPT } from "./inject-play";
import type { PlayEndedEvent } from "./playback-mode";

const PlayUrl = "https://www.bilibili.com/blackboard/html5mobileplayer.html";

type PlayerMessage = {
  action?: string;
  payload?: unknown;
};

type PlayerErrorType = "play-url" | "webview";

function Player(props: {
  currentPage: number;
  onPlayEnded: (event: PlayEndedEvent) => void;
  containerWidth?: number;
  maxInlineHeight?: number;
}) {
  const { getNetworkUsage, imagesList, $autoPlayEnabled } = useStore();
  const route = useRoute<RouteProp<RootStackParamList, "Play">>();
  const { width: windowWidth, height } = useWindowDimensions();
  const width = props.containerWidth ?? windowWidth;
  const [verticalExpand, setVerticalExpand] = React.useState(false);
  const { data } = useVideoInfo(route.params.bvid);
  // 只有确认在 WiFi 下才默认高清，其余情况（含状态未知）按省流处理
  const isWifi = getNetworkUsage() === "wifi";

  const [loadPlayer, setLoadPlayer] = React.useState(isWifi && $autoPlayEnabled);
  const [highQuality, setHighQuality] = React.useState(isWifi);
  const [playerErrorType, setPlayerErrorType] = React.useState<PlayerErrorType | null>(null);
  const [isRetrying, setIsRetrying] = React.useState(false);
  const [webViewKey, setWebViewKey] = React.useState(0);
  const {
    webViewRef,
    webViewKey: recoverableWebViewKey,
    handleRenderProcessGone,
    handleContentProcessDidTerminate,
  } = useRecoverableWebView({
    recoverOnAppActive: false,
  });

  const loadingErrorRef = React.useRef(false);
  const videoInfo = {
    ...route.params,
    ...data,
  };
  const cid = videoInfo.pages ? videoInfo.pages[props.currentPage - 1].cid : 0;
  const {
    videoUrl,
    error: playUrlError,
    retry: retryVideoUrl,
  } = useVideoMp4Url(videoInfo.bvid, cid, highQuality);

  const [isEnded, setIsEnded] = React.useState(true);
  const handleRetry = async () => {
    if (isRetrying) {
      return;
    }

    setPlayerErrorType(null);
    setIsRetrying(true);
    loadingErrorRef.current = false;

    try {
      await retryVideoUrl();
    } catch {}

    if (webViewRef.current && videoUrl) {
      webViewRef.current.reload();
    }
    setWebViewKey((key) => key + 1);
    setIsRetrying(false);
  };

  /**
   * hasimg  play -> imagepause
   *         pause -> nothing
   * noimg   imagepause -> play
   */
  React.useEffect(() => {
    webViewRef.current?.injectJavaScript(`
    ;(function() {
      const video = document.querySelector('video');
      if (video) {
        if (${imagesList.length > 0}) {
          if (!video.paused) {
            video.pause();
            video.dataset.imgPaused = 'true'
          }
        } else {
          if (video.dataset.imgPaused === 'true') {
            video.play();
            video.dataset.imgPaused = ''
          }
        }
      }
    })();
    true;
    `);
  }, [imagesList.length]);

  React.useEffect(() => {
    if (!loadPlayer) {
      return;
    }

    setPlayerErrorType(null);
    setIsRetrying(false);
    loadingErrorRef.current = false;
  }, [cid, highQuality, loadPlayer]);

  React.useEffect(() => {
    if (!loadPlayer || !playUrlError) {
      return;
    }

    setPlayerErrorType("play-url");
    setIsRetrying(false);
    loadingErrorRef.current = true;
  }, [loadPlayer, playUrlError]);

  useAppStateChange((currentAppState) => {
    if (currentAppState === "active" && loadingErrorRef.current) {
      void handleRetry();
    }
    if (currentAppState !== "active") {
      void KeepAwake.deactivateKeepAwake("PLAY").catch(() => undefined);
    }
  });

  useFocusEffect(() => {
    return () => {
      void KeepAwake.deactivateKeepAwake("PLAY").catch(() => undefined);
    };
  });

  const currentPageInfo = videoInfo.pages ? videoInfo.pages[props.currentPage - 1] : undefined;
  let videoWidth = 0;
  let videoHeight = 0;
  if (currentPageInfo?.width && currentPageInfo.height) {
    videoWidth = currentPageInfo.width;
    videoHeight = currentPageInfo.height;
  } else if (videoInfo?.width && videoInfo?.height) {
    if (videoInfo.rotate) {
      videoWidth = videoInfo.height;
      videoHeight = videoInfo.width;
    } else {
      videoWidth = videoInfo.width;
      videoHeight = videoInfo.height;
    }
  }
  const isVerticalVideo = videoWidth < videoHeight;
  let videoViewHeight = width * 0.6;
  if (loadPlayer && videoWidth && videoHeight) {
    if (isEnded) {
      videoViewHeight = width * 0.6;
    } else {
      if (isVerticalVideo) {
        videoViewHeight = verticalExpand ? height * 0.7 : height * 0.33;
      } else {
        videoViewHeight = (videoHeight / videoWidth) * width + 26;
      }
    }
  }
  if (typeof props.maxInlineHeight === "number" && props.maxInlineHeight > 0) {
    videoViewHeight = Math.min(videoViewHeight, props.maxInlineHeight);
  }
  const coverSize = getImagePixelDimensions(width, videoViewHeight);
  const handleMessage = (evt: WebViewMessageEvent) => {
    try {
      const eventData = JSON.parse(evt.nativeEvent.data) as PlayerMessage;
      if (eventData.action === "playState") {
        setIsEnded(eventData.payload === "ended");
        if (eventData.payload === "play") {
          void KeepAwake.activateKeepAwakeAsync("PLAY").catch(() => undefined);
        } else if (eventData.payload === "ended" || eventData.payload === "pause") {
          void KeepAwake.deactivateKeepAwake("PLAY").catch(() => undefined);
        }
        if (eventData.payload === "ended") {
          setVerticalExpand(false);
          props.onPlayEnded({ cid, page: props.currentPage });
        }
        // 'play', 'ended', 'pause', 'waiting', 'playing'
      }
      if (eventData.action === "change-video-height") {
        if (!isEnded) {
          setVerticalExpand(eventData.payload === "down");
        }
      }
      if (eventData.action === "reload") {
        void handleRetry();
      }
      if (eventData.action === "showToast") {
        if (typeof eventData.payload === "string") {
          showToast(eventData.payload);
        }
      }
      // if (eventData.action === 'updateUrlSettled') {
      // }
      if (eventData.action === "console.log") {
        if (__DEV__) {
          // oxlint-disable-next-line no-console
          console.log("message", eventData.payload);
        }
      }
    } catch {}
  };
  const renderPlayerBackground = (children?: React.ReactNode) => {
    if (videoInfo?.cover) {
      return (
        <ImageBackground
          source={{ uri: parseImgUrl(videoInfo.cover, coverSize) }}
          resizeMode="cover"
          className="flex-1 items-center justify-center"
        >
          <View className="absolute inset-0 bg-media-background/30" />
          {children}
        </ImageBackground>
      );
    }

    return (
      <View className="flex-1 items-center justify-center bg-media-background">{children}</View>
    );
  };
  const renderLoading = () => (
    <View className="absolute h-full w-full">
      {renderPlayerBackground(
        playerErrorType ? null : (
          <ActivityIndicator
            size={"large"}
            colorClassName={theme.secondary.accent}
            className="scale-150"
          />
        ),
      )}
    </View>
  );

  let playPageUrl: string | undefined;
  if (videoUrl && loadPlayer) {
    const search = new URLSearchParams();
    Object.entries({
      bvid: videoInfo.bvid,
      cid,
      isOutside: true,
      // quality: isWifi ? 64 : 32,
      // portraitFullScreen: true,
      // highQuality: isWifi ? 1 : 0,
      p: props.currentPage,
      autoplay: 1, // isWifi ? 0 : 1,
      hasMuteButton: true,
    }).forEach(([k, v]) => {
      if (v !== undefined) {
        search.append(k, `${v}`);
      }
    });
    playPageUrl = `${PlayUrl}?${search}#${encodeURIComponent(videoUrl)}`;
  }

  // React.useEffect(() => {
  //   if (playPageUrl && webviewRef.current) {
  //     webviewRef.current.injectJavaScript(`location.href="${playPageUrl}"`)
  //   }
  // }, [playPageUrl])

  const errorInfo =
    playerErrorType === "play-url"
      ? {
          title: "视频加载失败",
          description: "播放地址获取失败",
        }
      : {
          title: "播放器加载失败",
          description: "播放器初始化失败",
        };
  const player = !loadPlayer ? (
    <Pressable
      onPress={() => {
        setLoadPlayer(true);
      }}
      className="flex-1"
    >
      {videoInfo?.cover ? (
        <ImageBackground
          source={{ uri: parseImgUrl(videoInfo.cover, coverSize) }}
          resizeMode="cover"
          className="flex-1 items-center justify-center"
        >
          <ThemedIcon
            icon={Play}
            size={64}
            colorClassName="text-media-content"
            filled
            opacity={0.8}
          />
          <View className="absolute bottom-2 left-2 flex-row gap-2">
            {videoInfo?.duration ? (
              <Text className="rounded bg-media-background/60 px-2 py-0.5 font-bold text-media-content">
                {parseDuration(videoInfo?.duration)}
              </Text>
            ) : null}
            {isWifi ? null : (
              <Text className="rounded bg-media-background/60 px-2 py-[2px] font-bold text-media-content">
                播放将消耗流量
              </Text>
            )}
          </View>

          <View className="absolute bottom-2 right-2">
            <CheckBox
              checked={highQuality}
              title="高清"
              textClassName="text-media-content"
              wrapperClassName="rounded bg-media-background/60 py-[2px] px-2 text-media-content font-bold"
              checkedColorClassName={theme.secondary.accentOnDark}
              uncheckedColorClassName={theme.mediaBadge.accent}
              size={18}
              containerClassName="bg-transparent p-0 m-0"
              onPress={() => {
                setHighQuality(!highQuality);
              }}
            />
          </View>
        </ImageBackground>
      ) : null}
    </Pressable>
  ) : playPageUrl ? (
    <BilibiliWebView
      source={{
        // uri: 'player.bilibili.com/player.html?isOutside=true&aid=116255201697323&bvid=BV1NLw1zoECS&cid=36813670314&p=1', // playPageUrl,
        uri: playPageUrl,
      }}
      key={`${cid}-${highQuality ? "hq" : "sq"}-${webViewKey}-${recoverableWebViewKey}`}
      ref={webViewRef}
      className="flex-1 bg-media-background"
      originWhitelist={["https://*", "bilibili://*"]}
      allowsFullscreenVideo
      injectedJavaScriptForMainFrameOnly
      allowsInlineMediaPlayback
      startInLoadingState
      userAgent={UA}
      mediaPlaybackRequiresUserAction={false}
      injectedJavaScript={INJECTED_JAVASCRIPT}
      renderLoading={renderLoading}
      onMessage={handleMessage}
      webviewDebuggingEnabled={__DEV__}
      onRenderProcessGone={handleRenderProcessGone}
      onContentProcessDidTerminate={handleContentProcessDidTerminate}
      onLoad={() => {
        loadingErrorRef.current = false;
        setPlayerErrorType(null);
        setIsRetrying(false);
      }}
      onError={() => {
        if (!loadingErrorRef.current) {
          showToast("当前视频加载失败/(ㄒoㄒ)/~~");
        }
        loadingErrorRef.current = true;
        setPlayerErrorType("webview");
        setIsRetrying(false);
      }}
      onHttpError={() => {
        if (!loadingErrorRef.current) {
          showToast("当前视频加载失败/(ㄒoㄒ)/~~");
        }
        loadingErrorRef.current = true;
        setPlayerErrorType("webview");
        setIsRetrying(false);
      }}
      onShouldStartLoadWithRequest={(request) => {
        // Only allow navigating within this website
        if (request.url.endsWith("/log-reporter.js")) {
          return false;
        }
        if (request.url.includes(".apk")) {
          return false;
        }
        return shouldAllowWebViewRequest(request);
      }}
    />
  ) : (
    renderPlayerBackground(
      playerErrorType ? null : (
        <ActivityIndicator
          size={"large"}
          colorClassName={theme.secondary.accent}
          className="scale-150"
        />
      ),
    )
  );
  return (
    <View
      renderToHardwareTextureAndroid
      className="relative w-full shrink-0 overflow-hidden bg-media-background"
      style={{ height: videoViewHeight }}
    >
      {player}
      {loadPlayer && playerErrorType ? (
        <View className="absolute inset-0">
          {renderPlayerBackground(
            <View className="items-center gap-3 px-8">
              <Text className="text-xl font-bold text-media-content">{errorInfo.title}</Text>
              <LoadErrorText
                message={errorInfo.description}
                className="text-sm leading-6"
                colorClassName={theme.media.secondary}
                retryClassName={`${theme.media.content} underline`}
                disabled={isRetrying}
                onRetry={() => {
                  void handleRetry();
                }}
              />
            </View>,
          )}
        </View>
      ) : null}
    </View>
  );
}

export default Player;
