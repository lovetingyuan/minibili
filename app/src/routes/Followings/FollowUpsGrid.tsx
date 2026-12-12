import { FlatList, View } from "react-native";

import useResponsiveLayout from "@/hooks/useResponsiveLayout";
import type { UpInfo } from "@/types";
import { resolveFollowGridColumns } from "@/utils/responsive";

import FollowItem from "./FollowItem";
import type { FollowUpsGridProps } from "./FollowGroups.types";

export default function FollowUpsGrid({
  ups,
  specialMids,
  onSetGroups,
  refreshing,
  onRefresh,
  onEndReached,
  onEndReachedThreshold = 1,
  emptyContent,
  footer,
}: FollowUpsGridProps) {
  const { tabContentWidth } = useResponsiveLayout();
  const columns = resolveFollowGridColumns(tabContentWidth);
  const rest = ups.length ? columns - (ups.length % columns) : 0;
  const data: (UpInfo | null)[] = rest
    ? [...ups, ...Array.from({ length: rest }, () => null)]
    : [...ups];

  return (
    <FlatList
      data={data}
      keyExtractor={(item, index) => (item ? `${item.mid}` : `filler-${index}`)}
      renderItem={({ item }) =>
        item ? (
          <FollowItem
            item={item}
            highlight={specialMids?.has(String(item.mid))}
            onSetGroups={onSetGroups}
          />
        ) : (
          <View className="flex-1" />
        )
      }
      numColumns={columns}
      key={columns} // FlatList 不支持直接更改 columns
      persistentScrollbar
      contentContainerClassName="pt-6"
      columnWrapperClassName="px-3"
      refreshing={refreshing}
      onRefresh={onRefresh}
      onEndReached={onEndReached}
      onEndReachedThreshold={onEndReachedThreshold}
      ListEmptyComponent={emptyContent}
      ListFooterComponent={footer ?? undefined}
    />
  );
}
