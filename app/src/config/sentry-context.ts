import * as Sentry from "@sentry/react-native";

import { getLiveRoomId } from "@/routes/Living/live-playback-message";

import type {
  SentryCommentThreadContext,
  SentryNavigationRouteLike,
  SentryNavigationSnapshot,
  SentryNavigationStateLike,
  SentryResourceContext,
  SentryResourceType,
} from "./sentry-context.types";

const MAX_STACK_ENTRIES = 15;
const MAX_TAG_LENGTH = 200;
const MAX_TEXT_LENGTH = 120;
const MAX_URL_LENGTH = 500;

const routeDetails = new Map<string, SentryResourceContext>();

let activeSnapshot: SentryNavigationSnapshot | null = null;
let lastAppliedTags: Record<string, string> = {};
let lastNavigationSignature = "";
let lastResourceSignature = "";
let lastBreadcrumbRouteKey = "";
let lastBreadcrumbSubResourceKey = "";
let lastCommentThreadSignature = "";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function trimText(value: unknown, maxLength = MAX_TEXT_LENGTH): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return undefined;
  }
  return trimmed.length > maxLength ? `${trimmed.slice(0, maxLength - 1)}…` : trimmed;
}

export function toSentryId(value: unknown): string | undefined {
  if (typeof value === "number") {
    return Number.isFinite(value) ? String(value) : undefined;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed ? trimmed : undefined;
  }
  return undefined;
}

export function toPositiveSentryId(value: unknown): string | undefined {
  if (typeof value === "number") {
    return Number.isFinite(value) && value > 0 ? String(value) : undefined;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed || trimmed === "0") {
      return undefined;
    }
    return trimmed;
  }
  return undefined;
}

export function sanitizeUrlForSentry(rawUrl: unknown): string | undefined {
  if (typeof rawUrl !== "string") {
    return undefined;
  }
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return undefined;
  }
  try {
    const parsed = new URL(trimmed);
    const cleaned = `${parsed.origin}${parsed.pathname}`;
    return cleaned.length > MAX_URL_LENGTH ? cleaned.slice(0, MAX_URL_LENGTH) : cleaned;
  } catch {
    const withoutQuery = trimmed.split(/[?#]/)[0] ?? "";
    if (!withoutQuery) {
      return undefined;
    }
    return withoutQuery.length > MAX_URL_LENGTH
      ? withoutQuery.slice(0, MAX_URL_LENGTH)
      : withoutQuery;
  }
}

function extractUrlHost(rawUrl: unknown): string | undefined {
  if (typeof rawUrl !== "string") {
    return undefined;
  }
  try {
    return new URL(rawUrl.trim()).host || undefined;
  } catch {
    return undefined;
  }
}

function extractUrlTagId(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const compact = `${parsed.host}${parsed.pathname}`;
    return compact.length > MAX_TAG_LENGTH ? compact.slice(0, MAX_TAG_LENGTH) : compact;
  } catch {
    return rawUrl.length > MAX_TAG_LENGTH ? rawUrl.slice(0, MAX_TAG_LENGTH) : rawUrl;
  }
}

