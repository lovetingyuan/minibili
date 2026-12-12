import type { ComponentPropsWithRef } from "react";
import type WebView from "react-native-webview";

export type NavigableWebViewInstance = WebView<unknown>;

export type NavigableWebViewProps = ComponentPropsWithRef<typeof WebView<unknown>>;
