import { useRoute } from "@react-navigation/native";
import { useEffect } from "react";

import { clearSentryRouteDetail, setSentryRouteDetail } from "@/config/sentry-context";
import type { SentryResourceContext } from "@/config/sentry-context.types";

/**
 * 为当前路由实例绑定运行时补充的 Sentry 资源上下文（按 route.key 隔离，避免多层页面栈互串）。
 */
export function useSentryRouteContext(detail: SentryResourceContext | null) {
  const route = useRoute();
  const routeKey = route.key;

  useEffect(() => {
    setSentryRouteDetail(routeKey, detail);
  }, [routeKey, detail]);

  useEffect(() => {
    return () => {
      clearSentryRouteDetail(routeKey);
    };
  }, [routeKey]);
}