function extractResourceFromRouteParams(
  routeName: string,
  params: Readonly<object> | undefined,
): SentryResourceContext | null {
  if (!isRecord(params)) {
    return null;
  }

  if (routeName === "Play") {
    const bvid = toSentryId(params.bvid);
    if (!bvid) {
      return null;
    }
    return {
      type: "video",
      bvid,
      aid: toPositiveSentryId(params.aid),
      cid: toPositiveSentryId(params.cid),
      upMid: toPositiveSentryId(params.mid),
      upName: trimText(params.name),
      title: trimText(params.title),
    };
  }

  if (routeName === "Dynamic") {
    const user = isRecord(params.user) ? params.user : null;
    const upMid = toPositiveSentryId(user?.mid);
    if (!upMid) {
      return null;
    }
    return {
      type: "up",
      upMid,
      upName: trimText(user?.name),
      from: trimText(params.from, 60),
    };
  }

  if (routeName === "DynamicDetail") {
    const dynamicId = toSentryId(params.dynamicId);
    if (!dynamicId) {
      return null;
    }
    const user = isRecord(params.user) ? params.user : null;
    return {
      type: "dynamic",
      dynamicId,
      upMid: toPositiveSentryId(user?.mid),
      upName: trimText(user?.name),
      title: trimText(params.title),
    };
  }

  if (routeName === "Living") {
    const rawUrl = typeof params.url === "string" ? params.url : "";
    const roomId = rawUrl ? toSentryId(getLiveRoomId(rawUrl)) : undefined;
    const user = isRecord(params.user) ? params.user : null;
    const upMid = toPositiveSentryId(user?.mid);
    const url = sanitizeUrlForSentry(rawUrl);
    if (!roomId && !upMid && !url) {
      return null;
    }
    return {
      type: "live",
      roomId,
      upMid,
      upName: trimText(user?.name),
      title: trimText(params.title),
      url,
    };
  }

  if (routeName === "WebPage") {
    const url = sanitizeUrlForSentry(params.url);
    if (!url) {
      return null;
    }
    const viewType = params.type === "pc" || params.type === "mobile" ? params.type : undefined;
    return {
      type: "webpage",
      url,
      host: extractUrlHost(params.url),
      title: trimText(params.title),
      viewType,
    };
  }

  return null;
}

function resolvePrimaryResourceId(resource: SentryResourceContext | null): string | undefined {
  if (!resource) {
    return undefined;
  }
  switch (resource.type) {
    case "video":
      return resource.bvid;
    case "up":
      return resource.upMid;
    case "dynamic":
      return resource.dynamicId;
    case "live":
      return resource.roomId ?? resource.upMid;
    case "webpage":
      return extractUrlTagId(resource.url);
    case "favorite_folder":
      return resource.folderId;
    case "follow_group":
      return resource.groupId;
    case "video_category":
      return resource.categoryRid;
  }
}

function formatRouteWithResource(
  routeLabel: string,
  resource: SentryResourceContext | null,
): string {
  if (!resource) {
    return routeLabel;
  }
  switch (resource.type) {
    case "video": {
      const parts = [`bvid=${resource.bvid}`];
      if (resource.page && resource.page > 1) {
        parts.push(`p=${resource.page}`);
      }
      return `${routeLabel}(${parts.join(",")})`;
    }
    case "up": {
      const parts = [`mid=${resource.upMid}`];
      if (resource.spaceTab && resource.spaceTab !== "dynamic") {
        parts.push(`tab=${resource.spaceTab}`);
      }
      return `${routeLabel}(${parts.join(",")})`;
    }
    case "dynamic":
      return `${routeLabel}(id=${resource.dynamicId})`;
    case "live": {
      if (resource.roomId) {
        return `${routeLabel}(room=${resource.roomId})`;
      }
      if (resource.upMid) {
        return `${routeLabel}(mid=${resource.upMid})`;
      }
      return routeLabel;
    }
    case "webpage":
      return `${routeLabel}(${extractUrlTagId(resource.url)})`;
    case "favorite_folder":
      return `${routeLabel}(folder=${resource.folderId})`;
    case "follow_group":
      return `${routeLabel}(group=${resource.groupId})`;
    case "video_category":
      return `${routeLabel}(rid=${resource.categoryRid})`;
  }
}

function getActiveRouteFromState(
  state: SentryNavigationStateLike,
): SentryNavigationRouteLike | null {
  if (!state.routes.length) {
    return null;
  }
  const index =
    typeof state.index === "number" && state.index >= 0 && state.index < state.routes.length
      ? state.index
      : state.routes.length - 1;
  return state.routes[index] ?? null;
}

function resolveNestedRoutePath(route: SentryNavigationRouteLike): {
  leafRoute: SentryNavigationRouteLike;
  routePath: string;
} {
  const names = [route.name];
  let current = route;
  while (current.state) {
    const next = getActiveRouteFromState(current.state);
    if (!next) {
      break;
    }
    names.push(next.name);
    current = next;
  }
  return {
    leafRoute: current,
    routePath: names.join("/"),
  };
}

