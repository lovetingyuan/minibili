export type LayoutSizeClass = "compact" | "medium" | "expanded";

export type ResponsiveLayout = {
  /** 当前窗口宽度（dp） */
  width: number;
  /** 当前窗口高度（dp） */
  height: number;
  /** 是否处于横屏（宽 > 高） */
  isLandscape: boolean;
  /** 响应式宽度档位：compact(<600) / medium(600~839) / expanded(>=840) */
  sizeClass: LayoutSizeClass;
  /** 是否启用平板布局（medium 或 expanded） */
  isTabletLayout: boolean;
  /** 是否启用宽屏布局（expanded，>=840dp） */
  isExpanded: boolean;
  /** 主 Tab 栏是否切为左侧导航栏 */
  useSideTabBar: boolean;
  /** 左侧导航栏宽度（含左侧安全区，未启用时为 0） */
  sideTabBarWidth: number;
  /** 主 Tab 内容区可用宽度（已扣除左侧导航栏） */
  tabContentWidth: number;
  /** 播放页 / 动态详情页是否启用左右双栏布局（横屏且宽 >= 840dp） */
  useSplitDetailLayout: boolean;
  /** 双栏布局下的右侧评论栏宽度 */
  splitCommentWidth: number;
};
