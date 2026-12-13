import { useNavigation } from "@react-navigation/native";
import { useRecyclingState } from "@shopify/flash-list";
import { Text } from "@/components/Text";
import { ThemedIcon } from "@/components/ThemedIcon";
import UpName from "../UpName";
import { Image } from "@/components/Image";
import * as he from "he";
import { CircleCheck, CirclePlay, CircleUserRound, ThumbsUp } from "lucide-react-native";
import type { ReactElement } from "react";
import { ActivityIndicator, TouchableOpacity, useWindowDimensions, View } from "react-native";

import type { VideoCoverProps, VideoListItemProps } from "./VideoItem.types";
import { WatchProgressBar } from "../WatchProgressBar";
import { theme } from "@/constants/colors.tw";
import { useStore } from "@/store";
import { useFollowedUpsMap } from "@/store/derives";
import type { VideoListItemInfo, NavigationProps } from "@/types";
import { formatWatchTime } from "@/utils/watch-time";
import {
  getImagePixelDimensions,
  isDefined,
  parseDate,
  parseDuration,
  parseDurationStr,
  parseImgUrl,
  parseNumber,
  stripEmTags,
} from "@/utils";

function extractTextWithEmTags(text: string, className?: string) {
  const regex = /<em class="keyword">(.*?)<\/em>|([^<]*)/g;
  const matches = text.matchAll(regex);
  const result: (ReactElement | string)[] = [];
  let i = 0;
  for (const match of matches) {
    const [, emContent, nonEmContent] = match;
    if (emContent) {
      result.push(
        <Text className={className} key={i++}>
          {he.decode(emContent)}
        </Text>,
      );
    } else if (nonEmContent.trim() !== "") {
      result.push(he.decode(nonEmContent));
    }
  }

  return result;
}

function VideoCover({ uri }: VideoCoverProps) {
  const [isLoading, setIsLoading] = useRecyclingState(true, [uri]);

  return (
    <>
      {isLoading ? (
        <View className="absolute inset-0 items-center justify-center">
          <ActivityIndicator
            accessibilityLabel="视频封面加载中"
            colorClassName={theme.secondary.accent}
          />
        </View>
      ) : null}
      <Image
        className="h-full w-full rounded"
        source={{ uri }}
        recyclingKey={uri}
        onLoadStart={() => setIsLoading(true)}
        onLoadEnd={() => setIsLoading(false)}
      />
    </>
  );
}

function VideoListItem<T extends VideoListItemInfo>({
  video,
  buttons,
  playCountOnCover = false,
  watchedAt,
  progressRatio = 0,
  columns = 1,
}: VideoListItemProps<T>) {
  const navigation = useNavigation<NavigationProps["navigation"]>();
  const { width: windowWidth } = useWindowDimensions();
  const { setOverlayButtons } = useStore();
  const itemWidth = windowWidth / Math.max(1, columns);
  const coverLayoutWidth = ((itemWidth - 28) * 3) / 7;
  const coverSize = getImagePixelDimensions(coverLayoutWidth, (coverLayoutWidth * 5) / 8);
  const _followedUpsMap = useFollowedUpsMap();
  const isFollowed = video.mid && video.mid in _followedUpsMap;
  const coverUri = parseImgUrl(video.cover, coverSize);
  return (
    <TouchableOpacity
      activeOpacity={0.8}
      onLongPress={
        buttons
          ? () => {
              setOverlayButtons(buttons(video));
            }
          : undefined
      }
      onPress={() => {
        navigation.push("Play", {
          aid: video.aid,
          bvid: video.bvid,
          // 搜索结果标题带 <em class="keyword"> 高亮标记，列表渲染需要它，传参给播放页前去掉
          title: stripEmTags(video.title),
          desc: video.desc,
          mid: video.mid,
          face: video.face,
          name: video.name,
          cover: video.cover,
          date: video.date,
          tag: video.tag,
        });
      }}
      className="mb-1 min-h-28 flex-1 flex-row px-2 py-2"
    >
      <View className="mr-3 flex-[3]">
        <View className="relative aspect-8/5 w-full content-center justify-center">
          <VideoCover uri={coverUri} />
          <View
            className={`absolute right-0 top-0 m-1 rounded-sm px-1 py-[1px] ${theme.mediaBadge.bg}`}
          >
            <Text className="text-xs font-thin text-media-content">
              {typeof video.duration === "string"
                ? parseDurationStr(video.duration)
                : parseDuration(video.duration)}
            </Text>
          </View>
          {video.date ? (
            <View className={`absolute top-0 m-1 rounded-sm px-1 py-[1px] ${theme.mediaBadge.bg}`}>
              <Text className="text-xs font-thin text-media-content">{parseDate(video.date)}</Text>
            </View>
          ) : null}
          {playCountOnCover && isDefined(video.play) ? (
            <View
              className={`absolute bottom-0 left-0 m-1 flex-row items-center gap-1 rounded-sm px-1 py-[1px] ${theme.mediaBadge.bg}`}
            >
              <ThemedIcon icon={CirclePlay} size={12} colorClassName={theme.mediaBadge.accent} />
              <Text className={`text-xs font-thin ${theme.mediaBadge.text}`}>
                {parseNumber(video.play)}
              </Text>
            </View>
          ) : null}
          {isDefined(video.danmaku) ? (
            <View
              className={`absolute bottom-0 right-0 m-1 rounded-sm px-1 py-[1px] ${theme.mediaBadge.bg}`}
            >
              <Text className="text-xs font-thin text-media-content">
                {parseNumber(video.danmaku)}弹
              </Text>
            </View>
          ) : null}
          <WatchProgressBar ratio={progressRatio} />
        </View>
      </View>
      <View className="flex-[4] justify-between">
        <Text className="text-base" numberOfLines={2} ellipsizeMode="tail">
          {extractTextWithEmTags(video.title, theme.secondary.text)}
        </Text>
        <View className="gap-1">
          <View className="min-w-0 flex-row items-center gap-1">
            <ThemedIcon
              icon={isFollowed ? CircleCheck : CircleUserRound}
              size={16}
              colorClassName={isFollowed ? theme.secondary.accent : theme.icon.secondary}
            />
            <UpName
              mid={video.mid}
              numberOfLines={1}
              ellipsizeMode="tail"
              className={`min-w-0 flex-1 ${isFollowed ? theme.secondary.text : theme.primary.text}`}
            >
              {video.name}
            </UpName>
          </View>
          {watchedAt !== undefined ? (
            <Text className={`text-xs ${theme.text.muted}`}>{formatWatchTime(watchedAt)}</Text>
          ) : null}
          {isDefined(video.play) && (!playCountOnCover || isDefined(video.like)) ? (
            <View className="min-w-20 shrink-0 flex-row flex-wrap items-center gap-x-3">
              {!playCountOnCover ? (
                <View className="flex-row items-center gap-1">
                  <ThemedIcon icon={CirclePlay} size={15} colorClassName={theme.icon.muted} />
                  <Text className={theme.text.muted}>{parseNumber(video.play)}</Text>
                </View>
              ) : null}
              {isDefined(video.like) ? (
                <View className="flex-row items-center gap-1">
                  <ThemedIcon icon={ThumbsUp} colorClassName={theme.icon.muted} size={15} />
                  <Text className={theme.text.muted}>{parseNumber(video.like)}</Text>
                </View>
              ) : null}
            </View>
          ) : null}
        </View>
      </View>
    </TouchableOpacity>
  );
}

export default VideoListItem;
