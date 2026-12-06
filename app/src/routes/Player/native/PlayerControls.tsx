import { ThemedIcon } from "@/components/ThemedIcon";
import { theme } from "@/constants/colors.tw";
import useResolvedColor from "@/hooks/useResolvedColor";
import { Maximize, Minimize, Pause, Play } from "lucide-react-native";
import type { LucideIcon } from "lucide-react-native";
import React from "react";
import { Animated, Pressable, Text, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { withUniwind } from "uniwind";

import { formatPlaybackTime, resolvePlaybackDisplayMs } from "./player-helpers";
import type { PlayerControlsProps, PlayerControlsMenu } from "./player-controls.types";
import PlayerTopActions from "./PlayerTopActions";

/**
 * 控件显示/隐藏的淡入淡出时长
 */
const CONTROLS_FADE_DURATION_MS = 200;

// Animated.View 需要额外包一层才能识别 className
const StyledAnimatedView = withUniwind(Animated.View) as unknown as React.ComponentType<
  React.ComponentProps<typeof Animated.View> & { className?: string }
>;

function ControlButton(props: {
  icon: LucideIcon;
  label: string;
  color?: string;
  size: number;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.label}
      hitSlop={10}
      className="px-1 py-1"
      onPress={props.onPress}
    >
      <ThemedIcon icon={props.icon} size={props.size} color={props.color} />
    </Pressable>
  );
}

/**
 * 使用单个汉字代替图标，字形大小与同尺寸图标保持一致
 */
function CharacterButton(props: {
  character: string;
  label: string;
  color?: string;
  size: number;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.label}
      hitSlop={10}
      className="px-1 py-1"
      onPress={props.onPress}
    >
      <Text
        className="text-center font-medium"
        style={{ color: props.color, fontSize: props.size, lineHeight: props.size + 2 }}
      >
        {props.character}
      </Text>
    </Pressable>
  );
}