function collectLiveRouteKeys(state: SentryNavigationStateLike, target: Set<string>) {
  for (const route of state.routes) {
    if (route.key) {
      target.add(route.key);
    }
    if (route.state) {
      collectLiveRouteKeys(route.state, target);
    }
  }
}

function mergeResources(
  base: SentryResourceContext | null,
  detail: SentryResourceContext | undefined,
): SentryResourceContext | null {
  if (!detail) {
    return base;
  }
  if (!base || base.type !== detail.type) {
    return detail;
  }
  const merged: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(detail)) {
    if (value !== undefined) {
      merged[key] = value;
    }
  }
  return merged as SentryResourceContext;
}

function compactObject(record: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (value !== undefined && value !== "") {
      result[key] = value;
    }
  }
  return result;
}

function toSentryResourcePayload(resource: SentryResourceContext): Record<string, unknown> {
  switch (resource.type) {
    case "video":
      return compactObject({
        type: resource.type,
        bvid: resource.bvid,
        aid: resource.aid,
        cid: resource.cid,
        page: resource.page,
        page_count: resource.pageCount,
        up_mid: resource.upMid,
        up_name: trimText(resource.upName),
        title: trimText(resource.title),
        player_mode: resource.playerMode,
        fullscreen: resource.fullscreen,
      });
    case "up":
      return compactObject({
        type: resource.type,
        up_mid: resource.upMid,
        up_name: trimText(resource.upName),
        space_tab: resource.spaceTab,
        searching: resource.searching,
        search_type: resource.searching ? resource.searchType : undefined,
        from: trimText(resource.from, 60),
      });
    case "dynamic":
      return compactObject({
        type: resource.type,
        dynamic_id: resource.dynamicId,
        up_mid: resource.upMid,
        up_name: trimText(resource.upName),
        title: trimText(resource.title),
        source_type: resource.sourceType,
        content_kind: resource.contentKind,
        comment_id: resource.commentId,
        comment_type: resource.commentType,
        bvid: resource.bvid,
        aid: resource.aid,
      });
    case "live":
      return compactObject({
        type: resource.type,
        room_id: resource.roomId,
        up_mid: resource.upMid,
        up_name: trimText(resource.upName),
        title: trimText(resource.title),
        desktop_mode: resource.desktopMode,
        url: sanitizeUrlForSentry(resource.url),
      });
    case "webpage":
      return compactObject({
        type: resource.type,
        url: sanitizeUrlForSentry(resource.url) ?? resource.url,
        host: resource.host,
        title: trimText(resource.title),
        view_type: resource.viewType,
      });
    case "favorite_folder":
      return compactObject({
        type: resource.type,
        folder_id: resource.folderId,
        folder_title: trimText(resource.folderTitle),
      });
    case "follow_group":
      return compactObject({
        type: resource.type,
        group_id: resource.groupId,
        group_name: trimText(resource.groupName),
      });
    case "video_category":
      return compactObject({
        type: resource.type,
        category_rid: resource.categoryRid,
        category_label: trimText(resource.categoryLabel),
      });
  }
}

function buildBreadcrumbResourceData(
  resource: SentryResourceContext | null,
): Record<string, unknown> {
  if (!resource) {
    return {};
  }
  switch (resource.type) {
    case "video":
      return compactObject({
        resource_type: resource.type,
        bvid: resource.bvid,
        aid: resource.aid,
        cid: resource.cid,
        page: resource.page,
        up_mid: resource.upMid,
      });
    case "up":
      return compactObject({
        resource_type: resource.type,
        up_mid: resource.upMid,
        space_tab: resource.spaceTab,
      });
    case "dynamic":
      return compactObject({
        resource_type: resource.type,
        dynamic_id: resource.dynamicId,
        up_mid: resource.upMid,
        content_kind: resource.contentKind,
      });
    case "live":
      return compactObject({
        resource_type: resource.type,
        room_id: resource.roomId,
        up_mid: resource.upMid,
      });
    case "webpage":
      return compactObject({
        resource_type: resource.type,
        url: sanitizeUrlForSentry(resource.url) ?? resource.url,
      });
    case "favorite_folder":
      return compactObject({
        resource_type: resource.type,
        folder_id: resource.folderId,
      });
    case "follow_group":
      return compactObject({
        resource_type: resource.type,
        group_id: resource.groupId,
      });
    case "video_category":
      return compactObject({
        resource_type: resource.type,
        category_rid: resource.categoryRid,
      });
  }
}

