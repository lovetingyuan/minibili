import { useIsFocused } from "@react-navigation/native";
import { Star } from "lucide-react-native";
import React from "react";
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  ScrollView,
  TouchableOpacity,
  View,
} from "react-native";

import {
  useBilibiliFavoriteFolderActions,
  useBilibiliFavoriteFolders,
  useBilibiliFavoriteResources,
} from "@/api/useBilibiliFavorites";
import type { FavoriteAccount, FavoriteFolder, FavoriteListItem } from "@/api/favorites.types";
import { LoginRequired } from "@/components/LoginRequired";
import { Button } from "@/components/Button";
import { LoadErrorText } from "@/components/LoadErrorText";
import { FlashList } from "@/components/FlashList";
import { Text } from "@/components/Text";
import { ThemedIcon } from "@/components/ThemedIcon";
import VideoListItem from "@/components/VideoItem";
import { toSentryId } from "@/config/sentry-context";
import { overlayIcons } from "@/constants/overlay-icons";
import { theme } from "@/constants/colors.tw";
import { BilibiliSessionChangedError } from "@/features/bilibili-session/controller";
import { isLoginRequiredError } from "@/features/bilibili-session/login-required";
import { showLoginRequiredAlert } from "@/features/bilibili-session/login-required-alert";
import { bilibiliSession } from "@/features/bilibili-session/session";
import {
  useBilibiliSessionActions,
  useBilibiliSessionState,
} from "@/features/bilibili-session/useBilibiliSession";
import useResponsiveLayout from "@/hooks/useResponsiveLayout";
import { useSentryRouteContext } from "@/hooks/useSentryRouteContext";
import { useStore } from "@/store";
import { showToast } from "@/utils";
import { resolveVideoListColumns } from "@/utils/responsive";
import FavoriteDialog from "../Player/FavoriteDialog";
import FavoriteFolderTabs from "./FavoriteFolderTabs";
import type { FavoriteEditorTarget } from "./Favorites.types";

