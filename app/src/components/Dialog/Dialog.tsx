import { NavigationContext } from "@react-navigation/native";
import { useContext, useEffect, useLayoutEffect, useState } from "react";
import { ActivityIndicator, BackHandler, Keyboard, Pressable, ScrollView, View } from "react-native";
import Animated, { FadeIn, SlideInDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/Button";
import { Text } from "@/components/Text";
import { theme } from "@/constants/colors.tw";
import useKeyboardHeight from "@/hooks/useKeyboardHeight";
import useLatest from "@/hooks/useLatest";
import useResolvedColor from "@/hooks/useResolvedColor";

import type {
  DialogActionsProps,
  DialogButtonProps,
  DialogLoadingProps,
  DialogOverlayProps,
  DialogProps,
  DialogTitleProps,
} from "./Dialog.types";
import { allocateDialogId, removeDialogPortal, upsertDialogPortal } from "./dialog-portal";

const defaultPanelClassName = `w-[90%] max-w-lg rounded-xl p-5 ${theme.background.overlay}`;
const defaultBackdropClassName = "bg-backdrop/40";

function DialogOverlay({
  animationType,
  backdropClassName,
  children,
  className,
  dismissOnBackdrop,
  onClose,
}: DialogOverlayProps) {
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  const onCloseRef = useLatest(onClose);
  const dismissible = onClose !== undefined;
  const canDismissOnBackdrop = dismissible && dismissOnBackdrop;

  // 弹窗走应用内 portal 渲染，不再有原生 Modal 的 onRequestClose；
  // 返回键统一收口到 onClose，onClose 缺省时吞掉返回键，避免冒泡到导航层。
  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      onCloseRef.current?.();
      return true;
    });
    return () => {
      subscription.remove();
    };
  }, [onCloseRef]);

  function handleBackdropPress() {
    Keyboard.dismiss();
    onCloseRef.current?.();
  }

  const backdropEntering = animationType === "none" ? undefined : FadeIn.duration(150);
  const panelEntering =
    animationType === "slide"
      ? SlideInDown.duration(200)
      : animationType === "fade"
        ? FadeIn.duration(150)
        : undefined;

  return (
    <View accessibilityViewIsModal className="absolute inset-0" importantForAccessibility="yes">
      <Animated.View entering={backdropEntering} className="absolute inset-0">
        <Pressable
          accessibilityLabel={dismissible ? "关闭弹窗" : undefined}
          accessibilityRole={dismissible ? "button" : undefined}
          className={`flex-1 ${backdropClassName}`}
          onPress={canDismissOnBackdrop ? handleBackdropPress : undefined}
        />
      </Animated.View>
      <View
        className="flex-1"
        pointerEvents="box-none"
        style={{
          paddingTop: insets.top,
          paddingBottom: Math.max(keyboardHeight, insets.bottom),
        }}
      >
        <ScrollView
          bounces={false}
          className="flex-1"
          contentContainerClassName="flex-grow items-center justify-center py-3"
          keyboardShouldPersistTaps="handled"
          overScrollMode="never"
          scrollEnabled={keyboardHeight > 0}
          showsVerticalScrollIndicator={false}
        >
          <Pressable
            accessible={false}
            className="absolute inset-0"
            onPress={canDismissOnBackdrop ? handleBackdropPress : undefined}
          />
          <Animated.View
            entering={panelEntering}
            className={`${defaultPanelClassName} ${className ?? ""}`}
          >
            {children}
          </Animated.View>
        </ScrollView>
      </View>
    </View>
  );
}

function DialogBase({
  animationType = "fade",
  backdropClassName = defaultBackdropClassName,
  children,
  className,
  dismissOnBackdrop = true,
  onClose,
  visible,
}: DialogProps) {
  const [dialogId] = useState(allocateDialogId);
  const screenNavigation = useContext(NavigationContext);

  // Android edge-to-edge 下原生 Modal 会创建独立 Window，既不触发 adjustResize，
  // 也收不到主窗口 ReactRootView 的 keyboardDidShow；改由主窗口内 portal 挂载，
  // 配合 useKeyboardHeight 把内容抬到键盘上方。
  useLayoutEffect(() => {
    if (!visible) {
      removeDialogPortal(dialogId);
      return;
    }

    upsertDialogPortal(
      dialogId,
      <NavigationContext.Provider value={screenNavigation}>
        <DialogOverlay
          animationType={animationType}
          backdropClassName={backdropClassName}
          className={className}
          dismissOnBackdrop={dismissOnBackdrop}
          onClose={onClose}
        >
          {children}
        </DialogOverlay>
      </NavigationContext.Provider>,
    );
  }, [
    animationType,
    backdropClassName,
    children,
    className,
    dialogId,
    dismissOnBackdrop,
    onClose,
    screenNavigation,
    visible,
  ]);

  useLayoutEffect(() => {
    return () => {
      removeDialogPortal(dialogId);
    };
  }, [dialogId]);

  return null;
}

function DialogTitle({ title, titleClassName }: DialogTitleProps) {
  // 对齐 RNE Dialog.Title：18 号字、加粗、下边距 10
  return <Text className={`mb-2.5 text-lg font-semibold ${titleClassName ?? ""}`}>{title}</Text>;
}

function DialogActions({ children, className }: DialogActionsProps) {
  return (
    <View className={`mt-2.5 flex-row-reverse flex-wrap justify-start ${className ?? ""}`}>
      {children}
    </View>
  );
}

function DialogButton({ titleClassName, ...props }: DialogButtonProps) {
  return (
    <Button
      {...props}
      containerStyle={{ width: "auto" }}
      style={{ marginLeft: 5 }}
      titleClassName={titleClassName}
      titleStyle={{ fontSize: 15, fontWeight: "500" }}
      type="clear"
    />
  );
}

function DialogLoading({ className }: DialogLoadingProps) {
  const color = useResolvedColor(theme.primary.accent);

  return (
    <View className={`items-center justify-center py-5 ${className ?? ""}`}>
      <ActivityIndicator color={color} size="large" />
    </View>
  );
}

export const Dialog = Object.assign(DialogBase, {
  Actions: DialogActions,
  Button: DialogButton,
  Loading: DialogLoading,
  Title: DialogTitle,
});
