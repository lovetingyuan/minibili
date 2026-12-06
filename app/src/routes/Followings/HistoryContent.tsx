import { ActivityIndicator, View } from "react-native";
import { History } from "lucide-react-native";

import { useBilibiliHistory } from "@/api/useBilibiliHistory";
import { LoginRequired } from "@/components/LoginRequired";
import { Button } from "@/components/Button";
import { LoadErrorText } from "@/components/LoadErrorText";
import { FlashList } from "@/components/FlashList";
import { Text } from "@/components/Text";
import { ThemedIcon } from "@/components/ThemedIcon";
import VideoListItem from "@/components/VideoItem";
import { theme } from "@/constants/colors.tw";
import { isLoginRequiredError } from "@/features/bilibili-session/login-required";
import useResponsiveLayout from "@/hooks/useResponsiveLayout";
import { resolveVideoListColumns } from "@/utils/responsive";
import { formatWatchTime } from "@/utils/watch-time";

export default function HistoryContent() {
  const history = useBilibiliHistory();
  const { width } = useResponsiveLayout();
  const columns = resolveVideoListColumns(width);
  const retry = () => {
    void history.retry().catch(() => {});
  };
  const loadMore = () => {
    void history.loadMore().catch(() => {});
  };
  if (!history.items.length && !history.isLoading && isLoginRequiredError(history.error)) {
    return <LoginRequired description="登录后即可查看观看历史" />;
  }
  return (
    <FlashList
      key={columns}
      numColumns={columns}
      data={history.items}
      keyExtractor={(item) => item.key}
      renderItem={({ item }) =>
        item.video ? (
          <VideoListItem
            video={item.video}
            columns={columns}
            watchedAt={item.watchedAt}
            progressRatio={item.progressRatio}
          />
        ) : (
          <View className={`mx-3 my-2 flex-1 gap-2 rounded-lg p-4 ${theme.background.fill.bg}`}>
            <Text className={theme.text.secondary} numberOfLines={2}>
              {item.title}
            </Text>
            <Text className={`text-sm ${theme.text.muted}`}>该视频暂不支持播放或已失效</Text>
            <Text className={`text-xs ${theme.text.muted}`}>{formatWatchTime(item.watchedAt)}</Text>
          </View>
        )
      }
      refreshing={history.refreshing}
      onRefresh={() => {
        void history.refresh().catch(() => {});
      }}
      onEndReached={loadMore}
      onEndReachedThreshold={0.5}
      contentContainerClassName={history.items.length ? "pt-2 pb-4" : "grow px-4 py-4"}
      ListEmptyComponent={
        <View className="items-center justify-center gap-4 px-6 py-16">
          {history.isLoading ? (
            <>
              <ActivityIndicator size="large" />
              <Text>正在加载 B站观看历史</Text>
            </>
          ) : history.error ? (
            <LoadErrorText disabled={history.isValidating || history.refreshing} onRetry={retry} />
          ) : (
            <>
              <ThemedIcon icon={History} size={36} colorClassName={theme.icon.disabled} />
              <Text className={theme.text.muted}>
                {history.hasMore ? "当前已加载记录中暂无视频" : "暂无 B站视频观看历史"}
              </Text>
              {history.hasMore ? (
                <Button title="继续加载" loading={history.isLoadingMore} onPress={loadMore} />
              ) : null}
            </>
          )}
        </View>
      }
      ListFooterComponent={
        history.items.length > 0 ? (
          history.error ? (
            <LoadErrorText
              className="py-4 text-sm"
              disabled={history.isValidating || history.refreshing}
              onRetry={retry}
            />
          ) : history.isLoadingMore ? (
            <ActivityIndicator className="my-4" />
          ) : !history.hasMore ? (
            <Text className={`py-4 text-center text-xs ${theme.text.muted}`}>暂无更多</Text>
          ) : null
        ) : null
      }
    />
  );
}
