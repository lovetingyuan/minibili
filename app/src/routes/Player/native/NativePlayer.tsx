import { type RouteProp, useIsFocused, useNavigation, useRoute } from "@react-navigation/native";
import { useEventListener } from "expo";
import * as KeepAwake from "expo-keep-awake";
import { useVideoPlayer, VideoView } from "expo-video";
import type { VideoPlayerStatus } from "expo-video";
import { Play } from "lucide-react-native";
import React from "react";
import {
  ActivityIndicator,
  Animated,
  AppState,
  Keyboard,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import { withUniwind } from "uniwind";

import { getDanmakuSegmentIndex, invalidateDanmakuSegment } from "@/api/danmaku";
import type { DanmakuItem } from "@/api/danmaku.types";
import { usePlayResumePosition } from "@/api/play-resume";
import { useVideoPlayUrl } from "@/api/play-url";
import type { VideoQuality } from "@/api/play-url.types";
import { DANMAKU_SEND_STYLE } from "@/api/send-danmaku";
import { useSendDanmaku } from "@/api/useSendDanmaku";
import { useVideoInfo } from "@/api/video-info";
import { ThemedIcon } from "@/components/ThemedIcon";
import { VideoBadge } from "@/components/VideoBadge";
import { formatBackgroundPlayDuration } from "@/constants/background-playback";
import { theme } from "@/constants/colors.tw";
import { isLoginRequiredError } from "@/features/bilibili-session/login-required";
import { showLoginRequiredAlert } from "@/features/bilibili-session/login-required-alert";
import { bilibiliSession } from "@/features/bilibili-session/session";
import {
  useBilibiliSessionActions,
  useBilibiliSessionState,
} from "@/features/bilibili-session/useBilibiliSession";
import {
  isTabletDevice,
  lockAppPortrait,
  setFullscreenOrientationOwner,
} from "@/hooks/useAppOrientation";
import { useAppStateChange } from "@/hooks/useAppState";
import { usePartPlayProgressRecorder } from "@/hooks/usePartPlayProgressRecorder";
import { usePlayHeartbeatReporter } from "@/hooks/usePlayHeartbeatReporter";
import { useStore } from "@/store";
import { usePartPlayProgressPosition } from "@/store/part-play-progress";
import type { RootStackParamList } from "@/types";
import { showToast } from "@/utils";
import { lockLandscapeOrientation, lockPortraitOrientation } from "@/utils/screen-orientation";

import DanmakuComposer from "./DanmakuComposer";
import DanmakuOverlay from "./DanmakuOverlay";
import type { PlaybackRate } from "./playback-rate";
import PlayerControls from "./PlayerControls";
import PlayerCover from "./PlayerCover";
import PlayerError from "./PlayerError";
import PlayerPoster from "./PlayerPoster";
import PlayerSeekHint from "./PlayerSeekHint";
import { type PlaybackMode, type PlayEndedEvent, willContinueAfterEnded } from "../playback-mode";
import { resolveVideoAccess } from "../video-access";
import type { VideoPreviewReason } from "../video-access.types";
import {
  createVideoSource,
  isSeekJump,
  PLAYER_FAST_RATE,
  PLAYER_HEIGHT_ANIMATION_MS,
  PLAYER_SEEK_HINT_HOLD_MS,
  type PlayerSwipeDirection,
  resolveInlinePlayerHeight,
  resolveLimitedEndedUi,
  resolvePlayerResumeDecision,
  resolvePlaybackFailover,
  resolvePreferredQuality,
  resolveSeekTargetMs,
  shouldAutoStartPlayback,
  shouldLoadVideoStream,
  shouldPausePlaybackOnNetworkChange,
  shouldShowResumeButton,
  shouldRestartPlayback,
} from "./player-helpers";
import { resolvePlayerSynchronization } from "./player-lifecycle";
import { useBackgroundPlaybackConfiguration } from "./useBackgroundPlaybackConfiguration";
import { usePlayerControlsVisibility } from "./usePlayerControlsVisibility";
import { usePlayerGestures } from "./usePlayerGestures";
import { usePlayerPausedUi } from "./usePlayerPausedUi";
import { usePlaybackResumeState } from "./usePlaybackResumeState";
import { usePlaybackLoadingTimeout } from "./usePlaybackLoadingTimeout";
import type { QualitySwitchSnapshot } from "./quality-switch.types";

// Animated.View 需要额外包一层才能识别 className
const StyledAnimatedView = withUniwind(Animated.View) as unknown as React.ComponentType<
  React.ComponentProps<typeof Animated.View> & { className?: string }
>;

type NativePlayerProps = {
  currentPage: number;
  onPlayEnded: (event: PlayEndedEvent) => void;
  /** 试看内容在播放器下方的视频信息区里的说明类型；其余情况上报 null */
  onPreviewReasonChange: (reason: VideoPreviewReason | null) => void;
  playbackMode: PlaybackMode;
  showAutoNext: boolean;
  onToggleAutoNext: () => void;
  onToggleLoop: () => void;
  fullscreen: boolean;
  onFullscreenChange: (fullscreen: boolean) => void;
  /** 非全屏时的播放器容器宽度（平板双栏时小于窗口宽度） */
  containerWidth?: number;
  /** 非全屏时的内联播放器最大高度 */
  maxInlineHeight?: number;
};

export default function NativePlayer(props: NativePlayerProps) {
  const {
    currentPage,
    onPlayEnded,
    onPreviewReasonChange,
    playbackMode,
    fullscreen,
    onFullscreenChange,
  } = props;
  const route = useRoute<RouteProp<RootStackParamList, "Play">>();
  const navigation = useNavigation();
  const isFocused = useIsFocused();
  const { width, height } = useWindowDimensions();
  const {
    imagesList,
    networkUsage,
    preferredVideoQuality,
    setPreferredVideoQuality,
    $autoPlayEnabled,
    $danmakuEnabled,
    $danmakuOpacity,
    set$danmakuEnabled,
    $backgroundPlayEnabled,
    set$backgroundPlayEnabled,
    $backgroundPlayDurationMinutes,
    set$backgroundPlayDurationMinutes,
  } = useStore();
  const { account, control: sessionControl } = useBilibiliSessionState();
  const { logout } = useBilibiliSessionActions();
  const { data } = useVideoInfo(route.params.bvid);
  const videoInfo = { ...route.params, ...data };
  // 视频信息到位前 cid 还是 0，播放地址请求根本不会发出，不能据此判定不可播放
  const videoInfoLoaded = Boolean(data);
  const pageInfo = videoInfo.pages?.[currentPage - 1];
  const pageCount = videoInfo.pages?.length ?? 1;
  const cid = pageInfo?.cid ?? videoInfo.cid ?? 0;
  const durationSeconds = pageInfo?.duration ?? videoInfo.duration ?? 0;
  // 会话未就绪或已失效时不展示发送弹幕入口，其余播放控件不受影响
  const danmakuAccount = account && bilibiliSession.isCurrentAccount(account) ? account : null;
  const danmakuVideo = videoInfo.aid ? { aid: String(videoInfo.aid), bvid: videoInfo.bvid } : null;
  const { send: sendDanmaku, isSending } = useSendDanmaku(danmakuAccount, danmakuVideo, cid);

  const isMeteredNetwork = networkUsage === "metered";
  // 未开播时跟随网络；开播后固定默认档，手动选择始终优先。
  const [qualityNetworkUsage, setQualityNetworkUsage] = React.useState(networkUsage);
  const [started, setStarted] = React.useState(false);
  // 原生播放器是否已经上报首帧；Android 上该事件可能早于首帧真正稳定显示
  const [firstFrameRendered, setFirstFrameRendered] = React.useState(false);
  // 封面只在首帧已上报且播放器 ready 后撤掉，撤掉后保持锁定，避免缓冲时重新出现
  const [posterDismissed, setPosterDismissed] = React.useState(false);
  // 播放是否真正开始过（收到过 playing=true），用于避免首帧渲染早于 playingChange 时续播按钮闪一下
  const [playbackStarted, setPlaybackStarted] = React.useState(false);
  // 播放结束并且不会自动继续（未开循环、也没有下一个分 P）时为 true，
  // 此时重新展示封面，控制条上的时间对齐总时长
  const [playbackEnded, setPlaybackEnded] = React.useState(false);
  // 试看片段 / 互动片段播完：展示受限说明浮层，不触发自动连播与循环
  const [limitedEnded, setLimitedEnded] = React.useState(false);
  const [isPlaying, setIsPlaying] = React.useState(false);
  const [playerStatus, setPlayerStatus] = React.useState<VideoPlayerStatus>("idle");
  const [playbackRate, setPlaybackRate] = React.useState<PlaybackRate>(1);
  const [muted, setMuted] = React.useState(false);
  const [fastRate, setFastRate] = React.useState(false);
  const [playerError, setPlayerError] = React.useState<string | null>(null);
  const [isRetrying, setIsRetrying] = React.useState(false);
  const [currentTimeMs, setCurrentTimeMs] = React.useState(0);
  // 弹幕从这一刻开始渲染，跳转、续播、开关弹幕时重新定位
  const [danmakuAnchorMs, setDanmakuAnchorMs] = React.useState(0);
  // 左右滑动调整进度时的目标进度与方向提示
  const [seekHint, setSeekHint] = React.useState<{
    targetMs: number;
    deltaSeconds: number;
  } | null>(null);
  // 竖屏视频下滑展开，高度由屏幕高度的 33% 切换到 70%
  const [portraitExpanded, setPortraitExpanded] = React.useState(false);
  // 弹幕输入条是否展开
  const [danmakuComposerOpen, setDanmakuComposerOpen] = React.useState(false);
  // 自己刚发送的弹幕，本地立即回显
  const [localDanmaku, setLocalDanmaku] = React.useState<DanmakuItem[]>([]);
  // 打开输入条前是否在播放，发送或取消后据此恢复
  const resumeAfterDanmakuRef = React.useRef(false);
  // 当前使用的播放地址（主地址 + 备用 CDN 镜像）与自动兜底的进度
  const [playbackAttempt, setPlaybackAttempt] = React.useState({
    index: 0,
    refreshCount: 0,
    token: 0,
  });
  const lastTimeRef = React.useRef(0);
  const nativePlayingRef = React.useRef(false);
  const pausedByImagesRef = React.useRef(false);
  // 左右滑动提示浮层的隐藏计时器
  const seekHintTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  // 已经处理过的失败尝试，避免同一轮重复触发兜底
  const handledAttemptTokenRef = React.useRef(-1);
  // 切换地址后需要恢复的播放进度（毫秒）
  const resumePositionMsRef = React.useRef(0);
  const qualitySwitchRef = React.useRef<QualitySwitchSnapshot | null>(null);
  const sourceShouldPlayRef = React.useRef(true);
  // 已经按 B站记录跳转过的分P，避免每次就绪都重复跳转
  const initialResumeHandledRef = React.useRef("");
  // App 在后台时不创建新的播放 service；需要自动播放或 CDN 兜底时等回到前台处理
  const pendingAutoplayRef = React.useRef(false);
  // 到时暂停跨播放源保留，避免回到前台后的地址兜底重新自动播放。
  const pausedByBackgroundTimeoutRef = React.useRef(false);
  const pendingPlaybackErrorRef = React.useRef<{ token: number; message: string } | null>(null);
  // 上一次的网络类型，只有"切到流量"这一次变化才需要暂停播放
  const previousNetworkUsageRef = React.useRef(networkUsage);

  // 真正处于暂停态：起播、seek、缓冲造成的短暂暂停不算，避免暂停态的 UI 闪一下
  const pausedUiVisible = usePlayerPausedUi(isPlaying, playerStatus === "loading");
  // 控件显隐跟随稳定的播放状态：播放真正开始前保持显示，之后缓冲也不会把控件弹回来
  const [controlsMenuOpen, setControlsMenuOpen] = React.useState(false);
  const controlsPlaying = playbackStarted && !pausedUiVisible && !controlsMenuOpen;
  const { controlsVisible, toggleControls, keepControlsVisible, hideControls } =
    usePlayerControlsVisibility(controlsPlaying);

  const qn = resolvePreferredQuality(
    started ? qualityNetworkUsage : networkUsage,
    preferredVideoQuality,
  );
  const {
    urls,
    quality,
    availableQualities,
    contentType,
    servedDurationMs,
    hasResult: playUrlHasResult,
    error: playUrlError,
    errorCode: playUrlErrorCode,
    retry,
  } = useVideoPlayUrl(
    videoInfo.bvid,
    cid,
    qn,
    Platform.OS === "android" ? "dash" : "mp4",
    `${sessionControl.generation}:${sessionControl.phase}:${account?.mid ?? "anonymous"}`,
  );
  const uri = urls[Math.min(playbackAttempt.index, urls.length - 1)];
  // 能不能完整播放以实际拿到的播放地址为准，view 的付费标记只用来解释原因
  const videoAccess = resolveVideoAccess({
    bvid: videoInfo.bvid,
    redirectUrl: videoInfo.redirectUrl ?? "",
    isUpowerExclusive: videoInfo.isUpowerExclusive ?? false,
    isSteinGate: videoInfo.interactive ?? false,
    payRights: videoInfo.payRights ?? { arcPay: 0, pay: 0, ugcPay: 0 },
    durationSeconds,
    servedDurationMs,
    hasPlayableUrl: urls.length > 0,
    errorCode: playUrlErrorCode,
    // 只要还有请求没有结果就先当作「还不知道」，避免请求期间闪一次加载失败
    isPending: !videoInfoLoaded || !playUrlHasResult,
  });
  const accessBlocked = videoAccess.kind === "blocked";
  // 受限原因已经明确时只在封面上说明，不再提供跳转或重试；
  // 只有「既不是付费也没有已知原因」的加载失败还留着重试
  const blockedNoticeOnly = accessBlocked && videoAccess.reason !== "unknown";
  const limitedAccess = videoAccess.kind === "limited" ? videoAccess : null;
  // 只有交互视频还在播放器里提示，试看内容改到视频信息区说明
  const interactiveAccess = limitedAccess?.notice ? limitedAccess : null;
  const limitedReason = limitedAccess?.reason ?? null;
  // 交互视频片段播完后的说明浮层
  const limitedNoticeVisible = Boolean(interactiveAccess) && limitedEnded;
  // 控制条按实际可播时长显示，避免 30 秒试看配 30 分钟进度条
  const playbackDurationMs =
    limitedAccess && limitedAccess.servedDurationMs > 0
      ? limitedAccess.servedDurationMs
      : durationSeconds * 1000;
  // 试看内容在视频信息区里的说明类型，交给播放页展示
  const previewReason = limitedAccess?.previewReason ?? null;
  // 后台播放的系统通知标题。取路由参数里的标题，保证渲染期稳定，避免重建播放器
  const notificationTitle = route.params.title || videoInfo.bvid;
  // 地址不是"拿到就挂"：source 非空会让原生播放器立刻开始拉流，
  // 因此非 WiFi 网络下必须等用户点击封面，在此之前播放器停在 idle，只展示封面
  const canLoadStream = shouldLoadVideoStream({ networkUsage, started });
  const source =
    canLoadStream && uri ? createVideoSource(uri, notificationTitle, contentType) : null;

  const player = useVideoPlayer(source, (instance) => {
    instance.audioMixingMode = "auto";
    instance.timeUpdateEventInterval = 0.25;
    instance.loop = playbackMode.loop;
    // Android 上 expo-video 默认把音调跟着倍速一起拉伸（iOS 默认保音调），
    // 这里对齐 B 站：倍速只改播放速度，音调保持不变
    instance.preservesPitch = true;
    instance.playbackRate = playbackRate;
    instance.muted = muted;
  });
  const reloadedAttemptRef = React.useRef({ player, token: playbackAttempt.token });

  const effectivePlaybackRate = fastRate ? PLAYER_FAST_RATE : playbackRate;

  // 替换播放地址或切换分 P 后仍保持用户选择的倍速；长按期间则使用临时 3×。
  React.useEffect(() => {
    player.playbackRate = effectivePlaybackRate;
  }, [effectivePlaybackRate, player]);

  // 本地按分P 记录的位置优先；当前分P 没有本地记录时再回退 B站记录。
  const liveLocalPlayResumePositionMs = usePartPlayProgressPosition(videoInfo.bvid, cid);
  const initialResumeKey = `${videoInfo.bvid}:${cid}`;
  const [restartHint, setRestartHint] = React.useState({
    key: initialResumeKey,
    pending: false,
    visible: false,
  });
  if (
    restartHint.key !== initialResumeKey ||
    (!isFocused && (restartHint.pending || restartHint.visible))
  ) {
    setRestartHint({ key: initialResumeKey, pending: false, visible: false });
  }
  // 同一个分 P 只在首次拿到本地进度时冻结一次，之后本地进度再变化也不再改写
  const localResumePositionMs = usePlaybackResumeState(
    initialResumeKey,
    liveLocalPlayResumePositionMs,
  );
  const serverPlayResumePositionMs = usePlayResumePosition(videoInfo.aid, cid);
  const playResumePositionMs = localResumePositionMs ?? serverPlayResumePositionMs;
  // 后台播放（Android 播放 service + 通知）的配置与定时，从播放器组件里抽成独立 hook。
  const { configure: configureBackgroundPlayback, backgroundPlayTimerSupported } =
    useBackgroundPlaybackConfiguration(player, playbackStarted);

  // 登录后按 B站网页播放器的方式上报播放进度，写入观看历史
  const { reportEnded, reportLeaving } = usePlayHeartbeatReporter({
    bvid: videoInfo.bvid,
    aid: videoInfo.aid,
    cid,
    page: currentPage,
    durationSeconds,
    quality: quality ?? qn,
    isFocused,
    isPlaying,
    currentTimeMs,
  });
  const { reportEnded: reportPartProgressEnded } = usePartPlayProgressRecorder({
    bvid: videoInfo.bvid,
    cid,
    currentTimeMs,
    durationMs: durationSeconds * 1000,
    isPlaying,
  });
  const activePlayerRef = React.useRef({ player, cid, page: currentPage, hasPlayed: false });
  const previousActivePlayer = activePlayerRef.current;
  activePlayerRef.current = {
    player,
    cid,
    page: currentPage,
    hasPlayed:
      previousActivePlayer.player === player &&
      previousActivePlayer.cid === cid &&
      previousActivePlayer.page === currentPage
        ? previousActivePlayer.hasPlayed
        : false,
  };
  // 在旧实例的 passive effect 释放之前，保存同一分 P 的刷新/登录态换源位置。
  React.useLayoutEffect(() => {
    if (
      previousActivePlayer.player === player ||
      previousActivePlayer.cid !== cid ||
      qualitySwitchRef.current
    ) {
      return;
    }
    const previous = previousActivePlayer.player;
    if (!previousActivePlayer.hasPlayed && previous.currentTime <= 0 && lastTimeRef.current <= 0) {
      return;
    }
    qualitySwitchRef.current = {
      key: initialResumeKey,
      positionMs:
        resumePositionMsRef.current ||
        Math.max(0, Math.round(previous.currentTime * 1000) || lastTimeRef.current),
      playing:
        started &&
        (previous.status === "readyToPlay" ? previous.playing : sourceShouldPlayRef.current),
    };
    sourceShouldPlayRef.current = qualitySwitchRef.current.playing;
  }, [player, cid]);
  const playEndGuardRef = React.useRef({ player, handled: false });
  const onPlayEndedRef = React.useRef(onPlayEnded);
  // 播放结束事件在订阅后触发，回调里需要读到最新的播放模式与分 P 数量
  const playbackModeRef = React.useRef(playbackMode);
  const pageCountRef = React.useRef(pageCount);
  // 播放结束回调里要判断当前是不是试看/互动片段，用 ref 读取避免重新订阅事件
  const limitedReasonRef = React.useRef<typeof limitedReason>(null);
  React.useEffect(() => {
    limitedReasonRef.current = limitedReason;
  }, [limitedReason]);
  // 试看类型上报给播放页，由播放器下方的视频信息区展示说明
  React.useEffect(() => {
    onPreviewReasonChange(previewReason);
  }, [onPreviewReasonChange, previewReason]);
  // 播放结束回调里要读最新的全屏状态与回调，订阅不能跟着全屏切换重建
  const exitFullscreenOnEndedRef = React.useRef(() => {});
  const reportHeartbeatEndedRef = React.useRef(reportEnded);
  const reportHeartbeatLeavingRef = React.useRef(() => {});
  const reportPartProgressEndedRef = React.useRef(reportPartProgressEnded);
  // 这些 ref 都只在异步事件和 effect 里读取，
  // 放在提交后统一同步最新实现，避免在渲染期写 ref
  React.useEffect(() => {
    onPlayEndedRef.current = onPlayEnded;
    playbackModeRef.current = playbackMode;
    pageCountRef.current = pageCount;
    exitFullscreenOnEndedRef.current = () => {
      if (fullscreen) {
        onFullscreenChange(false);
      }
    };
    reportHeartbeatEndedRef.current = reportEnded;
    reportHeartbeatLeavingRef.current = () => {
      let positionMs = lastTimeRef.current;
      try {
        const nativePositionMs = player.currentTime * 1000;
        if (Number.isFinite(nativePositionMs)) {
          positionMs = Math.max(0, Math.round(nativePositionMs));
        }
      } catch {
        // 原生实例已释放时退回最后一次记录的位置。
      }
      reportLeaving({ bvid: videoInfo.bvid, cid, currentTimeMs: positionMs });
    };
    reportPartProgressEndedRef.current = reportPartProgressEnded;
  });

  React.useEffect(() => {
    function handleLeaving() {
      reportHeartbeatLeavingRef.current();
    }
    const unsubscribeBeforeRemove = navigation.addListener("beforeRemove", handleLeaving);
    const unsubscribeBlur = navigation.addListener("blur", handleLeaving);
    return () => {
      unsubscribeBeforeRemove();
      unsubscribeBlur();
    };
  }, [navigation]);

  function updatePlayingState(playing: boolean, synchronizeKeepAwake = false) {
    const changed = nativePlayingRef.current !== playing;
    nativePlayingRef.current = playing;
    setIsPlaying(playing);
    if (playing) {
      if (AppState.currentState === "active" && player.playing) {
        pausedByBackgroundTimeoutRef.current = false;
      }
      if (activePlayerRef.current.player === player) {
        activePlayerRef.current.hasPlayed = true;
      }
      // 真正开始播放后，本分 P 不再接受任何迟到的“初始续播”位置。
      initialResumeHandledRef.current = initialResumeKey;
      setPlaybackStarted(true);
      if ((changed || synchronizeKeepAwake) && AppState.currentState === "active") {
        void KeepAwake.activateKeepAwakeAsync("PLAY").catch(() => undefined);
      }
      return;
    }
    if (changed || synchronizeKeepAwake) {
      void KeepAwake.deactivateKeepAwake("PLAY").catch(() => undefined);
    }
  }

  function synchronizePlayerFromNative(resetDanmaku: boolean) {
    const snapshot = resolvePlayerSynchronization(player, resetDanmaku);
    setPlayerStatus(snapshot.status);
    setCurrentTimeMs(snapshot.currentTimeMs);
    lastTimeRef.current = snapshot.currentTimeMs;
    if (snapshot.danmakuAnchorMs !== null) {
      // 后台期间的旧弹幕不补画，从当前媒体时间继续消费。
      setDanmakuAnchorMs(snapshot.danmakuAnchorMs);
    }
    updatePlayingState(snapshot.isPlaying, true);
  }

  /**
   * 播放器就绪后消费一次初始续播位置。已经开始播放或进度离开起点后，
   * 即使服务端结果或 15 秒本地落盘迟到，也不会再次 seek。
   */
  function applyPendingResumeIfReady() {
    const switching = qualitySwitchRef.current;
    if (switching?.key === initialResumeKey) {
      if (player.status !== "readyToPlay") {
        return;
      }
      qualitySwitchRef.current = null;
      sourceShouldPlayRef.current = switching.playing;
      initialResumeHandledRef.current = initialResumeKey;
      resumePositionMsRef.current = 0;
      applyResumePosition(switching.positionMs);
      if (!started || !switching.playing || !isFocused || pausedByBackgroundTimeoutRef.current) {
        player.pause();
      } else if (AppState.currentState === "active") {
        configureBackgroundPlayback();
        player.play();
      } else {
        pendingAutoplayRef.current = true;
      }
      return;
    }
    const decision = resolvePlayerResumeDecision({
      handled: initialResumeHandledRef.current === initialResumeKey,
      positionMs: playResumePositionMs,
      failoverPositionMs: resumePositionMsRef.current,
      currentTimeMs: Math.max(0, Math.round(player.currentTime * 1000) || lastTimeRef.current),
      ready: player.status === "readyToPlay",
      hasPlayed: activePlayerRef.current.hasPlayed,
    });
    if (decision.type === "wait") {
      return;
    }
    initialResumeHandledRef.current = initialResumeKey;
    if (decision.type === "apply") {
      if (decision.origin === "failover") {
        resumePositionMsRef.current = 0;
      }
      applyResumePosition(decision.positionMs);
      if (decision.origin === "initial") {
        setRestartHint({ key: initialResumeKey, pending: true, visible: false });
      }
    }
  }

  React.useEffect(() => {
    applyPendingResumeIfReady();
  }, [playResumePositionMs, cid, videoInfo.bvid, player]);

  useEventListener(player, "playingChange", ({ isPlaying: playing }) => {
    if (activePlayerRef.current.player !== player) {
      return;
    }
    updatePlayingState(playing);
  });

  useEventListener(player, "mutedChange", ({ muted: nextMuted }) => {
    if (activePlayerRef.current.player !== player) {
      return;
    }
    setMuted(nextMuted);
  });

  useEventListener(player, "timeUpdate", ({ currentTime }) => {
    if (
      activePlayerRef.current.player !== player ||
      qualitySwitchRef.current?.key === initialResumeKey
    ) {
      return;
    }
    const next = Math.max(0, Math.round(currentTime * 1000));
    if (
      playbackMode.loop &&
      next < lastTimeRef.current &&
      playEndGuardRef.current.player === player
    ) {
      playEndGuardRef.current.handled = false;
    }
    if (isSeekJump(lastTimeRef.current, next)) {
      setDanmakuAnchorMs(next);
    }
    lastTimeRef.current = next;
    setCurrentTimeMs(next);
    // 前后台切换时 playingChange 可能丢失；原生只读属性作为最终事实来源。
    updatePlayingState(player.playing);
  });

  function recoverFromPlaybackError(message: string) {
    if (handledAttemptTokenRef.current === playbackAttempt.token) {
      return;
    }
    handledAttemptTokenRef.current = playbackAttempt.token;
    const failover = resolvePlaybackFailover({
      index: playbackAttempt.index,
      total: urls.length,
      refreshCount: playbackAttempt.refreshCount,
    });
    if (failover.type === "give-up") {
      setPlayerError(message);
      return;
    }
    // 自动兜底时记住当前进度，等新地址就绪后接着播
    resumePositionMsRef.current =
      qualitySwitchRef.current?.positionMs ??
      (Math.round(player.currentTime * 1000) || lastTimeRef.current);
    if (activePlayerRef.current.hasPlayed || resumePositionMsRef.current > 0) {
      qualitySwitchRef.current ??= {
        key: initialResumeKey,
        positionMs: resumePositionMsRef.current,
        playing:
          started &&
          sourceShouldPlayRef.current &&
          !pausedByBackgroundTimeoutRef.current &&
          !danmakuComposerOpen &&
          imagesList.length === 0,
      };
    }
    if (__DEV__) {
      // oxlint-disable-next-line no-console
      console.log("playback failover", {
        action: failover.type,
        index: playbackAttempt.index,
        total: urls.length,
        refreshCount: playbackAttempt.refreshCount,
        uri: uri?.slice(0, 90),
      });
    }
    if (failover.type === "next-url") {
      setPlaybackAttempt((current) => ({
        index: failover.index,
        refreshCount: current.refreshCount,
        token: current.token + 1,
      }));
      return;
    }
    setPlaybackAttempt((current) => ({
      index: 0,
      refreshCount: failover.refreshCount,
      token: current.token + 1,
    }));
    void retry().catch(() => {
      setPlayerError(message);
    });
  }

  useEventListener(player, "statusChange", ({ status, error }) => {
    if (activePlayerRef.current.player !== player) {
      return;
    }
    setPlayerStatus(status);
    if (status === "readyToPlay") {
      setPlayerError(null);
      applyPendingResumeIfReady();
      return;
    }
    if (status !== "error") {
      return;
    }
    const message = error?.message ?? "视频播放失败";
    if (AppState.currentState !== "active") {
      pendingPlaybackErrorRef.current = { token: playbackAttempt.token, message };
      return;
    }
    recoverFromPlaybackError(message);
  });

  const appState = useAppStateChange((state) => {
    if (state !== "active") {
      if (!$backgroundPlayEnabled) {
        player.pause();
      }
      return;
    }

    // service 只能在前台创建；已在后台持续播放的同一播放器会复用现有 service。
    configureBackgroundPlayback(true);
    if (backgroundPlayTimerSupported && player.backgroundPlaybackTimedOut) {
      pausedByBackgroundTimeoutRef.current = true;
      pendingAutoplayRef.current = false;
      pausedByImagesRef.current = false;
      resumeAfterDanmakuRef.current = false;
    }
    synchronizePlayerFromNative(true);

    const pendingError = pendingPlaybackErrorRef.current;
    pendingPlaybackErrorRef.current = null;
    if (pendingError && pendingError.token === playbackAttempt.token && player.status === "error") {
      recoverFromPlaybackError(pendingError.message);
      return;
    }

    if (
      pendingAutoplayRef.current &&
      started &&
      uri &&
      isFocused &&
      AppState.currentState === "active"
    ) {
      pendingAutoplayRef.current = false;
      player.play();
    }
  });

  usePlaybackLoadingTimeout({
    player,
    enabled: Boolean(source) && isFocused && appState === "active" && !playerError,
    attemptToken: playbackAttempt.token,
    onTimeout: () => recoverFromPlaybackError("视频加载超时，请重试"),
  });

  React.useEffect(() => {
    if (!uri) {
      return;
    }
    const endedPlayer = player;
    const endedCid = cid;
    const endedPage = currentPage;
    playEndGuardRef.current = { player: endedPlayer, handled: false };
    const subscription = endedPlayer.addListener("playToEnd", () => {
      const active = activePlayerRef.current;
      if (
        qualitySwitchRef.current?.key === `${videoInfo.bvid}:${endedCid}` ||
        playEndGuardRef.current.player !== endedPlayer ||
        playEndGuardRef.current.handled ||
        active.player !== endedPlayer ||
        active.cid !== endedCid ||
        active.page !== endedPage ||
        !active.hasPlayed
      ) {
        return;
      }
      playEndGuardRef.current.handled = true;
      // 试看片段 / 互动片段播完：不按“播完”上报，避免把视频记成已看完，
      // 也不触发自动连播与循环
      if (limitedReasonRef.current) {
        const endedUi = resolveLimitedEndedUi(limitedReasonRef.current);
        updatePlayingState(false);
        setPortraitExpanded(false);
        // 交互视频片段看不完整，用浮层说明；试看片段按普通播放结束收尾，
        // 说明在播放器下方的视频信息区
        setPlaybackEnded(endedUi.ended);
        setLimitedEnded(endedUi.showNotice);
        exitFullscreenOnEndedRef.current();
        return;
      }
      // 部分设备播放结束后不会再派发 playingChange，这里主动收敛播放状态。
      reportHeartbeatEndedRef.current({ bvid: videoInfo.bvid, cid: endedCid });
      reportPartProgressEndedRef.current(videoInfo.bvid, endedCid);
      updatePlayingState(false);
      setPortraitExpanded(false);
      const continues = willContinueAfterEnded({
        mode: playbackModeRef.current,
        currentPage: endedPage,
        pageCount: pageCountRef.current,
      });
      // 循环或自动连播会继续播放，此时保持最后一帧；否则回到封面
      setPlaybackEnded(!continues);
      // 播放真正结束（不会继续播下一 P 或循环）时退出全屏，避免停在最后一帧的全屏画面
      if (!continues) {
        exitFullscreenOnEndedRef.current();
      }
      onPlayEndedRef.current({ cid: endedCid, page: endedPage });
    });
    return () => {
      subscription.remove();
    };
  }, [cid, currentPage, player, uri, videoInfo.bvid]);

  // 只有切分 P 才清空进度，切清晰度使用独立快照恢复。
  React.useEffect(() => {
    handledAttemptTokenRef.current = -1;
    pendingPlaybackErrorRef.current = null;
    resumePositionMsRef.current = 0;
    qualitySwitchRef.current = null;
    sourceShouldPlayRef.current = true;
    lastTimeRef.current = 0;
    setPortraitExpanded(false);
    setPlaybackAttempt((current) => ({ index: 0, refreshCount: 0, token: current.token + 1 }));
  }, [cid]);

  // 切分P时收起弹幕输入条并清空本地回显
  React.useEffect(() => {
    // 先清掉上一P 的运行时位置，避免新播放器尚未回报时间时把旧位置写到新 cid。
    setCurrentTimeMs(0);
    nativePlayingRef.current = false;
    setIsPlaying(false);
    setPlaybackStarted(false);
    setPlaybackEnded(false);
    setLimitedEnded(false);
    setDanmakuComposerOpen(false);
    setLocalDanmaku([]);
    setDanmakuAnchorMs(0);
  }, [cid]);

  // 进出全屏会改变屏幕方向与键盘状态，先收起输入条
  React.useEffect(() => {
    if (fullscreen) {
      setDanmakuComposerOpen(false);
    }
  }, [fullscreen]);

  // 播放地址变化后需要重新等待首帧，等待期间继续展示封面
  React.useEffect(() => {
    setFirstFrameRendered(false);
    setPosterDismissed(false);
    setPlaybackEnded(false);
    setLimitedEnded(false);
  }, [uri, playbackAttempt.token]);

  React.useEffect(() => {
    if (!firstFrameRendered || playerStatus !== "readyToPlay" || posterDismissed) {
      return;
    }

    // onFirstFrameRender 只表示原生侧提交过一帧，并不保证 TextureView 已完成合成。
    // 连续等待两个 UI 帧；若期间重新进入 loading，effect cleanup 会取消撤封面。
    let secondFrame: number | null = null;
    const firstFrame = requestAnimationFrame(() => {
      secondFrame = requestAnimationFrame(() => {
        setPosterDismissed(true);
      });
    });

    return () => {
      cancelAnimationFrame(firstFrame);
      if (secondFrame !== null) {
        cancelAnimationFrame(secondFrame);
      }
    };
  }, [firstFrameRendered, playerStatus, posterDismissed]);

  // 刷新后地址未变时实例不会重建，错误或超时的加载也需要补一次重载。
  React.useEffect(() => {
    const previous = reloadedAttemptRef.current;
    if (!source || (previous.token === playbackAttempt.token && previous.player === player)) {
      return;
    }
    if (AppState.currentState !== "active") {
      return;
    }
    reloadedAttemptRef.current = { player, token: playbackAttempt.token };
    if (previous.player === player && (player.status === "error" || player.status === "loading")) {
      void player.replaceAsync(source);
    }
  }, [playbackAttempt.token, player, source]);

  // 只有开启自动播放、确认在 WiFi 下且拿到地址后才自动开播，其余情况由用户点击封面。
  // 非 WiFi 网络下也不提前挂地址，避免未经点击就消耗流量。
  React.useEffect(() => {
    if (!shouldAutoStartPlayback(networkUsage, Boolean(uri), $autoPlayEnabled)) {
      return;
    }
    if (!started) {
      startPlayback();
    }
  }, [networkUsage, uri, $autoPlayEnabled]);

  // 切到流量时暂停播放，避免用户在不知情的情况下继续消耗移动流量
  React.useEffect(() => {
    const previousUsage = previousNetworkUsageRef.current;
    previousNetworkUsageRef.current = networkUsage;
    if (
      !shouldPausePlaybackOnNetworkChange(previousUsage, networkUsage) ||
      (!player.playing && !qualitySwitchRef.current?.playing)
    ) {
      return;
    }
    player.pause();
    sourceShouldPlayRef.current = false;
    if (qualitySwitchRef.current) {
      qualitySwitchRef.current.playing = false;
    }
    showToast("已切换到移动流量，播放已暂停");
  }, [networkUsage, player]);

  React.useEffect(() => {
    if (
      !started ||
      !uri ||
      !isFocused ||
      !sourceShouldPlayRef.current ||
      qualitySwitchRef.current
    ) {
      return;
    }
    if (AppState.currentState !== "active") {
      pendingAutoplayRef.current = true;
      return;
    }
    pendingAutoplayRef.current = false;
    const configuration = configureBackgroundPlayback();
    if (configuration === "deferred" || AppState.currentState !== "active") {
      pendingAutoplayRef.current = true;
      return;
    }
    if (pausedByBackgroundTimeoutRef.current) {
      return;
    }
    player.play();
  }, [started, uri, player, isFocused]);

  React.useEffect(() => {
    if (appState !== "active" || AppState.currentState !== "active") {
      return;
    }
    configureBackgroundPlayback();
  }, [appState, player, $backgroundPlayEnabled, playbackStarted]);

  React.useEffect(() => {
    player.loop = playbackMode.loop;
  }, [playbackMode.loop, player]);

  // 离开播放页暂停，回到页面后由用户手动继续
  React.useEffect(() => {
    if (!isFocused) {
      sourceShouldPlayRef.current = false;
      if (qualitySwitchRef.current) {
        qualitySwitchRef.current.playing = false;
      }
      pendingAutoplayRef.current = false;
      // 导航事件未触发时，仍在暂停前补报原生播放器的最新位置。
      reportHeartbeatLeavingRef.current();
      player.pause();
    }
  }, [isFocused, player]);

  // 查看图片时暂停，关闭图片后恢复
  React.useEffect(() => {
    if (imagesList.length > 0) {
      if (player.playing) {
        pausedByImagesRef.current = true;
        player.pause();
      }
      return;
    }
    if (pausedByImagesRef.current) {
      pausedByImagesRef.current = false;
      if (pausedByBackgroundTimeoutRef.current) {
        return;
      }
      if (AppState.currentState !== "active") {
        pendingAutoplayRef.current = true;
        return;
      }
      player.play();
    }
  }, [imagesList.length, player]);

  let videoWidth = pageInfo?.width ?? videoInfo.width;
  let videoHeight = pageInfo?.height ?? videoInfo.height;
  if (!pageInfo && videoInfo.rotate && videoWidth && videoHeight) {
    const swap = videoWidth;
    videoWidth = videoHeight;
    videoHeight = swap;
  }
  const isPortraitVideo = Boolean(videoWidth && videoHeight && videoHeight > videoWidth);
  const isLandscapeVideo = Boolean(videoWidth && videoHeight && videoWidth >= videoHeight);

  // 全屏期间接管方向控制权，退出全屏或离开播放页时恢复全局竖屏
  React.useEffect(() => {
    if (Platform.OS === "web") {
      return;
    }
    if (!fullscreen) {
      lockAppPortrait();
      return;
    }
    setFullscreenOrientationOwner(true);
    return () => {
      setFullscreenOrientationOwner(false);
      lockAppPortrait();
    };
  }, [fullscreen]);

  // 全屏时的方向按视频比例决定：横屏视频强制转成横向，竖屏视频与拿不到宽高的视频保持竖屏。
  // 平板端默认允许自由旋转，不强制锁方向，避免支架/分屏场景下画面突兀翻转。
  // 与上面的控制权 effect 分开，避免切换分 P 导致比例变化时先锁竖屏、再锁横向的闪动
  React.useEffect(() => {
    if (Platform.OS === "web" || !fullscreen || isTabletDevice()) {
      return;
    }
    if (isLandscapeVideo) {
      lockLandscapeOrientation();
      return;
    }
    lockPortraitOrientation();
  }, [fullscreen, isLandscapeVideo]);

  React.useEffect(() => {
    return () => {
      void KeepAwake.deactivateKeepAwake("PLAY").catch(() => undefined);
      if (seekHintTimerRef.current !== null) {
        clearTimeout(seekHintTimerRef.current);
      }
    };
  }, []);

  function handleSeek(timeMs: number) {
    setPlaybackEnded(false);
    setLimitedEnded(false);
    player.currentTime = timeMs / 1000;
    lastTimeRef.current = Math.round(timeMs);
    setCurrentTimeMs(Math.round(timeMs));
    setDanmakuAnchorMs(Math.round(timeMs));
  }

  /** 播放器就绪后跳到指定进度（毫秒），并同步控件与弹幕状态 */
  function applyResumePosition(positionMs: number) {
    player.currentTime = positionMs / 1000;
    lastTimeRef.current = positionMs;
    setCurrentTimeMs(positionMs);
    setDanmakuAnchorMs(positionMs);
  }

  function handleSingleTap() {
    toggleControls();
  }

  /**
   * 播放总时长（毫秒）：优先用播放器实际时长，拿不到时退回视频信息
   */
  function resolvePlaybackDurationMs() {
    const playerDurationMs = Math.round(player.duration * 1000);
    if (Number.isFinite(playerDurationMs) && playerDurationMs > 0) {
      return playerDurationMs;
    }
    return Math.round(durationSeconds * 1000);
  }

  function startPlayback() {
    sourceShouldPlayRef.current = true;
    if (qualitySwitchRef.current) {
      qualitySwitchRef.current.playing = true;
    }
    setQualityNetworkUsage(networkUsage);
    setStarted(true);
  }

  /** 点击继续播放时收起控件，已经播完则先回到开头。 */
  function resumePlayback() {
    sourceShouldPlayRef.current = true;
    pausedByBackgroundTimeoutRef.current = false;
    hideControls();
    if (
      shouldRestartPlayback({
        currentMs: Math.round(player.currentTime * 1000),
        durationMs: resolvePlaybackDurationMs(),
      })
    ) {
      if (playEndGuardRef.current.player === player) {
        playEndGuardRef.current.handled = false;
      }
      handleSeek(0);
    }
    player.play();
  }

  /**
   * 播放/暂停按钮：以播放器的实时状态判断，避免 React 状态滞后导致点击没反应
   */
  function handleTogglePlay() {
    if (player.playing) {
      sourceShouldPlayRef.current = false;
      player.pause();
      return;
    }
    resumePlayback();
  }

  /**
   * 打开弹幕输入条：暂停播放并记住原来的播放状态
   */
  function openDanmakuComposer() {
    resumeAfterDanmakuRef.current = player.playing;
    player.pause();
    keepControlsVisible();
    setDanmakuComposerOpen(true);
  }

  /**
   * 关闭输入条后恢复打开前的播放状态，避免用户手动再点一次播放
   */
  function resumeDanmakuPlayback() {
    if (!resumeAfterDanmakuRef.current || pausedByBackgroundTimeoutRef.current) {
      return;
    }
    resumeAfterDanmakuRef.current = false;
    player.play();
  }

  function closeDanmakuComposer() {
    setDanmakuComposerOpen(false);
    Keyboard.dismiss();
    resumeDanmakuPlayback();
  }

  function handleDanmakuLoginRequired(message?: string) {
    // 弹窗挂在当前播放页上，用户已经离开时不再提示
    if (!isFocused) {
      return;
    }
    showLoginRequiredAlert(message, { session: { account: danmakuAccount, logout } });
  }

  /**
   * 发送弹幕：成功后本地回显并恢复播放，失败保留输入内容并提示原因
   */
  async function submitDanmaku(text: string) {
    const progressMs = Math.round(player.currentTime * 1000);
    try {
      const sent = await sendDanmaku(text, progressMs);
      setLocalDanmaku((current) => [
        ...current,
        {
          progressMs: sent.progressMs,
          content: sent.text,
          color: Number(DANMAKU_SEND_STYLE.color),
          fontsize: Number(DANMAKU_SEND_STYLE.fontsize),
        },
      ]);
      // 分段缓存失效后，再次拉取该分段能拿到这条新弹幕
      invalidateDanmakuSegment(cid, getDanmakuSegmentIndex(sent.progressMs));
      setDanmakuComposerOpen(false);
      Keyboard.dismiss();
      resumeDanmakuPlayback();
      showToast("弹幕已发送");
      return true;
    } catch (error) {
      if (isLoginRequiredError(error)) {
        handleDanmakuLoginRequired(error instanceof Error ? error.message : undefined);
        return false;
      }
      showToast(error instanceof Error ? error.message : "弹幕发送失败，请稍后重试");
      return false;
    }
  }

  function clearSeekHint() {
    if (seekHintTimerRef.current !== null) {
      clearTimeout(seekHintTimerRef.current);
      seekHintTimerRef.current = null;
    }
    setSeekHint(null);
  }

  function resolveSeekTarget(deltaSeconds: number) {
    return resolveSeekTargetMs({
      currentMs: currentTimeMs,
      deltaMs: deltaSeconds * 1000,
      durationMs: durationSeconds * 1000,
    });
  }

  /**
   * 左右滑动过程中预览调整后的进度，滑动距离不足时收起提示
   */
  function handleSeekSwipePreview(deltaSeconds: number) {
    if (!started || showError || deltaSeconds === 0) {
      clearSeekHint();
      return;
    }
    setSeekHint({ targetMs: resolveSeekTarget(deltaSeconds), deltaSeconds });
  }

  /**
   * 左右滑动结束时调整进度，提示浮层短暂停留后收起
   */
  function handleSeekSwipeCommit(deltaSeconds: number) {
    if (!started || showError || deltaSeconds === 0) {
      return;
    }
    const targetMs = resolveSeekTarget(deltaSeconds);
    handleSeek(targetMs);
    setSeekHint({ targetMs, deltaSeconds });
    if (seekHintTimerRef.current !== null) {
      clearTimeout(seekHintTimerRef.current);
    }
    seekHintTimerRef.current = setTimeout(() => {
      seekHintTimerRef.current = null;
      setSeekHint(null);
    }, PLAYER_SEEK_HINT_HOLD_MS);
  }

  function handleLongPressStart() {
    player.playbackRate = PLAYER_FAST_RATE;
    setFastRate(true);
  }

  function handleLongPressEnd() {
    player.playbackRate = playbackRate;
    setFastRate(false);
  }

  function handlePlaybackRateChange(rate: PlaybackRate) {
    player.playbackRate = rate;
    setFastRate(false);
    setPlaybackRate(rate);
  }

  function applyQualityChange(nextQuality: VideoQuality) {
    if (!isFocused || !availableQualities.includes(nextQuality)) {
      return;
    }
    if (started && nextQuality !== quality) {
      const positionMs =
        qualitySwitchRef.current?.positionMs ??
        Math.max(0, Math.round(player.currentTime * 1000) || lastTimeRef.current);
      const playing =
        qualitySwitchRef.current?.playing ??
        (player.status === "readyToPlay" ? player.playing : sourceShouldPlayRef.current);
      qualitySwitchRef.current = { key: initialResumeKey, positionMs, playing };
      sourceShouldPlayRef.current = playing;
      pendingAutoplayRef.current = false;
      handledAttemptTokenRef.current = -1;
      pendingPlaybackErrorRef.current = null;
      player.pause();
      setPlayerError(null);
      setPlaybackAttempt((attempt) => ({ index: 0, refreshCount: 0, token: attempt.token + 1 }));
    }
    setPreferredVideoQuality(nextQuality);
    keepControlsVisible();
  }

  // 弹出菜单可能保留旧回调，选择时转发给当前已提交的播放器处理函数。
  const qualityChangeRef = React.useRef<typeof applyQualityChange | null>(null);
  React.useLayoutEffect(() => {
    qualityChangeRef.current = applyQualityChange;
    return () => {
      qualityChangeRef.current = null;
    };
  });

  function handleQualityChange(nextQuality: VideoQuality) {
    qualityChangeRef.current?.(nextQuality);
  }

  function handleToggleMute() {
    player.muted = !player.muted;
  }

  async function handleRetry() {
    pausedByBackgroundTimeoutRef.current = false;
    if (isRetrying) {
      return;
    }
    setIsRetrying(true);
    setPlayerError(null);
    resumePositionMsRef.current = 0;
    try {
      await retry();
      handledAttemptTokenRef.current = -1;
      // 重置兜底进度，地址没变时由重载逻辑兜底。
      setPlaybackAttempt((current) => ({ index: 0, refreshCount: 0, token: current.token + 1 }));
    } catch {
      // 重试失败保留错误态
    }
    setIsRetrying(false);
  }

  const gesture = usePlayerGestures({
    onSingleTap: handleSingleTap,
    onDoubleTap: () => {
      player.pause();
    },
    onLongPressStart: handleLongPressStart,
    onLongPressEnd: handleLongPressEnd,
    onVerticalSwipe: handleVerticalSwipe,
    onSeekSwipePreview: handleSeekSwipePreview,
    onSeekSwipeCommit: handleSeekSwipeCommit,
    onSeekSwipeCancel: clearSeekHint,
  });

  const effectiveWidth = fullscreen ? width : (props.containerWidth ?? width);
  const inlineHeight = resolveInlinePlayerHeight({
    screenWidth: effectiveWidth,
    screenHeight: height,
    videoWidth,
    videoHeight,
    expanded: portraitExpanded,
    maxHeight: props.maxInlineHeight,
  });
  const containerHeight = fullscreen ? height : inlineHeight;
  // 拿不到地址时如果已经判定出受限原因（会员/付费/充电），错误态换成对应的说明
  const hasError = Boolean(playerError) || (Boolean(playUrlError) && !uri) || accessBlocked;
  const showError = hasError || isRetrying;
  const restartHintCanShow =
    started &&
    posterDismissed &&
    playbackStarted &&
    isFocused &&
    appState === "active" &&
    !showError &&
    !playbackEnded &&
    !limitedEnded &&
    !danmakuComposerOpen;

  if (restartHint.key === initialResumeKey && restartHint.pending && restartHintCanShow) {
    setRestartHint({ key: initialResumeKey, pending: false, visible: true });
  }

  // 计时只跟随提示自身的显示状态，暂停、控件显隐和全屏切换都不会重置。
  React.useEffect(() => {
    if (!isFocused || !restartHint.visible) {
      return;
    }
    const timer = setTimeout(() => {
      setRestartHint({ key: initialResumeKey, pending: false, visible: false });
    }, 5000);
    return () => {
      clearTimeout(timer);
    };
  }, [initialResumeKey, isFocused, restartHint.visible]);

  /** 互动视频片段的主操作：跳回 B站 观看完整互动内容 */
  function openLimitedAction() {
    if (limitedAccess?.notice) {
      void Linking.openURL(limitedAccess.notice.action.url);
    }
  }

  /** 从头播放当前视频或试看片段，并同步控件与弹幕状态 */
  function restartPlayback() {
    setRestartHint({ key: initialResumeKey, pending: false, visible: false });
    pausedByBackgroundTimeoutRef.current = false;
    if (playEndGuardRef.current.player === player) {
      playEndGuardRef.current.handled = false;
    }
    handleSeek(0);
    player.play();
  }

  // 高度切换用动画过渡，全屏分支不使用该值
  const [inlineHeightAnim] = React.useState(() => new Animated.Value(inlineHeight));
  React.useEffect(() => {
    const animation = Animated.timing(inlineHeightAnim, {
      toValue: inlineHeight,
      duration: PLAYER_HEIGHT_ANIMATION_MS,
      useNativeDriver: false,
    });
    animation.start();
    return () => {
      animation.stop();
    };
  }, [inlineHeight, inlineHeightAnim]);

  /**
   * 竖屏视频下滑展开到屏幕高度的 70%，上滑收回；
   * 横屏视频、全屏、未开播以及错误态下不响应
   */
  function handleVerticalSwipe(direction: PlayerSwipeDirection) {
    if (!started || !isPortraitVideo || fullscreen || showError) {
      return;
    }
    setPortraitExpanded(direction === "down");
  }

  return (
    <StyledAnimatedView
      renderToHardwareTextureAndroid
      className="relative w-full shrink-0 overflow-hidden bg-media-background"
      style={
        fullscreen
          ? { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, zIndex: 20 }
          : { height: inlineHeightAnim }
      }
    >
      <VideoView
        player={player}
        style={StyleSheet.absoluteFill}
        nativeControls={false}
        contentFit="contain"
        surfaceType="textureView"
        allowsPictureInPicture={false}
        onFirstFrameRender={() => {
          setFirstFrameRendered(true);
        }}
      />
      {/* 首帧渲染前用封面兜底；播放结束后重新展示封面，此时不再叠加载入提示 */}
      {!posterDismissed || playbackEnded ? (
        <PlayerPoster
          cover={videoInfo.cover}
          containerWidth={effectiveWidth}
          loading={started && !showError && !playbackEnded}
        />
      ) : null}
      {started && !playbackEnded ? (
        <DanmakuOverlay
          cid={cid}
          enabled={$danmakuEnabled}
          opacity={$danmakuOpacity}
          isPlaying={isPlaying}
          currentTimeMs={currentTimeMs}
          durationMs={playbackDurationMs}
          anchorTimeMs={danmakuAnchorMs}
          playbackRate={effectivePlaybackRate}
          width={effectiveWidth}
          height={containerHeight}
          fontSize={fullscreen || effectiveWidth >= 600 ? 18 : 15}
          localItems={localDanmaku}
        />
      ) : null}
      <GestureDetector gesture={gesture}>
        <View style={StyleSheet.absoluteFill} />
      </GestureDetector>
      <View pointerEvents="none" className="absolute left-3 top-3 items-start gap-2">
        {started &&
        posterDismissed &&
        playerStatus === "loading" &&
        !showError &&
        !playbackEnded &&
        !limitedNoticeVisible ? (
          <View
            className={`h-7 w-7 items-center justify-center rounded-full ${theme.mediaBadge.bg}`}
          >
            <ActivityIndicator
              accessibilityLabel="视频缓冲中"
              size="small"
              colorClassName={theme.mediaBadge.accent}
            />
          </View>
        ) : null}
        {interactiveAccess ? (
          <VideoBadge
            label={interactiveAccess.badge.label}
            tone={interactiveAccess.badge.tone}
            variant="overlay"
          />
        ) : null}
        {fastRate ? (
          <View className="rounded bg-media-background/60 px-2 py-1">
            <Text className="text-xs font-bold text-media-content">{`${PLAYER_FAST_RATE}x`}</Text>
          </View>
        ) : null}
      </View>
      {seekHint ? (
        <PlayerSeekHint targetMs={seekHint.targetMs} deltaSeconds={seekHint.deltaSeconds} />
      ) : null}
      {restartHint.visible && restartHint.key === initialResumeKey && restartHintCanShow ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="从头播放"
          hitSlop={8}
          className={`absolute bottom-12 left-3 rounded px-3 py-2 ${theme.mediaBadge.bg}`}
          onPress={restartPlayback}
        >
          <Text className={`text-xs font-medium ${theme.secondary.text}`}>从头播放</Text>
        </Pressable>
      ) : null}
      {/* 画面可见（首帧已渲染，或播放结束后重新展示的封面）时才显示按钮 */}
      {shouldShowResumeButton({
        started,
        videoVisible: posterDismissed || playbackEnded,
        playbackStarted,
        paused: pausedUiVisible,
        controlsVisible,
        hasError: hasError || limitedNoticeVisible,
        overlayVisible: seekHint !== null || danmakuComposerOpen,
      }) ? (
        <View pointerEvents="box-none" className="absolute inset-0 items-center justify-center">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={playbackEnded ? "重新播放" : "继续播放"}
            hitSlop={12}
            className="h-14 w-14 items-center justify-center rounded-full bg-media-background/40"
            onPress={resumePlayback}
          >
            <ThemedIcon icon={Play} size={34} colorClassName="text-media-content" filled />
          </Pressable>
        </View>
      ) : null}
      {started ? (
        <PlayerControls
          quality={quality}
          availableQualities={availableQualities}
          onQualityChange={handleQualityChange}
          onMenuOpenChange={setControlsMenuOpen}
          paused={pausedUiVisible}
          ended={playbackEnded}
          currentTimeMs={currentTimeMs}
          durationMs={playbackDurationMs}
          playbackRate={playbackRate}
          muted={muted}
          danmakuEnabled={$danmakuEnabled}
          canSendDanmaku={Boolean(danmakuAccount)}
          backgroundPlayEnabled={$backgroundPlayEnabled}
          backgroundPlayDurationMinutes={
            backgroundPlayTimerSupported ? $backgroundPlayDurationMinutes : 0
          }
          loopEnabled={playbackMode.loop}
          autoNextEnabled={playbackMode.autoNext}
          showAutoNext={props.showAutoNext}
          fullscreen={fullscreen}
          visible={controlsVisible}
          onTogglePlay={handleTogglePlay}
          onToggleMute={handleToggleMute}
          onPlaybackRateChange={handlePlaybackRateChange}
          onToggleDanmaku={() => {
            set$danmakuEnabled(!$danmakuEnabled);
            setDanmakuAnchorMs(currentTimeMs);
          }}
          onSendDanmaku={openDanmakuComposer}
          onBackgroundPlaySelect={(selection) => {
            if (selection !== null && selection > 0 && !backgroundPlayTimerSupported) {
              showToast("请更新应用以使用定时后台播放");
              return;
            }
            if (selection === null) {
              if (backgroundPlayTimerSupported) {
                player.backgroundPlaybackTimeout = 0;
              }
              set$backgroundPlayEnabled(false);
              showToast("后台播放已关闭");
              return;
            }
            if (backgroundPlayTimerSupported) {
              player.backgroundPlaybackTimeout = selection * 60;
            }
            set$backgroundPlayDurationMinutes(selection);
            set$backgroundPlayEnabled(true);
            showToast(`后台播放：${formatBackgroundPlayDuration(selection)}`);
          }}
          onToggleLoop={props.onToggleLoop}
          onToggleAutoNext={props.onToggleAutoNext}
          onToggleFullscreen={() => {
            keepControlsVisible();
            onFullscreenChange(!fullscreen);
          }}
          onSeek={handleSeek}
          onInteraction={keepControlsVisible}
        />
      ) : (
        <PlayerCover
          duration={videoInfo.duration}
          isMetered={isMeteredNetwork}
          quality={quality}
          availableQualities={availableQualities}
          badgeLabel={interactiveAccess?.badge.label}
          badgeTone={interactiveAccess?.badge.tone}
          onQualityChange={handleQualityChange}
          onStart={() => {
            if (isMeteredNetwork) {
              showToast("正在使用移动流量播放");
            }
            startPlayback();
          }}
        />
      )}
      {showError ? (
        <PlayerError
          retrying={isRetrying}
          title={accessBlocked ? videoAccess.notice.title : undefined}
          description={accessBlocked ? videoAccess.notice.message : undefined}
          showRetry={!blockedNoticeOnly}
          onRetry={() => {
            void handleRetry();
          }}
        />
      ) : null}
      {limitedNoticeVisible && !showError && limitedAccess?.notice ? (
        <PlayerError
          retrying={false}
          title={limitedAccess.notice.title}
          description={limitedAccess.notice.message}
          actionLabel={limitedAccess.notice.action.label}
          onAction={openLimitedAction}
          retryLabel={limitedAccess.notice.replayLabel}
          onRetry={restartPlayback}
        />
      ) : null}
      {danmakuComposerOpen ? (
        <DanmakuComposer
          pending={isSending}
          onSubmit={submitDanmaku}
          onClose={closeDanmakuComposer}
        />
      ) : null}
    </StyledAnimatedView>
  );
}
