import { View } from "react-native";

import { useStore } from "../../store";
import HotList from "./HotList";
import Ranks from "./Ranks";
import { videoListHeaderLeft, videoListHeaderRight } from "./Header";
import { useSentryRouteContext } from "@/hooks/useSentryRouteContext";
import useUpdateNavigationOptions from "@/hooks/useUpdateNavigationOptions";

function VideoList() {
  const { currentVideosCate } = useStore();
  useSentryRouteContext({
    type: "video_category",
    categoryRid: String(currentVideosCate.rid),
    categoryLabel: currentVideosCate.label,
  });
  useUpdateNavigationOptions({
    headerLeft: videoListHeaderLeft,
    headerTitle: "",
    headerRight: videoListHeaderRight,
  });

  return <View className="flex-1">{currentVideosCate.rid === -1 ? <HotList /> : <Ranks />}</View>;
}

export default VideoList;
