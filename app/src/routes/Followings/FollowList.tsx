import { useIsFocused } from "@react-navigation/native";
import React from "react";
import { Alert, View } from "react-native";
import PagerView from "react-native-pager-view";

import { getFollowGroupTags, getSelectableRelationTags } from "@/api/relation-tags";
import {
  useBilibiliRelationTags,
  useBilibiliSpecialFollowUps,
  useRelationTagActions,
} from "@/api/useBilibiliRelationTags";
import { Dialog } from "@/components/Dialog";
import { Text } from "@/components/Text";
import { overlayIcons } from "@/constants/overlay-icons";
import { theme } from "@/constants/colors.tw";
import { BilibiliSessionChangedError } from "@/features/bilibili-session/controller";
import { isLoginRequiredError } from "@/features/bilibili-session/login-required";
import {
  handleLoginRequiredError,
  showLoginRequiredAlert,
} from "@/features/bilibili-session/login-required-alert";
import { bilibiliSession } from "@/features/bilibili-session/session";
import {
  useBilibiliSessionActions,
  useBilibiliSessionState,
} from "@/features/bilibili-session/useBilibiliSession";
import { useSentryRouteContext } from "@/hooks/useSentryRouteContext";
import { useStore } from "@/store";
import { useActiveFollowedUps } from "@/store/followings";
import type { UpInfo } from "@/types";
import { showToast } from "@/utils";

import AllUpList from "./AllUpList";
import FollowGroupTabs from "./FollowGroupTabs";
import type { FollowGroupEditorState, FollowGroupTab } from "./FollowGroups.types";
import GroupNameDialog from "./GroupNameDialog";
import GroupUpList from "./GroupUpList";
import SetUpGroupDialog from "./SetUpGroupDialog";
import useFollowListHeader from "./FollowListHeader";

const ALL_TAB_KEY = "all";
const tagTabKey = (tagid: number) => `tag-${tagid}`;

function toError(cause: unknown, fallback: string) {
  return cause instanceof Error ? cause : new Error(fallback);
}

