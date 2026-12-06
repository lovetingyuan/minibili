import type React from "react";

export type CommentListHeaderRenderProps = {
  openComposer: () => void;
};

export type CommentListProps = {
  children?: React.ReactNode | ((props: CommentListHeaderRenderProps) => React.ReactNode);
  commentId: string | number;
  commentCount?: number;
  commentType: number;
  sourceUrl: string;
  refreshing?: boolean;
  onRefresh?: () => void | Promise<void>;
  dividerRight?: React.ReactNode;
  /** 递增该令牌可从外部触发打开评论输入框（用于平板双栏详情页） */
  composerRequestToken?: number;
  /** 宽屏单栏模式下的内容最大宽度（居中显示） */
  contentMaxWidth?: number;
};
