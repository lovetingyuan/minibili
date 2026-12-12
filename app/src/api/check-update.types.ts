import type { z } from "zod";

import type { appReleaseSchema } from "./check-update.schema";

export type AppRelease = z.infer<typeof appReleaseSchema>;

export type AvailableAppUpdate = {
  release: AppRelease;
  currentVersion: string;
  latestVersion: string;
  /** 自建服务端中转下载地址（用于复制链接、浏览器兜底与 GitHub 不可达时回退） */
  downloadLink: string;
  /** GitHub Release 原生 APK 下载地址 */
  githubDownloadUrl: string;
};
