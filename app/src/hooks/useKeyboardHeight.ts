import { useEffect, useState } from "react";
import { Keyboard, useWindowDimensions } from "react-native";

import type { KeyboardFrame } from "./useKeyboardHeight.helpers";
import { getKeyboardOverlap } from "./useKeyboardHeight.helpers";

const SHOW_EVENT = process.env.EXPO_OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
const HIDE_EVENT = process.env.EXPO_OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";

/**
 * 键盘遮挡窗口底部的高度，键盘收起时为 0。
 *
 * 该值可直接作为贴底浮层的 paddingBottom，把内容整体抬到键盘上方
 * （仅在浮层底边与窗口底边对齐时成立）。
 */
export default function useKeyboardHeight() {
  const [frame, setFrame] = useState<KeyboardFrame | null>(() => Keyboard.metrics() ?? null);
  const { height: windowHeight } = useWindowDimensions();

  useEffect(() => {
    const showSubscription = Keyboard.addListener(SHOW_EVENT, (event) => {
      setFrame(event.endCoordinates);
    });
    const hideSubscription = Keyboard.addListener(HIDE_EVENT, () => {
      setFrame(null);
    });

    return () => {
      showSubscription.remove();
      hideSubscription.remove();
    };
  }, []);

  return frame ? getKeyboardOverlap(frame, windowHeight) : 0;
}
