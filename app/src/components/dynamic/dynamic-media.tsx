import { useNavigation } from "@react-navigation/native";
import { useMappingHelper } from "@shopify/flash-list";
import { clsx } from "clsx";
import { Play } from "lucide-react-native";
import type { ReactNode } from "react";
import { Linking, Pressable, useWindowDimensions, View } from "react-native";
import type { GestureResponderEvent } from "react-native";

import type { DynamicAuthor, DynamicContent, DynamicImage } from "@/api/dynamic-items.type";
import { VideoBadge } from "@/components/VideoBadge";
import { overlayIcons } from "@/constants/overlay-icons";
import { theme } from "@/constants/colors.tw";
import { ThemedIcon } from "@/components/ThemedIcon";
import { useWatchLaterActions } from "@/hooks/useWatchLaterActions";
import { useStore } from "@/store";
import { useWatchProgressRatio } from "@/store/watch-progress";
import type { NavigationProps, OverlayButton } from "@/types";
import { getImagePixelDimensions, parseImgUrl, parseNumber } from "@/utils";
import { READING_MAX_WIDTH, TABLET_MIN_WIDTH } from "@/utils/responsive";

import { Image } from "@/components/Image";
import { Text } from "@/components/Text";
import { WatchProgressBar } from "../WatchProgressBar";

/** 九宫格的行列间距（dp），与容器上的 `gap-1.5` 保持一致，用于估算请求图片的尺寸。 */
const GRID_GAP = 6;

/**
 * `natural` 用于专栏正文：单图按原比例完整显示，不做裁剪。
 */
export function DynamicImageGrid(props: {
  images: DynamicImage[];
  detail?: boolean;
  natural?: boolean;
}) {
  const { getMappingKey } = useMappingHelper();
  const { setImagesList, setCurrentImageIndex } = useStore();
  const { width: windowWidth } = useWindowDimensions();
  const visibleImages = props.detail ? props.images : props.images.slice(0, 9);
  const columns =
    visibleImages.length === 1
      ? 1
      : visibleImages.length === 2 || visibleImages.length === 4
        ? 2
        : 3;
  // 逐行排布并让每行平分整行宽度，而不是用 `flex-wrap` + 百分比宽度：
  // 否则百分比宽度与小间距凑不满整行，尾部会多出空隙，首尾图片也就贴不住圆角容器。
  const rows: DynamicImage[][] = [];
  visibleImages.forEach((image, index) => {
    if (index % columns === 0) {
      rows.push([]);
    }
    rows[rows.length - 1].push(image);
  });
  const effectiveWidth = Math.min(windowWidth, READING_MAX_WIDTH);
  const isTablet = windowWidth >= TABLET_MIN_WIDTH;
  const singleCompact = columns === 1 && !props.natural && isTablet;
  const rawLayoutWidth = (effectiveWidth * 0.9 - GRID_GAP * (columns - 1)) / columns;
  const imageLayoutWidth = singleCompact ? Math.min(rawLayoutWidth, 460) : rawLayoutWidth;

  return (
    <View
      className={clsx(
        "mb-3 gap-1.5 overflow-hidden rounded-lg",
        singleCompact && "w-full max-w-[460px]",
      )}
    >
      {rows.map((row, rowIndex) => (
        <View
          key={getMappingKey(`${row[0].src}-${rowIndex}`, rowIndex)}
          className="flex-row gap-1.5"
        >
          {row.map((image, columnIndex) => {
            const index = rowIndex * columns + columnIndex;
            const aspectRatio =
              columns === 1
                ? props.natural
                  ? Math.max(image.ratio, 0.05)
                  : Math.max(0.55, Math.min(image.ratio, 1.8))
                : 1;
            const requestSize = getImagePixelDimensions(
              imageLayoutWidth,
              imageLayoutWidth / aspectRatio,
              image.width,
              image.height,
            );
            const source = props.natural
              ? parseImgUrl(image.src, { ...requestSize, crop: false })
              : parseImgUrl(image.src, requestSize);

            return (
              <Pressable
                key={getMappingKey(`${image.src}-${index}`, columnIndex)}
                className="flex-1"
                onPress={() => {
                  setImagesList(props.images);
                  setCurrentImageIndex(index);
                }}
              >
                <Image
                  source={{ uri: source }}
                  recyclingKey={source}
                  contentFit={props.natural ? "contain" : "cover"}
                  className={clsx(
                    columns === 1 ? "w-full rounded-lg" : "aspect-square w-full",
                    props.natural && "bg-fill-raised",
                  )}
                  style={columns === 1 ? { aspectRatio } : undefined}
                />
                {!props.detail && index === 8 && props.images.length > 9 ? (
                  <View className="absolute inset-0 items-center justify-center bg-media-background/50">
                    <Text className="text-lg font-semibold text-media-content">
                      +{props.images.length - 9}
                    </Text>
                  </View>
                ) : null}
              </Pressable>
            );
          })}
          {/* 末行不足一整行时补占位，保证图片仍与上方列对齐 */}
          {Array.from({ length: columns - row.length }, (_, fillerIndex) => (
            <View key={`filler-${fillerIndex}`} className="flex-1" />
          ))}
        </View>
      ))}
    </View>
  );
}

