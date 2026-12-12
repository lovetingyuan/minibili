import { type RouteProp, useRoute } from "@react-navigation/native";
import * as Clipboard from "expo-clipboard";
import { EllipsisVertical, RotateCw } from "lucide-react-native";
import React from "react";
import { Share, View } from "react-native";

import { Button } from "@/components/Button";
import {
  Menu,
  MenuOption,
  MenuOptions,
  MenuTrigger,
  menuTriggerIconButtonStyles,
} from "@/components/Menu";
import { ThemedIcon } from "@/components/ThemedIcon";

import type { RootStackParamList } from "../../types";
import { showToast } from "../../utils";
import type { LiveHeaderRightProps } from "./live-playback.types";

export default HeaderRight;

function HeaderRight(props: LiveHeaderRightProps) {
  const [visible, setVisible] = React.useState(false);
  const route = useRoute<RouteProp<RootStackParamList, "Living">>();
  const { url, title } = route.params;
  const hideMenu = () => setVisible(false);

  const showMenu = () => setVisible(true);
  return (
    <View className="flex-row items-center gap-1">
      <Button
        type="clear"
        radius={18}
        buttonClassName="h-9 w-9 p-0"
        accessibilityLabel="刷新直播页"
        onPress={() => {
          hideMenu();
          props.reload();
        }}
      >
        <ThemedIcon icon={RotateCw} size={20} />
      </Button>
      <Menu opened={visible} onBackdropPress={hideMenu} onClose={hideMenu}>
        <MenuTrigger
          accessibilityRole="button"
          accessibilityLabel="更多操作"
          customStyles={menuTriggerIconButtonStyles}
          onPress={showMenu}
        >
          <ThemedIcon icon={EllipsisVertical} />
        </MenuTrigger>
        <MenuOptions>
          <MenuOption
            text={props.desktopMode ? "切换到手机版" : "切换到电脑版"}
            onSelect={() => {
              hideMenu();
              props.toggleDesktopMode();
            }}
          />
          <MenuOption
            text="刷新页面"
            onSelect={() => {
              hideMenu();
              props.reload();
            }}
          />
          <MenuOption
            text="复制链接"
            onSelect={() => {
              Clipboard.setStringAsync(url).then(() => {
                showToast(`已复制链接：${url}`);
                hideMenu();
              });
            }}
          />
          <MenuOption
            text="分享页面"
            onSelect={() => {
              hideMenu();
              Share.share({
                message: [title, url].filter(Boolean).join("\n"),
              });
            }}
          />
        </MenuOptions>
      </Menu>
    </View>
  );
}