export default function PlayerControls(props: PlayerControlsProps) {
  const { paused, danmakuEnabled, fullscreen, visible } = props;
  const accentColor = useResolvedColor(theme.secondary.onDark);
  const contentColor = useResolvedColor(theme.media.content);
  const insets = useSafeAreaInsets();
  const [trackWidth, setTrackWidth] = React.useState(0);
  const [scrubMs, setScrubMs] = React.useState<number | null>(null);
  const [activeMenu, setActiveMenu] = React.useState<PlayerControlsMenu>(null);
  React.useEffect(() => {
    props.onMenuOpenChange(activeMenu !== null);
    return () => props.onMenuOpenChange(false);
  }, [activeMenu, props.onMenuOpenChange]);
  const scrubRef = React.useRef<number | null>(null);
  const [opacity] = React.useState(() => new Animated.Value(visible ? 1 : 0));

  const durationMs = Math.max(1, props.durationMs);
  const displayMs = resolvePlaybackDisplayMs({
    currentMs: props.currentTimeMs,
    durationMs,
    ended: props.ended,
    scrubMs,
  });
  const progress = Math.min(1, Math.max(0, displayMs / durationMs));

  React.useEffect(() => {
    const animation = Animated.timing(opacity, {
      toValue: visible ? 1 : 0,
      duration: CONTROLS_FADE_DURATION_MS,
      useNativeDriver: true,
    });
    animation.start();
    return () => {
      animation.stop();
    };
  }, [opacity, visible]);

  React.useEffect(() => {
    if (!visible) {
      setActiveMenu(null);
    }
  }, [visible]);

  // 拖动过程会不断重渲染，手势只创建一次，参数从 ref 读取
  const scrubParamsRef = React.useRef({
    trackWidth,
    durationMs,
    onSeek: props.onSeek,
    onInteraction: props.onInteraction,
  });
  React.useEffect(() => {
    scrubParamsRef.current = {
      trackWidth,
      durationMs,
      onSeek: props.onSeek,
      onInteraction: props.onInteraction,
    };
  });

  const [scrubGesture] = React.useState(() => {
    function update(x: number) {
      const params = scrubParamsRef.current;
      if (params.trackWidth <= 0) {
        return;
      }
      const value = Math.min(1, Math.max(0, x / params.trackWidth)) * params.durationMs;
      scrubRef.current = value;
      setScrubMs(value);
    }

    return Gesture.Pan()
      .runOnJS(true)
      .minDistance(0)
      .onBegin((event) => {
        scrubParamsRef.current.onInteraction();
        update(event.x);
      })
      .onUpdate((event) => {
        update(event.x);
      })
      .onFinalize(() => {
        const value = scrubRef.current;
        scrubRef.current = null;
        setScrubMs(null);
        if (value !== null) {
          scrubParamsRef.current.onSeek(value);
          scrubParamsRef.current.onInteraction();
        }
      });
  });

  function press(action: () => void) {
    props.onInteraction();
    action();
  }

  return (
    <>
      {/* 右上角：后台播放开关与发送弹幕，与底部控件同步显隐；全屏时避让状态栏、刘海与左右安全区 */}
      <StyledAnimatedView
        className="absolute left-0 right-0 top-0 flex-row justify-end"
        style={{
          opacity,
          paddingTop: fullscreen ? Math.max(insets.top, 8) : 8,
          paddingLeft: fullscreen ? Math.max(insets.left, 12) : 12,
          paddingRight: fullscreen ? Math.max(insets.right, 12) : 12,
        }}
        pointerEvents={visible ? "box-none" : "none"}
        accessibilityElementsHidden={!visible}
        importantForAccessibility={visible ? "auto" : "no-hide-descendants"}
      >
        <PlayerTopActions
          qualityMenu={{
            quality: props.quality,
            availableQualities: props.availableQualities,
            opened: activeMenu === "quality",
            onToggle: () => {
              props.onInteraction();
              setActiveMenu((menu) => (menu === "quality" ? null : "quality"));
            },
            onClose: () => setActiveMenu((menu) => (menu === "quality" ? null : menu)),
            onSelect: (quality) => {
              setActiveMenu(null);
              press(() => props.onQualityChange(quality));
            },
          }}
          muted={props.muted}
          playbackRate={props.playbackRate}
          playbackRateMenuOpen={activeMenu === "playback-rate"}
          loopEnabled={props.loopEnabled}
          autoNextEnabled={props.autoNextEnabled}
          showAutoNext={props.showAutoNext}
          backgroundPlayEnabled={props.backgroundPlayEnabled}
          backgroundPlayDurationMinutes={props.backgroundPlayDurationMinutes}
          backgroundPlayMenuOpen={activeMenu === "background-play"}
          canSendDanmaku={props.canSendDanmaku}
          onTogglePlaybackRateMenu={() => {
            props.onInteraction();
            setActiveMenu((menu) => (menu === "playback-rate" ? null : "playback-rate"));
          }}
          onClosePlaybackRateMenu={() => {
            setActiveMenu((menu) => (menu === "playback-rate" ? null : menu));
          }}
          onPlaybackRateChange={(rate) => {
            setActiveMenu(null);
            press(() => {
              props.onPlaybackRateChange(rate);
            });
          }}
          onToggleBackgroundPlayMenu={() => {
            props.onInteraction();
            setActiveMenu((menu) => (menu === "background-play" ? null : "background-play"));
          }}
          onCloseBackgroundPlayMenu={() => {
            setActiveMenu((menu) => (menu === "background-play" ? null : menu));
          }}
          onBackgroundPlaySelect={(selection) => {
            setActiveMenu(null);
            press(() => props.onBackgroundPlaySelect(selection));
          }}
          onToggleLoop={() => {
            press(props.onToggleLoop);
          }}
          onToggleMute={() => {
            press(props.onToggleMute);
          }}
          onToggleAutoNext={() => {
            press(props.onToggleAutoNext);
          }}
          onSendDanmaku={() => {
            press(props.onSendDanmaku);
          }}
        />
      </StyledAnimatedView>
      <StyledAnimatedView
        className="absolute bottom-0 left-0 right-0 bg-media-background/40 pt-1"
        style={{
          opacity,
          paddingBottom: fullscreen ? Math.max(insets.bottom, 4) : 4,
          paddingLeft: fullscreen ? Math.max(insets.left, 12) : 12,
          paddingRight: fullscreen ? Math.max(insets.right, 12) : 12,
        }}
        pointerEvents={visible ? "auto" : "none"}
        accessibilityElementsHidden={!visible}
        importantForAccessibility={visible ? "auto" : "no-hide-descendants"}
      >
        <View className="flex-row items-center gap-2">
          <ControlButton
            icon={paused ? Play : Pause}
            label={paused ? "播放" : "暂停"}
            size={26}
            color={contentColor}
            onPress={() => {
              press(props.onTogglePlay);
            }}
          />
          <GestureDetector gesture={scrubGesture}>
            <View
              className="h-7 flex-1 justify-center"
              onLayout={(event) => {
                setTrackWidth(event.nativeEvent.layout.width);
              }}
            >
              <View className="h-[3px] w-full rounded bg-media-content/30">
                <View
                  className={`h-[3px] rounded ${theme.secondary.bg}`}
                  style={{ width: `${progress * 100}%` }}
                />
              </View>
              <View
                pointerEvents="none"
                className={`absolute -left-[3px] top-[11px] h-[6px] w-[6px] rounded-full ${theme.secondary.bg}`}
              />
              <View
                pointerEvents="none"
                className={`absolute -right-[3px] top-[11px] h-[6px] w-[6px] rounded-full ${theme.secondary.bg}`}
              />
              <View
                className={`absolute top-2 h-3 w-3 rounded-full ${theme.secondary.bg}`}
                style={{ left: Math.max(0, progress * trackWidth - 6) }}
              />
            </View>
          </GestureDetector>
          <Text
            className="min-w-[84px] text-center text-xs tabular-nums text-media-content"
            numberOfLines={1}
          >
            {`${formatPlaybackTime(displayMs / 1000)}/${formatPlaybackTime(durationMs / 1000)}`}
          </Text>
          <CharacterButton
            character="弹"
            label={danmakuEnabled ? "关闭弹幕" : "打开弹幕"}
            size={14}
            color={danmakuEnabled ? accentColor : contentColor}
            onPress={() => {
              press(props.onToggleDanmaku);
            }}
          />
          <ControlButton
            icon={fullscreen ? Minimize : Maximize}
            label={fullscreen ? "退出全屏" : "全屏"}
            size={24}
            color={contentColor}
            onPress={() => {
              press(props.onToggleFullscreen);
            }}
          />
        </View>
      </StyledAnimatedView>
    </>
  );
}
