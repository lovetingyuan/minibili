import { useNavigation } from "@react-navigation/native";
import React from "react";
import type { ReactNode } from "react";
import { ActivityIndicator, View } from "react-native";

import type { DynamicItem } from "@/api/dynamic-items.type";
import { LoginRequired } from "@/components/LoginRequired";
import { LoadErrorText } from "@/components/LoadErrorText";
import { FlashList } from "@/components/FlashList";
import { Skeleton } from "@/components/Skeleton";
import { Text } from "@/components/Text";
import type { FlashListRef } from "@/components/FlashList";
import { theme } from "@/constants/colors.tw";
import { isLoginRequiredError } from "@/features/bilibili-session/login-required";
import useResponsiveLayout from "@/hooks/useResponsiveLayout";
import type { MainTabNavigationProp } from "@/types";
import { READING_MAX_WIDTH } from "@/utils/responsive";

import { DynamicCard } from "./dynamic-card";
import type { DynamicListProps } from "./dynamic-list.types";

function DynamicListLoading(props: { listHeader?: ReactNode; isTabletLayout: boolean }) {
  const containerStyle = props.isTabletLayout
    ? { maxWidth: READING_MAX_WIDTH, width: "100%" as const, alignSelf: "center" as const }
    : undefined;
  return (
    <View className={`flex-1 ${theme.background.page} ${props.isTabletLayout ? "px-3 pt-3" : ""}`}>
      {props.listHeader ? (
        <View
          style={containerStyle}
          className={props.isTabletLayout ? "mb-3 overflow-hidden rounded-xl" : undefined}
        >
          {props.listHeader}
        </View>
      ) : null}
      <View className="gap-3" style={containerStyle}>
        {[0, 1, 2].map((index) => (
          <View
            key={index}
            className={`gap-3 bg-surface p-4 ${props.isTabletLayout ? "rounded-xl" : ""}`}
          >
            <View className="flex-row items-center gap-3">
              <Skeleton animation="pulse" circle width={36} height={36} />
              <View className="flex-1 flex-row items-center justify-between gap-3">
                <Skeleton animation="wave" width="35%" height={16} />
                <Skeleton animation="wave" width={72} height={12} />
              </View>
            </View>
            <Skeleton animation="wave" width="92%" height={16} />
            <Skeleton animation="wave" width="68%" height={16} />
            <Skeleton animation="pulse" width="100%" height={190} />
          </View>
        ))}
      </View>
    </View>
  );
}

function DynamicListEmpty(
  props: Pick<
    DynamicListProps,
    "error" | "errorTitle" | "emptyTitle" | "emptyMessage" | "retry" | "isRefreshing"
  >,
) {
  // 登录后才能看到的列表（关注动态、空间内容等）失败时不显示通用错误
  if (isLoginRequiredError(props.error)) {
    return <LoginRequired description="登录后即可查看该内容" />;
  }

  return (
    <View className="items-center gap-3 px-8 py-24">
      <Text className="text-lg font-semibold">
        {props.error ? (props.errorTitle ?? "动态加载失败") : props.emptyTitle}
      </Text>
      {props.error ? (
        <LoadErrorText
          disabled={props.isRefreshing}
          onRetry={() => {
            void props.retry();
          }}
        />
      ) : (
        <Text selectable className={`text-center text-sm ${theme.text.muted}`}>
          {props.emptyMessage}
        </Text>
      )}
    </View>
  );
}

export function DynamicList(props: DynamicListProps) {
  const navigation = useNavigation<MainTabNavigationProp>();
  const { isTabletLayout } = useResponsiveLayout();
  const listRef = React.useRef<FlashListRef<DynamicItem> | null>(null);
  const [scrollToTopRequest, setScrollToTopRequest] = React.useState(0);
  const { onTabPress } = props;
  const tabletColumnStyle = isTabletLayout
    ? { maxWidth: READING_MAX_WIDTH, width: "100%" as const, alignSelf: "center" as const }
    : undefined;

  React.useEffect(() => {
    if (!onTabPress) {
      return;
    }

    return navigation.addListener("tabPress", async () => {
      if (await onTabPress()) {
        setScrollToTopRequest((request) => request + 1);
      }
    });
  }, [navigation, onTabPress]);

  React.useEffect(() => {
    if (scrollToTopRequest && navigation.isFocused()) {
      listRef.current?.scrollToOffset({ offset: 0, animated: true });
    }
  }, [navigation, scrollToTopRequest]);

  if (props.isLoading && !props.list.length) {
    return <DynamicListLoading listHeader={props.listHeader} isTabletLayout={isTabletLayout} />;
  }

  return (
    <FlashList
      ref={listRef}
      className={`flex-1 ${theme.background.page}`}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerClassName={isTabletLayout ? "px-3 pt-3 pb-6" : "pb-6"}
      data={props.list}
      keyExtractor={(item) => item.id}
      getItemType={(item) => `${item.content.kind}:${item.original?.content.kind ?? "none"}`}
      renderItem={({ item }) => (
        <View
          style={tabletColumnStyle}
          className={isTabletLayout ? "mb-3 overflow-hidden rounded-xl" : "mb-3"}
        >
          <DynamicCard
            item={item}
            showActions={props.showActions}
            onPress={() => props.onItemPress(item)}
          />
        </View>
      )}
      ListHeaderComponent={
        props.listHeader == null ? null : (
          <View
            style={tabletColumnStyle}
            className={isTabletLayout ? "mb-3 overflow-hidden rounded-xl" : undefined}
          >
            {props.listHeader}
          </View>
        )
      }
      ListEmptyComponent={
        <DynamicListEmpty
          error={props.error}
          errorTitle={props.errorTitle}
          emptyTitle={props.emptyTitle}
          emptyMessage={props.emptyMessage}
          retry={props.retry}
          isRefreshing={props.isRefreshing}
        />
      }
      ListFooterComponent={
        props.list.length ? (
          <View className="items-center py-5">
            {props.isLoadingMore ? (
              <ActivityIndicator colorClassName={theme.secondary.accent} />
            ) : props.error ? (
              <LoadErrorText
                className="text-xs"
                disabled={props.isRefreshing}
                onRetry={() => {
                  void props.retry();
                }}
              />
            ) : (
              <Text className={`text-xs ${theme.text.muted}`}>
                {props.isReachingEnd ? "暂无更多" : "上拉加载更多"}
              </Text>
            )}
          </View>
        ) : null
      }
      refreshing={props.isRefreshing}
      onRefresh={() => {
        void props.refresh();
      }}
      onEndReached={() => {
        void props.loadMore();
      }}
      onEndReachedThreshold={0.7}
    />
  );
}