export default function FavoritesContent() {
  const folders = useBilibiliFavoriteFolders();
  const { deleteFolder } = useBilibiliFavoriteFolderActions();
  const [selectedId, setSelectedId] = React.useState<number>();
  const [refreshing, setRefreshing] = React.useState(false);
  const refreshingRef = React.useRef(false);
  const folderList = folders.data?.list ?? [];
  const folder = folderList.find((item) => item.id === selectedId) ?? folderList[0];
  const activeFolderId = toSentryId(folder?.id);
  useSentryRouteContext(
    activeFolderId
      ? {
          type: "favorite_folder",
          folderId: activeFolderId,
          folderTitle: folder?.title,
        }
      : null,
  );
  const resources = useBilibiliFavoriteResources(folder?.id);
  const { setOverlayButtons, setImagesList, setCurrentImageIndex } = useStore();
  const { account } = useBilibiliSessionState();
  const { logout } = useBilibiliSessionActions();
  const focused = useIsFocused();
  const { width } = useResponsiveLayout();
  const columns = resolveVideoListColumns(width);
  const notifiedFoldersErrorRef = React.useRef(false);
  const [editing, setEditing] = React.useState<FavoriteEditorTarget | null>(null);
  const canEdit = Boolean(editing && focused && bilibiliSession.isCurrentAccount(editing.account));

  React.useEffect(() => {
    if (!folders.error) {
      notifiedFoldersErrorRef.current = false;
      return;
    }
    if (
      !focused ||
      !folders.data ||
      !account ||
      !bilibiliSession.isCurrentAccount(account) ||
      folders.error instanceof BilibiliSessionChangedError ||
      isLoginRequiredError(folders.error) ||
      notifiedFoldersErrorRef.current
    ) {
      return;
    }
    notifiedFoldersErrorRef.current = true;
    showToast("收藏夹刷新失败，请稍后重试", true);
  }, [account, focused, folders.data, folders.error]);

  React.useEffect(() => {
    if (!canEdit) {
      setEditing(null);
    }
  }, [canEdit]);

  function buttons(item: FavoriteListItem) {
    const cover = item.video?.cover;
    return [
      {
        text: "取消收藏",
        icon: overlayIcons.unfavorite,
        onPress: () => {
          if (!account || !bilibiliSession.isCurrentAccount(account)) {
            showToast("登录状态已改变，请重新登录后操作");
            return;
          }
          if (!item.video?.aid || !item.video.bvid) {
            showToast("该收藏内容暂不支持编辑，请到 B站操作");
            return;
          }
          setEditing({
            account,
            video: { aid: String(item.video.aid), bvid: item.video.bvid },
          });
        },
      },
      ...(cover
        ? [
            {
              text: "查看封面",
              icon: overlayIcons.viewCover,
              onPress: () => {
                setImagesList([{ src: cover, width: 0, height: 0, ratio: 16 / 9 }]);
                setCurrentImageIndex(0);
              },
            },
          ]
        : []),
    ];
  }

  function requestRelogin(error: Error, target: FavoriteAccount) {
    setEditing(null);
    showLoginRequiredAlert(error.message, { session: { account: target, logout } });
  }

  function loginRequired(error: Error) {
    if (editing) {
      requestRelogin(error, editing.account);
    }
  }

  function folderButtons(folder: FavoriteFolder) {
    return [
      {
        text: "删除收藏夹",
        icon: overlayIcons.remove,
        onPress: () => {
          Alert.alert(
            "删除收藏夹",
            `删除「${folder.title}」后无法恢复，收藏夹内的视频不会从 B站删除。`,
            [
              { text: "取消", style: "cancel" },
              {
                text: "删除",
                style: "destructive",
                onPress: () => {
                  void removeFolder(folder);
                },
              },
            ],
          );
        },
      },
    ];
  }

  async function removeFolder(folder: FavoriteFolder) {
    if (!account || !bilibiliSession.isCurrentAccount(account)) {
      showToast("登录状态已改变，请重新登录后操作");
      return;
    }
    try {
      await deleteFolder(folder.id);
      showToast(`已删除收藏夹「${folder.title}」`);
    } catch (cause) {
      const error = cause instanceof Error ? cause : new Error("删除收藏夹失败，请稍后重试");
      if (isLoginRequiredError(error)) {
        requestRelogin(error, account);
        return;
      }
      showToast(error.message);
    }
  }

  React.useEffect(() => {
    setSelectedId(folder?.id);
  }, [folder?.id]);

  async function refresh() {
    if (refreshingRef.current) {
      return;
    }
    refreshingRef.current = true;
    setRefreshing(true);
    try {
      await Promise.allSettled([folders.mutate(), resources.refresh()]);
    } finally {
      refreshingRef.current = false;
      setRefreshing(false);
    }
  }

  if (!folders.data) {
    if (isLoginRequiredError(folders.error)) {
      return <LoginRequired description="登录后即可查看你的收藏夹" />;
    }
    return (
      <View className="flex-1 items-center justify-center gap-4 px-8">
        {folders.error ? (
          <LoadErrorText
            disabled={folders.isValidating}
            onRetry={() => {
              void folders.mutate().catch(() => {});
            }}
          />
        ) : (
          <>
            <ActivityIndicator size="large" />
            <Text>正在加载 B站收藏夹</Text>
          </>
        )}
      </View>
    );
  }

  return (
    <View className="flex-1">
      {editing && canEdit ? (
        <FavoriteDialog
          key={`${editing.account.mid}:${editing.account.generation}:${editing.video.aid}`}
          account={editing.account}
          video={editing.video}
          onClose={() => setEditing(null)}
          onLoginRequired={loginRequired}
        />
      ) : null}
      {folder ? (
        <>
          <FavoriteFolderTabs
            folders={folderList}
            selectedId={folder.id}
            onSelect={setSelectedId}
            onLongPress={(item) => setOverlayButtons(folderButtons(item))}
            disabled={refreshing}
          />
          <FlashList
            key={`${folder.id}:${columns}`}
            numColumns={columns}
            data={resources.items}
            keyExtractor={(item) => item.key}
            renderItem={({ item }) =>
              item.video ? (
                <VideoListItem
                  video={item.video}
                  columns={columns}
                  playCountOnCover
                  buttons={() => buttons(item)}
                />
              ) : (
                <TouchableOpacity
                  activeOpacity={0.8}
                  onLongPress={() => setOverlayButtons(buttons(item))}
                  accessibilityHint="长按打开收藏操作菜单"
                  className={`mx-3 my-2 flex-1 gap-2 rounded-lg p-4 ${theme.background.fill.bg}`}
                >
                  <Text className={theme.text.secondary} numberOfLines={2}>
                    {item.title || "不可用的收藏内容"}
                  </Text>
                  <Text className={`text-sm ${theme.text.muted}`}>
                    该收藏内容暂不支持播放或已失效
                  </Text>
                </TouchableOpacity>
              )
            }
            refreshing={refreshing}
            onRefresh={() => {
              void refresh();
            }}
            onEndReached={() => {
              void resources.loadMore().catch(() => {});
            }}
            onEndReachedThreshold={0.5}
            contentContainerClassName={resources.items.length ? "pt-2 pb-4" : "grow px-4 py-4"}
            ListEmptyComponent={
              <View className="items-center justify-center gap-4 px-6 py-16">
                {resources.isLoading ? (
                  <>
                    <ActivityIndicator size="large" />
                    <Text>正在加载 B站收藏内容</Text>
                  </>
                ) : isLoginRequiredError(resources.error) ? (
                  <LoginRequired description="登录后即可查看该收藏夹" />
                ) : resources.error ? (
                  <LoadErrorText
                    disabled={resources.isValidating}
                    onRetry={() => {
                      void resources.mutate().catch(() => {});
                    }}
                  />
                ) : (
                  <>
                    <ThemedIcon icon={Star} size={36} colorClassName={theme.icon.disabled} />
                    <Text className={theme.text.muted}>这个收藏夹暂无内容</Text>
                  </>
                )}
              </View>
            }
            ListFooterComponent={
              resources.error && resources.items.length ? (
                <LoadErrorText
                  className="py-4 text-sm"
                  disabled={resources.isValidating}
                  onRetry={() => {
                    void resources.mutate().catch(() => {});
                  }}
                />
              ) : resources.isLoadingMore && resources.items.length ? (
                <ActivityIndicator className="my-4" />
              ) : resources.items.length && !resources.hasMore ? (
                <Text className={`py-4 text-center text-xs ${theme.text.muted}`}>暂无更多</Text>
              ) : null
            }
          />
        </>
      ) : (
        <ScrollView
          contentContainerClassName="grow items-center justify-center gap-4 px-8 pb-16"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                void refresh();
              }}
            />
          }
        >
          <ThemedIcon icon={Star} size={40} colorClassName={theme.icon.disabled} />
          <Text className={theme.text.muted}>暂无 B站收藏夹</Text>
          <Button
            title="刷新"
            type="clear"
            loading={refreshing}
            onPress={() => {
              void refresh();
            }}
          />
        </ScrollView>
      )}
    </View>
  );
}