function getSubResourceBreadcrumbKey(resource: SentryResourceContext | null): string {
  if (!resource) {
    return "none";
  }
  switch (resource.type) {
    case "video":
      return `video:${resource.bvid}:p${resource.page ?? 1}`;
    case "up":
      return `up:${resource.upMid}:${resource.searching ? `search:${resource.searchType ?? ""}` : (resource.spaceTab ?? "dynamic")}`;
    case "dynamic":
      return `dynamic:${resource.dynamicId}`;
    case "live":
      return `live:${resource.roomId ?? resource.upMid ?? ""}:${resource.desktopMode ? "desktop" : "mobile"}`;
    case "webpage":
      return `webpage:${resource.url}`;
    case "favorite_folder":
      return `favorite_folder:${resource.folderId}`;
    case "follow_group":
      return `follow_group:${resource.groupId}`;
    case "video_category":
      return `video_category:${resource.categoryRid}`;
  }
}

function areResourcesEqual(
  left: SentryResourceContext | undefined,
  right: SentryResourceContext | null,
): boolean {
  if (!left && !right) {
    return true;
  }
  if (!left || !right) {
    return false;
  }
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  if (leftKeys.length !== rightKeys.length) {
    return false;
  }
  const leftRecord: Record<string, unknown> = left;
  const rightRecord: Record<string, unknown> = right;
  return leftKeys.every((key) => Object.is(leftRecord[key], rightRecord[key]));
}

function normalizeTagValue(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) {
    return "none";
  }
  return trimmed.length > MAX_TAG_LENGTH ? trimmed.slice(0, MAX_TAG_LENGTH) : trimmed;
}

function applySentryScope() {
  if (!activeSnapshot) {
    return;
  }
  const snapshot = activeSnapshot;
  const mergedResource = mergeResources(snapshot.baseResource, routeDetails.get(snapshot.routeKey));
  const resourceType: SentryResourceType = mergedResource?.type ?? "none";
  const primaryId = resolvePrimaryResourceId(mergedResource) ?? "none";

  const nextTags: Record<string, string> = {
    "route.name": normalizeTagValue(snapshot.routeName),
    "route.path": normalizeTagValue(snapshot.routePath),
    "resource.type": resourceType,
    "resource.id": normalizeTagValue(primaryId),
  };

  for (const [key, value] of Object.entries(nextTags)) {
    if (lastAppliedTags[key] !== value) {
      Sentry.setTag(key, value);
    }
  }
  lastAppliedTags = nextTags;

  const navigationPayload = compactObject({
    route_name: snapshot.routeName,
    route_path: snapshot.routePath,
    route_key: snapshot.routeKey,
    route_stack: snapshot.routeStack,
    stack_depth: snapshot.stackDepth,
    previous_route: snapshot.previousRoutePath,
  });
  const navigationSignature = JSON.stringify(navigationPayload);
  if (navigationSignature !== lastNavigationSignature) {
    lastNavigationSignature = navigationSignature;
    Sentry.setContext("navigation", navigationPayload);
  }

  const resourcePayload = mergedResource ? toSentryResourcePayload(mergedResource) : null;
  const resourceSignature = resourcePayload ? JSON.stringify(resourcePayload) : "null";
  if (resourceSignature !== lastResourceSignature) {
    lastResourceSignature = resourceSignature;
    Sentry.setContext("resource", resourcePayload);
  }

  const subResourceKey = getSubResourceBreadcrumbKey(mergedResource);
  if (snapshot.routeKey !== lastBreadcrumbRouteKey) {
    lastBreadcrumbRouteKey = snapshot.routeKey;
    lastBreadcrumbSubResourceKey = subResourceKey;
    Sentry.addBreadcrumb({
      category: "navigation.resource",
      type: "navigation",
      level: "info",
      message: formatRouteWithResource(snapshot.routePath, mergedResource),
      data: compactObject({
        from: snapshot.previousRoutePath,
        to: snapshot.routePath,
        ...buildBreadcrumbResourceData(mergedResource),
      }),
    });
  } else if (subResourceKey !== lastBreadcrumbSubResourceKey && subResourceKey !== "none") {
    lastBreadcrumbSubResourceKey = subResourceKey;
    Sentry.addBreadcrumb({
      category: "resource.change",
      type: "info",
      level: "info",
      message: formatRouteWithResource(snapshot.routePath, mergedResource),
      data: compactObject({
        route: snapshot.routePath,
        ...buildBreadcrumbResourceData(mergedResource),
      }),
    });
  }
}

