import { useSyncExternalStore } from "react";

import { getAppUpdateDownloadSnapshot, subscribeAppUpdateDownload } from "./controller";

export function useAppUpdateDownload() {
  return useSyncExternalStore(subscribeAppUpdateDownload, getAppUpdateDownloadSnapshot);
}
