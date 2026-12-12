import type { SpaceSearchTabKey } from "@/api/space-search.types";
import type { SpaceTabKey } from "@/routes/Dynamic/SpaceTabs.types";
import type { PlayerMode } from "@/routes/Player/player-mode";

export type SentryResourceType =
  | "video"
  | "up"
  | "dynamic"
  | "live"
  | "webpage"
  | "favorite_folder"
  | "follow_group"
  | "video_category"
  | "none";

export type SentryVideoResource = {
  type: "video";
  bvid: string;
  aid?: string;
  cid?: string;
  page?: number;
  pageCount?: number;
  upMid?: string;
  upName?: string;
  title?: string;
  playerMode?: PlayerMode;
  fullscreen?: boolean;
};

export type SentryUpResource = {
  type: "up";
  upMid: string;
  upName?: string;
  spaceTab?: SpaceTabKey;
  searching?: boolean;
  searchType?: SpaceSearchTabKey;
  from?: string;
};

export type SentryDynamicResource = {
  type: "dynamic";
  dynamicId: string;
  upMid?: string;
  upName?: string;
  title?: string;
  sourceType?: string;
  contentKind?: string;
  commentId?: string;
  commentType?: number;
  bvid?: string;
  aid?: string;
};

export type SentryLiveResource = {
  type: "live";
  roomId?: string;
  upMid?: string;
  upName?: string;
  title?: string;
  desktopMode?: boolean;
  url?: string;
};

export type SentryWebPageResource = {
  type: "webpage";
  url: string;
  host?: string;
  title?: string;
  viewType?: "pc" | "mobile";
};

export type SentryFavoriteFolderResource = {
  type: "favorite_folder";
  folderId: string;
  folderTitle?: string;
};

export type SentryFollowGroupResource = {
  type: "follow_group";
  groupId: string;
  groupName?: string;
};

export type SentryVideoCategoryResource = {
  type: "video_category";
  categoryRid: string;
  categoryLabel?: string;
};

export type SentryResourceContext =
  | SentryVideoResource
  | SentryUpResource
  | SentryDynamicResource
  | SentryLiveResource
  | SentryWebPageResource
  | SentryFavoriteFolderResource
  | SentryFollowGroupResource
  | SentryVideoCategoryResource;

export type SentryCommentThreadContext = {
  oid: string;
  root: string;
  type: number;
};

export type SentryNavigationRouteLike = {
  key?: string;
  name: string;
  params?: Readonly<object>;
  state?: SentryNavigationStateLike;
};

export type SentryNavigationStateLike = {
  index?: number;
  routes: readonly SentryNavigationRouteLike[];
};

export type SentryNavigationSnapshot = {
  routeKey: string;
  routeName: string;
  routePath: string;
  routeStack: string[];
  stackDepth: number;
  previousRoutePath?: string;
  baseResource: SentryResourceContext | null;
};