function VideoCard(props: {
  content: Extract<DynamicContent, { kind: "video" }>;
  author: DynamicAuthor;
  detail?: boolean;
  /** 被转发的视频卡片外层还有一层带 padding 的卡片，这里去掉自身底部间距避免叠加 */
  forward?: boolean;
}) {
  const navigation = useNavigation<NavigationProps["navigation"]>();
  const { width: windowWidth } = useWindowDimensions();
  const { setOverlayButtons, setImagesList, setCurrentImageIndex } = useStore();
  const watchLater = useWatchLaterActions();
  const { content, author } = props;
  const hasDescription = Boolean(content.description && content.description !== "-");
  const progressRatio = useWatchProgressRatio(content.bvid);
  const effectiveWidth = Math.min(windowWidth, READING_MAX_WIDTH);
  const isHorizontal = windowWidth >= TABLET_MIN_WIDTH;
  const horizontalCoverWidth = props.forward ? 208 : 240;
  const coverLayoutWidth = isHorizontal ? horizontalCoverWidth : effectiveWidth * 0.9;
  const coverSize = getImagePixelDimensions(coverLayoutWidth, (coverLayoutWidth * 9) / 16);

  function openVideo(event?: GestureResponderEvent) {
    if (!content.bvid) {
      return;
    }
    event?.stopPropagation();
    navigation.push("Play", {
      bvid: content.bvid,
      aid: content.aid,
      title: content.title,
      desc: content.description,
      cover: content.cover,
      mid: author.mid,
      name: author.name,
      face: author.face,
    });
  }

  function openMenu(event?: GestureResponderEvent) {
    event?.stopPropagation();
    const buttons: OverlayButton[] = [];
    if (content.bvid) {
      const added = watchLater.isAdded(content.aid);
      buttons.push({
        text: added ? "从稍后再看移除" : "添加到稍后再看",
        icon: added ? overlayIcons.removeWatchLater : overlayIcons.addWatchLater,
        onPress: () => {
          void watchLater.toggle({ aid: content.aid });
        },
      });
    }
    if (content.cover) {
      buttons.push({
        text: "查看封面",
        icon: overlayIcons.viewCover,
        onPress: () => {
          setImagesList([{ src: content.cover, width: 0, height: 0, ratio: 16 / 9 }]);
          setCurrentImageIndex(0);
        },
      });
    }
    if (buttons.length) {
      setOverlayButtons(buttons);
    }
  }

  const coverContent: ReactNode = (
    <>
      {content.cover ? (
        <Image
          source={{ uri: parseImgUrl(content.cover, coverSize) }}
          contentFit="cover"
          className="h-full w-full"
        />
      ) : null}
      <View className="absolute inset-0 items-center justify-center">
        <View
          className={clsx(
            "items-center justify-center rounded-full bg-media-background/55",
            isHorizontal ? "h-11 w-11" : "h-16 w-16",
          )}
        >
          <ThemedIcon
            icon={Play}
            size={isHorizontal ? 26 : 40}
            colorClassName={theme.media.content}
            filled
          />
        </View>
      </View>
      {content.badge ? (
        <VideoBadge
          className="absolute left-2 top-2"
          label={content.badge}
          tone="charge"
          variant="overlay"
        />
      ) : null}
      {!isHorizontal ? (
        <View className="absolute bottom-1.5 left-2 flex-row gap-3 rounded bg-media-background/60 px-2 py-1">
          <Text className="text-xs text-media-content">{parseNumber(content.play)} 播放</Text>
          <Text className="text-xs text-media-content">{parseNumber(content.danmaku)} 弹幕</Text>
        </View>
      ) : null}
      {content.duration ? (
        <Text className="absolute bottom-1.5 right-2 rounded bg-media-background/60 px-2 py-1 text-xs text-media-content">
          {content.duration}
        </Text>
      ) : null}
      <WatchProgressBar ratio={progressRatio} />
    </>
  );
  const description = isHorizontal ? (
    <View className="min-w-0 flex-1 justify-between gap-2 p-3">
      <View className="gap-1.5">
        <Text className="text-base font-semibold leading-5" numberOfLines={2}>
          {content.title}
        </Text>
        {hasDescription ? (
          <Text className={`text-xs leading-4 ${theme.text.muted}`} numberOfLines={props.detail ? 4 : 2}>
            {content.description}
          </Text>
        ) : null}
      </View>
      <View className="flex-row items-center gap-3">
        <Text className={`text-xs ${theme.text.muted}`}>{parseNumber(content.play)} 播放</Text>
        <Text className={`text-xs ${theme.text.muted}`}>{parseNumber(content.danmaku)} 弹幕</Text>
      </View>
    </View>
  ) : (
    <View className={props.forward ? "gap-1 px-3 pt-3" : "gap-1 p-3"}>
      <Text className="text-base font-semibold" numberOfLines={2}>
        {content.title}
      </Text>
      {hasDescription ? (
        <Text className={`text-xs ${theme.text.muted}`} numberOfLines={props.detail ? 4 : 2}>
          {content.description}
        </Text>
      ) : null}
    </View>
  );
  const containerClassName = clsx(
    !props.forward && "mb-3",
    "overflow-hidden rounded-lg bg-fill-raised",
    isHorizontal && "flex-row",
  );
  const coverClassName = clsx(
    "relative aspect-video bg-placeholder",
    isHorizontal ? (props.forward ? "w-52 shrink-0" : "w-60 shrink-0") : "w-full",
  );

  if (props.detail) {
    return (
      <Pressable className={containerClassName} onPress={openVideo}>
        <View className={coverClassName}>{coverContent}</View>
        {description}
      </Pressable>
    );
  }

  return (
    <View className={containerClassName}>
      {content.bvid ? (
        <Pressable className={coverClassName} onLongPress={openMenu} onPress={openVideo}>
          {coverContent}
        </Pressable>
      ) : (
        <View className={coverClassName}>{coverContent}</View>
      )}
      {description}
    </View>
  );
}

