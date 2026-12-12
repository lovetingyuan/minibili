export type AppUpdateDownloadInput = {
  githubDownloadUrl: string;
  fallbackDownloadUrl: string;
  releaseName: string;
  version: string;
};

export type AppUpdateDownloadSourceKind = "github" | "server";

export type AppUpdateDownloadSource = {
  kind: AppUpdateDownloadSourceKind;
  url: string;
};

export type AppUpdateDownloadSourcesResult = {
  sources: AppUpdateDownloadSource[];
  expectedBytes: number | null;
};

export type AppUpdateFailureStage = "download" | "verify" | "install";

export type AppUpdateDownloadStartResult = "started" | "busy" | "unsupported";

export type AppUpdateDownloadState = {
  version: string;
  /** 下载进度百分比（0~100）；总大小未知且已开始传输时为 null */
  percent: number | null;
};

export type AppUpdateNotificationContent = {
  title: string;
  body: string;
};