export function syncSentryNavigationState(state: SentryNavigationStateLike | undefined) {
  if (!state || !state.routes.length) {
    return;
  }

  const liveRouteKeys = new Set<string>();
  collectLiveRouteKeys(state, liveRouteKeys);
  for (const key of routeDetails.keys()) {
    if (!liveRouteKeys.has(key)) {
      routeDetails.delete(key);
    }
  }

  const activeTopRoute = getActiveRouteFromState(state);
  if (!activeTopRoute) {
    return;
  }

  const { leafRoute, routePath } = resolveNestedRoutePath(activeTopRoute);
  const routeKey = leafRoute.key ?? `${routePath}:${state.routes.length}`;
  const activeTopIndex =
    typeof state.index === "number" && state.index >= 0 && state.index < state.routes.length
      ? state.index
      : state.routes.length - 1;
  const stackRoutes = state.routes.slice(0, activeTopIndex + 1);
  const routeStack = stackRoutes.slice(-MAX_STACK_ENTRIES).map((route) => {
    const resolved = resolveNestedRoutePath(route);
    const key = resolved.leafRoute.key;
    const base = extractResourceFromRouteParams(resolved.leafRoute.name, resolved.leafRoute.params);
    const merged = mergeResources(base, key ? routeDetails.get(key) : undefined);
    return formatRouteWithResource(resolved.routePath, merged);
  });

  const previousRoutePath =
    activeSnapshot && activeSnapshot.routeKey !== routeKey
      ? activeSnapshot.routePath
      : activeSnapshot?.previousRoutePath;

  activeSnapshot = {
    routeKey,
    routeName: leafRoute.name,
    routePath,
    routeStack,
    stackDepth: stackRoutes.length,
    previousRoutePath,
    baseResource: extractResourceFromRouteParams(leafRoute.name, leafRoute.params),
  };

  applySentryScope();
}

export function setSentryRouteDetail(routeKey: string, detail: SentryResourceContext | null) {
  const previous = routeDetails.get(routeKey);
  if (areResourcesEqual(previous, detail)) {
    return;
  }

  if (detail) {
    routeDetails.set(routeKey, detail);
  } else {
    routeDetails.delete(routeKey);
  }

  if (activeSnapshot?.routeKey === routeKey) {
    applySentryScope();
  }
}

export function clearSentryRouteDetail(routeKey: string) {
  if (!routeDetails.delete(routeKey)) {
    return;
  }
  if (activeSnapshot?.routeKey === routeKey) {
    applySentryScope();
  }
}

export function setSentryCommentThreadContext(thread: SentryCommentThreadContext | null) {
  const payload = thread
    ? {
        oid: thread.oid,
        root: thread.root,
        type: thread.type,
      }
    : null;
  const signature = payload ? JSON.stringify(payload) : "null";
  if (signature === lastCommentThreadSignature) {
    return;
  }
  lastCommentThreadSignature = signature;
  Sentry.setContext("comment_thread", payload);
}
