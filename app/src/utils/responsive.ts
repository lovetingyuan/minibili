import type { LayoutSizeClass, ResponsiveLayout } from "./responsive.types";

/** 平板布局阈值（dp），对齐 Android sw600dp 与 Material 3 Medium 断点 */
export const TABLET_MIN_WIDTH = 600;

/** 宽屏 / 双栏布局阈值（dp），对齐 Material 3 Expanded 断点 */
export const EXPANDED_MIN_WIDTH = 840;

/** 平板左侧导航栏基础宽度（dp） */
export const SIDE_TAB_BAR_WIDTH = 80;

/** 单栏阅读内容（动态流、动态详情、设置等）在宽屏下的最大宽度（dp） */
export const READING_MAX_WIDTH = 720;

/** 底部弹窗（回复、分P列表）在宽屏下的最大宽度（dp） */
export const SHEET_MAX_WIDTH = 640;

const SPLIT_COMMENT_MIN_WIDTH = 340;
const SPLIT_COMMENT_MAX_WIDTH = 440;
const SPLIT_COMMENT_RATIO = 0.36;

/**
 * 判断物理屏幕是否属于平板尺寸（用于方向策略，不随分屏窗口变窄而改判）
 */
export function isTabletScreen(screenWidth: number, screenHeight: number, isPad = false): boolean {
  return isPad || Math.min(screenWidth, screenHeight) >= TABLET_MIN_WIDTH;
}

export function resolveLayoutSizeClass(width: number): LayoutSizeClass {
  if (width >= EXPANDED_MIN_WIDTH) {
    return "expanded";
  }
  if (width >= TABLET_MIN_WIDTH) {
    return "medium";
  }
  return "compact";
}

export function resolveResponsiveLayout(
  width: number,
  height: number,
  leftInset = 0,
): ResponsiveLayout {
  const isLandscape = width > height;
  const sizeClass = resolveLayoutSizeClass(width);
  const isTabletLayout = width >= TABLET_MIN_WIDTH;
  const isExpanded = width >= EXPANDED_MIN_WIDTH;
  const useSideTabBar = isTabletLayout;
  const sideTabBarWidth = useSideTabBar ? SIDE_TAB_BAR_WIDTH + leftInset : 0;
  const tabContentWidth = Math.max(0, width - sideTabBarWidth);
  const useSplitDetailLayout = isExpanded && isLandscape;
  const splitCommentWidth = useSplitDetailLayout
    ? Math.min(
        SPLIT_COMMENT_MAX_WIDTH,
        Math.max(SPLIT_COMMENT_MIN_WIDTH, Math.round(width * SPLIT_COMMENT_RATIO)),
      )
    : width;

  return {
    width,
    height,
    isLandscape,
    sizeClass,
    isTabletLayout,
    isExpanded,
    useSideTabBar,
    sideTabBarWidth,
    tabContentWidth,
    useSplitDetailLayout,
    splitCommentWidth,
  };
}

/**
 * 热门 / 排行榜视频网格列数：手机保持 2 列，平板随可用宽度增加到 3~5 列
 */
export function resolveVideoGridColumns(contentWidth: number): number {
  if (contentWidth >= 1200) {
    return 5;
  }
  if (contentWidth >= 900) {
    return 4;
  }
  if (contentWidth >= TABLET_MIN_WIDTH) {
    return 3;
  }
  return 2;
}

/**
 * 横向卡片列表（收藏、历史、稍后再看、搜索视频/UP）列数
 */
export function resolveVideoListColumns(contentWidth: number): number {
  if (contentWidth >= 1160) {
    return 3;
  }
  if (contentWidth >= 720) {
    return 2;
  }
  return 1;
}

/**
 * 关注 UP 头像网格列数
 */
export function resolveFollowGridColumns(contentWidth: number): number {
  const cellWidth = contentWidth >= TABLET_MIN_WIDTH ? 100 : 90;
  return Math.max(1, Math.floor(contentWidth / cellWidth));
}

/**
 * 宽屏下底部弹层居中所需的左右留白（dp）
 */
export function resolveSheetHorizontalMargin(windowWidth: number): number {
  if (windowWidth <= SHEET_MAX_WIDTH) {
    return 0;
  }
  return Math.round((windowWidth - SHEET_MAX_WIDTH) / 2);
}