function LinkCard(props: {
  content: Exclude<DynamicContent, { kind: "video" | "images" | "text" }>;
}) {
  const { content } = props;
  // 专栏卡片的摘要已经在卡片上方作为动态正文展示，这里只保留标题和全文入口，
  // 同时用更宽的 16:9 缩略图，避免卡片又高又重复。
  const isArticle = content.kind === "article";
  const coverSize = isArticle ? getImagePixelDimensions(128, 72) : getImagePixelDimensions(96, 80);
  if (content.kind === "unavailable") {
    return (
      <View className="mb-3 rounded-lg bg-fill-raised p-3">
        <Text className={theme.text.muted}>{content.message}</Text>
      </View>
    );
  }
  return (
    <Pressable
      disabled={!content.url}
      onPress={() => content.url && void Linking.openURL(content.url)}
      className="mb-3 flex-row overflow-hidden rounded-lg bg-fill-raised p-2"
    >
      {content.cover ? (
        <Image
          source={{ uri: parseImgUrl(content.cover, coverSize) }}
          contentFit="cover"
          className={isArticle ? "mr-3 aspect-video w-32 rounded-md" : "mr-3 h-20 w-24 rounded-md"}
        />
      ) : null}
      <View className="min-w-0 flex-1 justify-center gap-1">
        {"label" in content && content.label ? (
          <Text className={`text-xs ${theme.secondary.text}`}>{content.label}</Text>
        ) : null}
        <Text className="text-sm font-semibold" numberOfLines={2}>
          {content.title}
        </Text>
        {!isArticle && content.description ? (
          <Text className={`text-xs ${theme.text.muted}`} numberOfLines={3}>
            {content.description}
          </Text>
        ) : null}
        {content.kind === "article" && content.hasMore ? (
          <Text className={`text-xs ${theme.primary.text}`}>查看全文</Text>
        ) : null}
      </View>
    </Pressable>
  );
}

export function DynamicMedia(props: {
  content: DynamicContent;
  author: DynamicAuthor;
  detail?: boolean;
  forward?: boolean;
}) {
  if (props.content.kind === "images") {
    return <DynamicImageGrid images={props.content.images} detail={props.detail} />;
  }
  if (props.content.kind === "video") {
    return (
      <VideoCard
        content={props.content}
        author={props.author}
        detail={props.detail}
        forward={props.forward}
      />
    );
  }
  if (props.content.kind === "text") {
    return null;
  }
  return <LinkCard content={props.content} />;
}
