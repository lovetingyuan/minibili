import { Divider } from "@/components/Divider";
import useResponsiveLayout from "@/hooks/useResponsiveLayout";
import useUpdateNavigationOptions from "@/hooks/useUpdateNavigationOptions";
import { EXPANDED_MIN_WIDTH, READING_MAX_WIDTH } from "@/utils/responsive";
import { ScrollView, View } from "react-native";

import Header from "./Banner";
import AutoPlaySetting from "./AutoPlaySetting";
import DanmakuOpacitySetting from "./DanmakuOpacitySetting";
import BlackTags from "./BlackTags";
import Blacklist from "./Blacklist";
import Feedback from "./Feedback";
import LibraryLinks from "./LibraryLinks";
import SettingsSync from "./SettingsSync";
import SortCate from "./SortCate";
import Version from "./Version";
import { headerRight, headerTitle } from "./Header";

function About() {
  const { isTabletLayout, tabContentWidth } = useResponsiveLayout();
  const useTwoColumns = tabContentWidth >= EXPANDED_MIN_WIDTH;

  useUpdateNavigationOptions({
    headerRight,
    headerTitle,
  });

  if (useTwoColumns) {
    return (
      <ScrollView contentContainerClassName="px-6 py-6 pb-10">
        <View className="w-full flex-row items-start gap-8 self-center" style={{ maxWidth: 1080 }}>
          <View className="min-w-0 flex-1">
            <Header />
            <View className="gap-2">
              <Version />
              <Feedback />
              <SettingsSync />
            </View>
            <Divider className="my-4" />
            <LibraryLinks />
          </View>
          <View className="min-w-0 flex-1">
            <AutoPlaySetting />
            <Divider className="my-4" />
            <DanmakuOpacitySetting />
            <Divider className="my-4" />
            <BlackTags />
            <Blacklist />
            <SortCate />
            <View className="h-10" />
          </View>
        </View>
      </ScrollView>
    );
  }

  return (
    <ScrollView contentContainerClassName="p-5 pb-10">
      <View
        className="w-full self-center"
        style={isTabletLayout ? { maxWidth: READING_MAX_WIDTH } : undefined}
      >
        <Header />
        <View className="gap-2">
          <Version />
          <Feedback />
          <SettingsSync />
        </View>
        <Divider className="my-4" />
        <LibraryLinks />
        <Divider className="my-4" />
        <AutoPlaySetting />
        <Divider className="my-4" />
        <DanmakuOpacitySetting />
        <Divider className="my-4" />
        <BlackTags />
        <Blacklist />
        <SortCate />
        <View className="h-10" />
      </View>
    </ScrollView>
  );
}

export default About;
