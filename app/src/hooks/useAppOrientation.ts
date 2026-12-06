import React from "react";
import { AppState, Dimensions, Platform } from "react-native";

import { isTabletScreen } from "../utils/responsive";
import { lockPortraitOrientation, unlockOrientation } from "../utils/screen-orientation";

let fullscreenOwner = false;

/**
 * 判断当前设备是否属于平板（或展开态折叠屏）。
 * 平板端不锁定竖屏，允许横竖屏自由旋转。
 */
export function isTabletDevice() {
  if (Platform.OS === "web") {
    return false;
  }
  const { width, height } = Dimensions.get("screen");
  const isPad = Platform.OS === "ios" && Platform.isPad;
  return isTabletScreen(width, height, isPad);
}

/**
 * 播放器进入/退出全屏时抢占方向控制权，避免回到前台时被重新锁成竖屏
 */
export function setFullscreenOrientationOwner(owned: boolean) {
  fullscreenOwner = owned;
}

/**
 * 恢复应用默认方向策略：
 * - 手机端保持竖屏（播放器全屏时再临时切换）
 * - 平板端保持解锁，支持横竖屏自由旋转
 */
export function lockAppPortrait() {
  if (Platform.OS === "web" || fullscreenOwner) {
    return;
  }
  if (isTabletDevice()) {
    unlockOrientation();
    return;
  }
  lockPortraitOrientation();
}

export default function useAppOrientation() {
  React.useEffect(() => {
    lockAppPortrait();
    const appStateSubscription = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        lockAppPortrait();
      }
    });
    // 折叠屏在展开/折叠时屏幕尺寸会变化，同步更新默认方向策略
    const dimensionsSubscription = Dimensions.addEventListener("change", () => {
      lockAppPortrait();
    });
    return () => {
      appStateSubscription.remove();
      dimensionsSubscription.remove();
    };
  }, []);
}
