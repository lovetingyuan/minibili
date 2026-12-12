import type { NavigableWebViewProps } from "@/components/NavigableWebView.types";

export type BilibiliWebViewProps = NavigableWebViewProps;

export type BilibiliWebViewPreparation = {
  ready: boolean;
  error: string | null;
};
