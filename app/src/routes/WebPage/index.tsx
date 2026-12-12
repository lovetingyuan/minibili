import { useRefresh } from "@react-native-community/hooks";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
// import { Text } from '@/components/styled/rneui'
// import { ResizeMode, Video } from 'expo-av'
import React from "react";
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  useWindowDimensions,
  View,
} from "react-native";
import type { NativeScrollEvent, NativeSyntheticEvent } from "react-native";
import BilibiliWebView from "@/components/BilibiliWebView";
import { sanitizeUrlForSentry } from "@/config/sentry-context";
import { theme } from "@/constants/colors.tw";

// import useLiveUrl from '@/api/get-live-url'
import { useRecoverableWebView } from "@/hooks/useRecoverableWebView";
import { useSentryRouteContext } from "@/hooks/useSentryRouteContext";
import useUpdateNavigationOptions from "@/hooks/useUpdateNavigationOptions";

import type { RootStackParamList } from "../../types";
import { showToast } from "../../utils";
import { shouldAllowWebViewRequest } from "../../utils/webview-url";
import HeaderRight from "./HeaderRight";
import { INJECTED_JAVASCRIPT } from "./inject-code";

function Loading() {
  return (
    <View className="absolute h-full w-full items-center justify-center">
      <ActivityIndicator
        accessibilityLabel="网页加载中"
        size="large"
        colorClassName={theme.secondary.accent}
      />
    </View>
  );
}

type Props = NativeStackScreenProps<RootStackParamList, "WebPage">;

type WebPageMessage = {
  action: "set-title";
  payload: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseWebPageMessage(data: string): WebPageMessage | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(data);
  } catch {
    return null;
  }

  if (isRecord(parsed) && parsed.action === "set-title" && typeof parsed.payload === "string") {
    return {
      action: parsed.action,
      payload: parsed.payload,
    };
  }

  return null;
}

function WebPage({ route }: Props) {
  const { url, title } = route.params;

  const {
    webViewRef,
    webViewKey,
    remountWebView,
    handleWebViewMessage,
    handleRenderProcessGone,
    handleContentProcessDidTerminate,
  } = useRecoverableWebView();
  const { height: screenHeight } = useWindowDimensions();
  const [height, setHeight] = React.useState(screenHeight);
  const [isEnabled, setEnabled] = React.useState(true);
  const pullToRefreshEnabledRef = React.useRef(true);
  const [pageTitle, setPageTitle] = React.useState(title);
  const sentryUrl = sanitizeUrlForSentry(url);
  useSentryRouteContext(
    sentryUrl
      ? {
          type: "webpage",
          url: sentryUrl,
          title: pageTitle,
          viewType: route.params.type,
        }
      : null,
  );
  const { isRefreshing, onRefresh } = useRefresh(() => {
    return new Promise<void>((r) => {
      remountWebView();
      setTimeout(r, 1000);
    });
  });

  useUpdateNavigationOptions({
    headerRight: () => {
      return <HeaderRight reload={onRefresh} />;
    },
    headerTitle: pageTitle,
  });

  const webview = (
    <BilibiliWebView
      className="flex-1"
      style={{ height }}
      source={{ uri: url }}
      key={webViewKey}
      onScroll={(e: NativeSyntheticEvent<NativeScrollEvent>) => {
        // 滚动回调每秒触发几十次，仅在「是否回到顶部」真正翻转时才更新状态，避免整屏重渲染
        const nextEnabled = e.nativeEvent.contentOffset.y === 0;
        if (pullToRefreshEnabledRef.current !== nextEnabled) {
          pullToRefreshEnabledRef.current = nextEnabled;
          // react-doctor-disable-next-line react-doctor/rn-no-scroll-state
          setEnabled(nextEnabled);
        }
      }}
      originWhitelist={["http://*", "https://*", "bilibili://*"]}
      allowsFullscreenVideo
      injectedJavaScriptForMainFrameOnly
      allowsInlineMediaPlayback
      startInLoadingState
      pullToRefreshEnabled
      // allowsBackForwardNavigationGestures
      mediaPlaybackRequiresUserAction={false}
      webviewDebuggingEnabled={__DEV__}
      injectedJavaScript={INJECTED_JAVASCRIPT}
      renderLoading={() => <Loading />}
      userAgent=""
      ref={webViewRef}
      onMessage={(evt) => {
        if (handleWebViewMessage(evt.nativeEvent.data)) {
          return;
        }

        const data = parseWebPageMessage(evt.nativeEvent.data);
        if (!data) {
          return;
        }

        if (data.action === "set-title" && !title) {
          setPageTitle(data.payload);
        }
      }}
      onError={() => {
        showToast("加载失败");
      }}
      onShouldStartLoadWithRequest={(request) => {
        if (request.url.includes(".apk")) {
          return false;
        }
        return shouldAllowWebViewRequest(request);
      }}
      onRenderProcessGone={handleRenderProcessGone}
      onContentProcessDidTerminate={handleContentProcessDidTerminate}
    />
  );
  return (
    <ScrollView
      onLayout={(e) => setHeight(e.nativeEvent.layout.height)}
      refreshControl={
        <RefreshControl onRefresh={onRefresh} refreshing={isRefreshing} enabled={isEnabled} />
      }
      className="h-full flex-1"
    >
      {webview}
    </ScrollView>
  );
}

export default WebPage;
