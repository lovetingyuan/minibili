import { Text } from "@/components/Text";
import { ThemedIcon } from "@/components/ThemedIcon";
import UpName from "@/components/UpName";
import { WatchProgressBar } from "@/components/WatchProgressBar";
import { clsx } from "clsx";
import { Image } from "@/components/Image";
import { CircleCheck, CirclePlay, CircleUserRound } from "lucide-react-native";
import { useWindowDimensions, View } from "react-native";

import type { VideoItem as VideoItemType } from "@/api/hot-videos";
import { theme } from "@/constants/colors.tw";
import { useUserSettings } from "@/features/user-data/useUserSettings";
import { useFollowedUpsMap } from "@/store/derives";
import { useWatchProgressRatio } from "@/store/watch-progress";
import {
  getImagePixelDimensions,
  parseDate,
  parseDuration,
  parseImgUrl,
  parseNumber,
} from "@/utils";

export default VideoItem;

function VideoItem({ video, coverWidth }: { video: VideoItemType; coverWidth?: number }) {
  // __DEV__ && console.log('hot video', video.title);
  const playNum = parseNumber(video.playNum);
  const { width: windowWidth } = useWindowDimensions();
  const {
    values: { $blackTags },
  } = useUserSettings();
  const _followedUpsMap = useFollowedUpsMap();
  const progressRatio = useWatchProgressRatio(video.bvid);

  const isFollowed = video.mid in _followedUpsMap;
  const isBlackTag = Object.hasOwn($blackTags, video.tag);
  const coverLayoutWidth = coverWidth ?? windowWidth / 2 - 10;
  const coverSize = getImagePixelDimensions(coverLayoutWidth, (coverLayoutWidth * 5) / 8);
  // console.log(parseImgUrl(video.cover, 480, 300))
  return (
    <View className="flex-1">
      <View className="relative w-full">
        <Image
          className="aspect-8/5 w-full rounded"
          contentFit="cover"
          source={{ uri: parseImgUrl(video.cover, coverSize) }}
        />
        <View className={`absolute m-1 items-center rounded-sm px-1 py-0.5 ${theme.mediaBadge.bg}`}>
          <Text className="text-xs text-media-content">{parseDuration(video.duration)}</Text>
        </View>
        <View
          className={`absolute bottom-0 m-1 items-center rounded-sm px-1 py-0.5 ${theme.mediaBadge.bg}`}
        >
          <Text className="text-xs text-media-content">{parseDate(video.date)}</Text>
        </View>
        <View
          className={`absolute right-0 top-0 m-1 items-center rounded-sm px-1 py-0.5 ${theme.mediaBadge.bg}`}
        >
          <Text className="text-xs text-media-content">{parseNumber(video.danmuNum)}弹</Text>
        </View>
        {video.tag ? (
          <View
            className={`absolute bottom-0 right-0 m-1 items-center rounded-sm px-1 py-0.5 ${theme.mediaBadge.bg}`}
          >
            <Text
              className={clsx(
                "text-xs text-media-content",
                isBlackTag && "line-through opacity-60",
              )}
            >
              {video.tag}
            </Text>
          </View>
        ) : null}
        <WatchProgressBar ratio={progressRatio} />
      </View>
      <View className="mt-3 flex-1 justify-between">
        <View className="h-10 justify-start">
          <Text
            className={clsx("leading-5", isFollowed && ["font-bold", theme.primary.text])}
            numberOfLines={2}
          >
            {video.title}
          </Text>
        </View>
        <View className="mt-2 flex-row items-center justify-between">
          <View className="shrink flex-row items-center">
            {isFollowed ? (
              <ThemedIcon size={15} icon={CircleCheck} colorClassName={theme.secondary.accent} />
            ) : (
              <ThemedIcon size={15} icon={CircleUserRound} colorClassName={theme.primary.accent} />
            )}
            <UpName
              mid={video.mid}
              numberOfLines={1}
              ellipsizeMode="tail"
              className={clsx(
                "ml-1 shrink grow text-xs",
                isFollowed ? ["font-bold", theme.secondary.text] : theme.primary.text,
              )}
            >
              {video.name}
            </UpName>
          </View>
          <View className="shrink-0 flex-row items-center">
            <ThemedIcon size={15} icon={CirclePlay} colorClassName="accent-muted" />
            <Text className="ml-1 text-xs text-muted">{playNum}</Text>
          </View>
        </View>
      </View>
    </View>
  );
}
