import { Image } from "@/components/Image";
import { Skeleton } from "@/components/Skeleton";
import { Text } from "@/components/Text";
import { FlashList } from "@/components/FlashList";
import type { ImageLoadEventData } from "expo-image";
import React from "react";
import { Keyboard, Platform, TouchableOpacity, View } from "react-native";
import type { EmitterSubscription } from "react-native";

import { useHotSearch } from "@/api/hot-search";
import { type SearchedVideoType, useSearchVideos } from "@/api/search-video";
import VideoListItem from "@/components/VideoItem";
import { theme } from "@/constants/colors.tw";
import useResponsiveLayout from "@/hooks/useResponsiveLayout";
import { useStore } from "@/store";
import { useWatchProgressRatio } from "@/store/watch-progress";
import { getImagePixelSize, parseImgUrl } from "@/utils";
import { resolveVideoListColumns } from "@/utils/responsive";
import type { FlashListRef } from "@/components/FlashList";

const EMPTY_LIST_BOTTOM_SPACING = 16;

function useKeyboardInset() {
  const [keyboardInset, setKeyboardInset] = React.useState(() => {
    if (Platform.OS !== "android") {
      return 0;
    }
    return Keyboard.metrics()?.height ?? 0;
  });

  React.useEffect(() => {
    if (Platform.OS !== "android") {
      return;
    }

    const subscriptions: EmitterSubscription[] = [
      Keyboard.addListener("keyboardDidShow", (event) => {
        setKeyboardInset(event.endCoordinates.height);
      }),
      Keyboard.addListener("keyboardDidHide", () => {
        setKeyboardInset(0);
      }),
    ];

    return () => {
      subscriptions.forEach((subscription) => {
        subscription.remove();
      });
    };
  }, []);

  return keyboardInset;
}

function HotSearchIcon(props: { icon: string }) {
  const [aspectRatio, setAspectRatio] = React.useState<number | null>(null);
  const source = { uri: parseImgUrl(props.icon, { height: getImagePixelSize(16) }) };

  function handleLoad(event: ImageLoadEventData) {
    if (event.source.width > 0 && event.source.height > 0) {
      setAspectRatio(event.source.width / event.source.height);
    }
  }

  return (
    <Image
      source={source}
      style={
        aspectRatio
          ? { height: 16, aspectRatio, flexShrink: 0 }
          : { width: 16, height: 16, flexShrink: 0 }
      }
      onLoad={handleLoad}
      contentFit="contain"
      className="ml-1"
    />
  );
}

function EmptyContent(props: {
  loading: boolean;
  columns: number;
  isTabletLayout: boolean;
  onSearch: (k: string) => void;
}) {
  const hotSearchList = useHotSearch();
  const { $watchedHotSearch } = useStore();

  if (props.loading) {
    const rowCount = Math.ceil(20 / props.columns);
    return (
      <View>
        {Array.from({ length: rowCount }).map((_, rowIndex) => {
          return (
            <View className="flex-row" key={rowIndex}>
              {Array.from({ length: props.columns }).map((__, colIndex) => (
                <View
                  className="mb-4 h-28 flex-1 flex-row items-center justify-between gap-4 px-2"
                  key={colIndex}
                >
                  <Skeleton animation="pulse" className="my-2 h-[90%] flex-[3] rounded" />
                  <View className="flex-[4] py-2">
                    <View className="flex-1 gap-2">
                      <Skeleton animation="wave" width="85%" height={16} />
                      <Skeleton animation="wave" width="45%" height={16} />
                    </View>
                    <View className="gap-2">
                      <Skeleton animation="wave" width={80} height={14} />
                      <View className="flex-row gap-2">
                        <Skeleton animation="wave" width={50} height={12} />
                        <Skeleton animation="wave" width={40} height={12} />
                      </View>
                    </View>
                  </View>
                </View>
              ))}
            </View>
          );
        })}
      </View>
    );
  }
  if (hotSearchList?.length) {
    return (
      <View className={props.isTabletLayout ? "flex-row flex-wrap px-2 pb-2" : "pb-2"}>
        {hotSearchList.map((hot) => {
          return (
            <TouchableOpacity
              key={hot.hot_id}
              activeOpacity={0.7}
              onPress={() => {
                props.onSearch(hot.keyword);
              }}
              className={
                props.isTabletLayout
                  ? "w-1/2 flex-row items-center px-3 py-2.5"
                  : "mx-2 my-1 flex-1 flex-row items-center p-2"
              }
            >
              <Text className={`text-base ${hot.keyword in $watchedHotSearch ? "opacity-40" : ""}`}>
                {hot.position}.{" "}
              </Text>
              <Text
                numberOfLines={1}
                className={`shrink text-base ${hot.keyword in $watchedHotSearch ? "opacity-40" : ""}`}
              >
                {hot.show_name}
              </Text>
              {hot.icon ? <HotSearchIcon icon={hot.icon} /> : null}
            </TouchableOpacity>
          );
        })}
      </View>
    );
  }
  return <Text className="my-20 text-center text-base">暂无结果</Text>;
}

function SearchVideoItem(props: { video: SearchedVideoType; columns: number }) {
  const progressRatio = useWatchProgressRatio(props.video.bvid);
  return <VideoListItem video={props.video} columns={props.columns} progressRatio={progressRatio} />;
}

function VideoList(props: { keyword: string; onSearch: (k: string) => void }) {
  const {
    data: searchedVideos,
    isLoading,
    update,
    isReachingEnd,
    isLoadingMore,
  } = useSearchVideos(props.keyword);
  const { width, isTabletLayout } = useResponsiveLayout();
  const columns = resolveVideoListColumns(width);
  const listRef = React.useRef<FlashListRef<SearchedVideoType> | null>(null);
  const keyboardInset = useKeyboardInset();

  React.useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollToOffset({ offset: 0 });
    }
  }, [props.keyword]);

  return (
    <FlashList
      key={columns}
      numColumns={columns}
      data={searchedVideos}
      keyExtractor={(v: SearchedVideoType) => v.bvid}
      ref={listRef}
      renderItem={({ item }: { item: SearchedVideoType }) => {
        return <SearchVideoItem video={item} columns={columns} />;
      }}
      persistentScrollbar
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
      ListEmptyComponent={
        <EmptyContent
          loading={isLoading}
          columns={columns}
          isTabletLayout={isTabletLayout}
          onSearch={props.onSearch}
        />
      }
      ListFooterComponent={
        isLoadingMore ? (
          <Text className={`${theme.text.muted} my-2 text-center text-xs`}>加载中~</Text>
        ) : searchedVideos?.length && isReachingEnd ? (
          <Text className={`${theme.text.muted} my-2 text-center text-xs`}>暂无更多</Text>
        ) : null
      }
      contentContainerStyle={{
        paddingBottom: EMPTY_LIST_BOTTOM_SPACING + (Platform.OS === "android" ? keyboardInset : 0),
      }}
      contentContainerClassName="px-1 pt-4"
      onEndReached={() => {
        update();
      }}
      onEndReachedThreshold={1}
    />
  );
}

export default VideoList;