function FollowList() {
  const [selectedKey, setSelectedKey] = React.useState(ALL_TAB_KEY);
  const [visitedKeys, setVisitedKeys] = React.useState<string[]>([ALL_TAB_KEY]);
  const [editor, setEditor] = React.useState<FollowGroupEditorState | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [editorError, setEditorError] = React.useState<Error | null>(null);
  const [groupTarget, setGroupTarget] = React.useState<UpInfo | null>(null);
  const [deletingGroup, setDeletingGroup] = React.useState<{ tagid: number; name: string } | null>(
    null,
  );
  /** PagerView 当前显示的页码，用户滑动与程序化切页都会更新它 */
  const [pagerIndex, setPagerIndex] = React.useState(0);
  const pagerRef = React.useRef<PagerView | null>(null);
  // 程序化切页的目标页码：ViewPager2 平滑滚动时会依次上报中间页，这里用它忽略这些中间事件
  const pagerTargetRef = React.useRef<number | null>(null);

  const $followedUps = useActiveFollowedUps();
  const tags = useBilibiliRelationTags();
  const specialFollowUps = useBilibiliSpecialFollowUps();
  const { createTag, renameTag, deleteTag, setUpGroups } = useRelationTagActions();
  const { setOverlayButtons } = useStore();
  const { account } = useBilibiliSessionState();
  const sessionActions = useBilibiliSessionActions();
  const focused = useIsFocused();
  const notifiedTagsErrorRef = React.useRef(false);

  React.useEffect(() => {
    if (!tags.error) {
      notifiedTagsErrorRef.current = false;
      return;
    }
    if (
      !focused ||
      !account ||
      !bilibiliSession.isCurrentAccount(account) ||
      tags.error instanceof BilibiliSessionChangedError ||
      isLoginRequiredError(tags.error) ||
      notifiedTagsErrorRef.current
    ) {
      return;
    }
    notifiedTagsErrorRef.current = true;
    showToast("分组加载失败，请稍后重试", true);
  }, [account, focused, tags.error]);

  const tabs: FollowGroupTab[] = [
    { key: ALL_TAB_KEY, tagid: null, name: "全部", count: $followedUps.length, custom: false },
    ...getFollowGroupTags(tags.data ?? []).map((tag) => ({
      key: tagTabKey(tag.tagid),
      tagid: tag.tagid,
      name: tag.name,
      count: tag.count,
      custom: tag.tagid > 0,
    })),
  ];
  const foundIndex = tabs.findIndex((tab) => tab.key === selectedKey);
  // 分组列表刷新期间，刚选中/刚新建的分组可能还不在列表里：此时先停在当前页，
  // 等它出现再切过去，避免先跳到别的 tab 再跳回来。
  const activeIndex =
    foundIndex >= 0 ? foundIndex : Math.max(0, Math.min(pagerIndex, tabs.length - 1));
  const activeTab = tabs[activeIndex] ?? tabs[0];
  const selectableTags = getSelectableRelationTags(tags.data ?? []);

  React.useEffect(() => {
    if (activeIndex === pagerIndex) {
      return;
    }
    pagerTargetRef.current = activeIndex;
    setPagerIndex(activeIndex);
    pagerRef.current?.setPage(activeIndex);
  }, [activeIndex, pagerIndex]);

  useFollowListHeader({
    title: `关注的UP`,
  });
  useSentryRouteContext({
    type: "follow_group",
    groupId: activeTab.tagid === null ? "all" : String(activeTab.tagid),
    groupName: activeTab.name,
  });

  function assertAccount() {
    if (!account || !bilibiliSession.isCurrentAccount(account)) {
      showToast("登录状态已改变，请重新登录后操作");
      return false;
    }
    return true;
  }

  function requestRelogin(error: Error) {
    showLoginRequiredAlert(error.message, {
      session: { account, logout: sessionActions.logout },
    });
  }

  function markVisited(key: string) {
    setVisitedKeys((previous) => (previous.includes(key) ? previous : [...previous, key]));
  }

  function selectTab(tab: FollowGroupTab) {
    markVisited(tab.key);
    setSelectedKey(tab.key);
  }

  function handlePageSelected(position: number) {
    if (pagerTargetRef.current !== null) {
      if (position !== pagerTargetRef.current) {
        // 程序化切页途中的中间页，不改变选中态
        return;
      }
      pagerTargetRef.current = null;
    }
    const tab = tabs[position];
    if (!tab) {
      return;
    }
    setPagerIndex(position);
    markVisited(tab.key);
    setSelectedKey(tab.key);
  }

  function openCreateDialog() {
    setEditorError(null);
    setEditor({ mode: "create" });
  }

  function openRenameDialog(tab: FollowGroupTab) {
    if (tab.tagid === null || tab.tagid <= 0) {
      return;
    }
    setEditorError(null);
    setEditor({ mode: "rename", tagid: tab.tagid, name: tab.name });
  }

  function closeEditor() {
    if (saving) {
      return;
    }
    setEditor(null);
    setEditorError(null);
  }

  function handleLongPressTab(tab: FollowGroupTab) {
    if (!tab.custom) {
      // 特别关注与默认分组是 B站 内置分组，改名与删除都会被服务端拒绝
      showToast("内置分组不支持改名或删除，点「+」新建分组后即可管理");
      return;
    }
    setOverlayButtons([
      {
        text: "修改名称",
        icon: overlayIcons.rename,
        onPress: () => {
          openRenameDialog(tab);
        },
      },
      {
        text: "删除分组",
        icon: overlayIcons.remove,
        onPress: () => {
          confirmDeleteTab(tab);
        },
      },
    ]);
  }

  function confirmDeleteTab(tab: FollowGroupTab) {
    const tagid = tab.tagid;
    if (tagid === null || tagid <= 0) {
      return;
    }
    Alert.alert("删除分组", `删除「${tab.name}」后，该分组下的 UP 会回到默认分组。`, [
      { text: "取消", style: "cancel" },
      {
        text: "删除",
        style: "destructive",
        onPress: () => {
          void removeTab(tagid, tab.name);
        },
      },
    ]);
  }

  async function removeTab(tagid: number, name: string) {
    if (!assertAccount()) {
      return;
    }
    setDeletingGroup({ tagid, name });
    try {
      await deleteTag(tagid);
      if (selectedKey === tagTabKey(tagid)) {
        setSelectedKey(ALL_TAB_KEY);
      }
      showToast(`已删除分组「${name}」`);
    } catch (cause) {
      const error = toError(cause, "删除分组失败，请稍后重试");
      if (
        handleLoginRequiredError(error, "请先登录 B站后重新操作", {
          session: { account, logout: sessionActions.logout },
        })
      ) {
        return;
      }
      showToast(
        error instanceof BilibiliSessionChangedError ? "登录状态已改变，请重新操作" : error.message,
      );
    } finally {
      setDeletingGroup(null);
    }
  }

  async function submitEditor(name: string) {
    if (!editor || saving || !assertAccount()) {
      return;
    }
    setSaving(true);
    setEditorError(null);
    try {
      if (editor.mode === "create") {
        const created = await createTag(name);
        markVisited(tagTabKey(created.tagid));
        setSelectedKey(tagTabKey(created.tagid));
        showToast(`已新建分组「${name}」`);
      } else {
        await renameTag(editor.tagid, name);
        showToast(`已重命名为「${name}」`);
      }
      setEditor(null);
    } catch (cause) {
      const error = toError(cause, "分组操作失败，请稍后重试");
      if (
        handleLoginRequiredError(error, "请先登录 B站后重新操作", {
          session: { account, logout: sessionActions.logout },
        })
      ) {
        setEditor(null);
        return;
      }
      if (error instanceof BilibiliSessionChangedError) {
        setEditor(null);
        showToast("登录状态已改变，请重新操作");
        return;
      }
      setEditorError(error);
    } finally {
      setSaving(false);
    }
  }

  async function submitGroups(tagids: number[]) {
    const target = groupTarget;
    if (!target) {
      return;
    }
    await setUpGroups(target.mid, tagids);
    setGroupTarget(null);
    showToast("已设置分组");
  }

  function refreshTags() {
    return tags.mutate().catch(() => undefined);
  }

  const visitedKeySet = new Set(visitedKeys);

  return (
    <View className="flex-1">
      <FollowGroupTabs
        tabs={tabs}
        selectedKey={activeTab.key}
        disabled={false}
        onSelect={selectTab}
        onLongPress={handleLongPressTab}
        onCreate={openCreateDialog}
      />
      <PagerView
        ref={pagerRef}
        style={{ flex: 1 }}
        initialPage={activeIndex}
        onPageSelected={({ nativeEvent }) => {
          handlePageSelected(nativeEvent.position);
        }}
        onPageScrollStateChanged={({ nativeEvent }) => {
          // 用户重新接管手势时清掉程序化切页的目标，避免后续页码被误忽略
          if (nativeEvent.pageScrollState === "dragging") {
            pagerTargetRef.current = null;
          }
        }}
      >
        {tabs.map((tab) => (
          <View key={tab.key} collapsable={false} className="flex-1">
            {visitedKeySet.has(tab.key) ? (
              tab.tagid === null ? (
                <AllUpList specialMids={specialFollowUps.data} onSetGroups={setGroupTarget} />
              ) : (
                <GroupUpList
                  tagid={tab.tagid}
                  specialMids={specialFollowUps.data}
                  onSetGroups={setGroupTarget}
                  onRefreshTags={refreshTags}
                />
              )
            ) : null}
          </View>
        ))}
      </PagerView>
      {editor ? (
        <GroupNameDialog
          mode={editor.mode}
          initialName={editor.mode === "rename" ? editor.name : ""}
          saving={saving}
          error={editorError}
          onClose={closeEditor}
          onSubmit={(name) => {
            void submitEditor(name);
          }}
        />
      ) : null}
      {groupTarget ? (
        <SetUpGroupDialog
          key={`${groupTarget.mid}`}
          up={groupTarget}
          groups={selectableTags}
          onClose={() => {
            setGroupTarget(null);
          }}
          onSubmit={submitGroups}
          onLoginRequired={(error) => {
            setGroupTarget(null);
            requestRelogin(error);
          }}
        />
      ) : null}
      {deletingGroup ? (
        <Dialog className="w-[70%] max-w-xs" visible>
          <Dialog.Loading />
          <Text className={`pb-4 text-center ${theme.text.secondary}`}>
            正在删除分组「{deletingGroup.name}」…
          </Text>
        </Dialog>
      ) : null}
    </View>
  );
}

export default FollowList;
