import { useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { resolveResponsiveLayout } from "@/utils/responsive";
import type { ResponsiveLayout } from "@/utils/responsive.types";

export default function useResponsiveLayout(): ResponsiveLayout {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  return resolveResponsiveLayout(width, height, insets.left);
}
