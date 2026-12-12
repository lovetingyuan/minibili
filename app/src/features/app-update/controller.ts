import { captureException } from "@sentry/react-native";
import { Directory, DownloadTask, File, Paths } from "expo-file-system";
import type { DownloadProgress } from "expo-file-system";
import * as IntentLauncher from "expo-intent-launcher";
import * as KeepAwake from "expo-keep-awake";
import { Alert, AppState, Linking } from "react-native";

import { enqueueToast } from "@/features/toast";
import { formatDownloadProgress, resolveDownloadSpeed } from "@/features/video-download/format";

import {
  AppUpdateError,
  delay,
  describeDownloadError,
  hasValidApkHeader,
  waitForAppActive,
} from "./helpers";
import {
  ensureAppUpdateNotificationPermission,
  finishAppUpdateNotification,
  showAppUpdateNotification,
} from "./notifications";
import { resolveAppUpdateDownloadSources } from "./sources";
import type {
  AppUpdateDownloadInput,
  AppUpdateDownloadSource,
  AppUpdateDownloadSourceKind,
  AppUpdateDownloadStartResult,
  AppUpdateDownloadState,
} from "./types";

const APP_UPDATE_DIRECTORY_NAME = "app-updates";
const APP_UPDATE_KEEP_AWAKE_TAG = "app-update-download";
const APP_UPDATE_PROGRESS_INTERVAL_MS = 500;
const APK_MIME_TYPE = "application/vnd.android.package-archive";
const FLAG_GRANT_READ_URI_PERMISSION = 1;
const MAX_ATTEMPTS_PER_SOURCE = 3;
const MAX_BACKGROUND_RESUMES = 5;
const RETRY_DELAYS_MS = [1500, 3000] as const;
const FOREGROUND_WAIT_TIMEOUT_MS = 10 * 60 * 1000;

type ActiveAppUpdateDownload = {
  task: DownloadTask | null;
};

let activeDownload: ActiveAppUpdateDownload | null = null;
let downloadState: AppUpdateDownloadState | null = null;
const listeners = new Set<() => void>();

function emitDownloadState() {
  listeners.forEach((listener) => listener());
}

function setDownloadState(next: AppUpdateDownloadState | null) {
  if (
    downloadState === next ||
    (downloadState !== null &&
      next !== null &&
      downloadState.version === next.version &&
      downloadState.percent === next.percent)
  ) {
    return;
  }
  downloadState = next;
  emitDownloadState();
}

function resolveDownloadPercent(bytesWritten: number, totalBytes: number): number | null {
  if (totalBytes > 0) {
    return Math.min(100, Math.max(0, Math.floor((bytesWritten / totalBytes) * 100)));
  }
  return bytesWritten > 0 ? null : 0;
}

export function subscribeAppUpdateDownload(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getAppUpdateDownloadSnapshot() {
  return downloadState;
}

function deleteQuietly(target: File | Directory) {
  try {
    target.delete();
  } catch {
    // 缓存清理失败不覆盖下载或安装结果
  }
}

function getUpdateDirectory() {
  const directory = new Directory(Paths.cache, APP_UPDATE_DIRECTORY_NAME);
  directory.create({ intermediates: true, idempotent: true });
  return directory;
}

function prepareDownloadDirectory(preserveFileName?: string) {
  const directory = getUpdateDirectory();
  for (const entry of directory.list()) {
    if (preserveFileName && entry instanceof File && entry.name === preserveFileName) {
      continue;
    }
    deleteQuietly(entry);
  }
  return directory;
}

/**
 * 应用启动时清掉上次安装留下的 APK。
 * 不能在下发安装意图后立刻删除：系统安装器是异步读文件的，删早了会解析失败。
 */
export function cleanupAppUpdateCache() {
  if (process.env.EXPO_OS !== "android") {
    return;
  }
  prepareDownloadDirectory();
}

function buildApkFileName(releaseName: string) {
  return `${releaseName.replace(/[^a-zA-Z0-9._-]/g, "-")}.apk`;
}

function openFallbackInBrowser(url: string) {
  void Linking.openURL(url).catch(() => {
    enqueueToast("无法打开浏览器，请在更新弹窗复制链接", false);
  });
}

async function downloadFromSource(options: {
  request: ActiveAppUpdateDownload;
  source: AppUpdateDownloadSource;
  partFile: File;
  title: string;
  notifyEnabled: boolean;
  onProgress: (progress: DownloadProgress) => void;
}) {
  const { request, source, partFile, title, notifyEnabled, onProgress } = options;
  let attempt = 0;
  let backgroundResumes = 0;
  let lastError: unknown = null;
  let observedTotalBytes = 0;

  const trackProgress = (progress: DownloadProgress) => {
    if (progress.totalBytes > 0) {
      observedTotalBytes = Math.max(observedTotalBytes, progress.totalBytes);
    }
    onProgress(progress);
  };

  while (attempt < MAX_ATTEMPTS_PER_SOURCE) {
    const resumeOffset = partFile.exists && partFile.size > 0 ? partFile.size : 0;
    const task =
      resumeOffset > 0
        ? DownloadTask.fromSavable(
            {
              url: source.url,
              fileUri: partFile.uri,
              isDirectory: false,
              resumeData: String(resumeOffset),
            },
            { onProgress: trackProgress },
          )
        : File.createDownloadTask(source.url, partFile, { onProgress: trackProgress });

    request.task = task;
    try {
      await (resumeOffset > 0 ? task.resumeAsync() : task.downloadAsync());
      const currentSize = partFile.exists ? partFile.size : 0;
      if (currentSize <= 0) {
        throw new Error("下载文件为空");
      }
      if (observedTotalBytes > 0 && currentSize < observedTotalBytes) {
        throw new Error("下载连接提前结束");
      }
      return observedTotalBytes;
    } catch (error) {
      lastError = error;
      if (AppState.currentState !== "active" && backgroundResumes < MAX_BACKGROUND_RESUMES) {
        backgroundResumes += 1;
        if (notifyEnabled) {
          void showAppUpdateNotification({
            title: `${title} 下载已暂停`,
            body: "切回 MiniBili 后将自动继续下载",
          });
        }
        const becameActive = await waitForAppActive(FOREGROUND_WAIT_TIMEOUT_MS);
        if (!becameActive) {
          throw error;
        }
        continue;
      }

      attempt += 1;
      if (attempt < MAX_ATTEMPTS_PER_SOURCE) {
        await delay(RETRY_DELAYS_MS[attempt - 1] ?? 3000);
      }
    } finally {
      if (request.task === task) {
        request.task = null;
      }
      task.release();
    }
  }

  throw lastError ?? new Error("下载失败");
}

async function runAppUpdateDownload(
  request: ActiveAppUpdateDownload,
  input: AppUpdateDownloadInput,
) {
  const title = `MiniBili ${input.version}`;
  const apkFileName = buildApkFileName(input.releaseName);
  const directory = prepareDownloadDirectory(apkFileName);
  const finalFile = new File(directory, apkFileName);
  const partFile = new File(directory, `${apkFileName}.part`);

  let bytesWritten = 0;
  let totalBytes = 0;
  let speed = 0;
  let lastEmitAt = 0;
  let lastSampleAt = Date.now();
  let lastSampleBytes = 0;
  let notifyEnabled = false;
  let activeSourceKind: AppUpdateDownloadSourceKind | null = null;
  let keepAwakeActive = false;

  function publish(progress: DownloadProgress, force = false) {
    bytesWritten = progress.bytesWritten;
    if (progress.totalBytes > 0) {
      totalBytes = progress.totalBytes;
    }

    const now = Date.now();
    if (!force && now - lastEmitAt < APP_UPDATE_PROGRESS_INTERVAL_MS) {
      return;
    }
    speed = resolveDownloadSpeed({
      previousBytes: lastSampleBytes,
      previousTime: lastSampleAt,
      bytesWritten,
      time: now,
    });
    lastSampleBytes = bytesWritten;
    lastSampleAt = now;
    lastEmitAt = now;

    setDownloadState({
      version: input.version,
      percent: resolveDownloadPercent(bytesWritten, totalBytes),
    });

    if (notifyEnabled) {
      void showAppUpdateNotification({
        title: `${title} 下载中`,
        body: formatDownloadProgress({ bytesWritten, totalBytes, speed }),
      });
    }
  }

  try {
    notifyEnabled = await ensureAppUpdateNotificationPermission();

    if (hasValidApkHeader(finalFile)) {
      setDownloadState({ version: input.version, percent: 100 });
      enqueueToast("安装包已就绪，正在打开安装程序", false);
    } else {
      deleteQuietly(finalFile);
      deleteQuietly(partFile);

      enqueueToast(
        notifyEnabled
          ? "开始下载，请尽量保持应用在前台（可在通知栏查看进度）"
          : "开始下载，请尽量保持应用在前台",
        false,
      );
      if (notifyEnabled) {
        void showAppUpdateNotification({
          title: `${title} 准备下载`,
          body: "正在检测下载线路…",
        });
      }

      await KeepAwake.activateKeepAwakeAsync(APP_UPDATE_KEEP_AWAKE_TAG)
        .then(() => {
          keepAwakeActive = true;
        })
        .catch(() => undefined);

      const { sources, expectedBytes } = await resolveAppUpdateDownloadSources(input);
      if (expectedBytes) {
        totalBytes = expectedBytes;
      }

      let downloaded = false;
      let downloadTotalBytes = expectedBytes ?? 0;
      let lastDownloadError: unknown = null;

      for (const source of sources) {
        activeSourceKind = source.kind;
        bytesWritten = 0;
        lastSampleBytes = 0;
        lastSampleAt = Date.now();
        lastEmitAt = 0;
        publish({ bytesWritten: 0, totalBytes }, true);

        try {
          const observedTotal = await downloadFromSource({
            request,
            source,
            partFile,
            title,
            notifyEnabled,
            onProgress: (progress) => publish(progress),
          });
          if (observedTotal > 0) {
            downloadTotalBytes = observedTotal;
          }
          downloaded = true;
          break;
        } catch (error) {
          lastDownloadError = error;
          deleteQuietly(partFile);
        }
      }

      if (!downloaded) {
        throw new AppUpdateError(
          "download",
          describeDownloadError(lastDownloadError),
          lastDownloadError,
        );
      }

      if (
        !partFile.exists ||
        partFile.size <= 0 ||
        (downloadTotalBytes > 0 && partFile.size < downloadTotalBytes) ||
        !hasValidApkHeader(partFile)
      ) {
        deleteQuietly(partFile);
        throw new AppUpdateError("verify", "安装包校验失败，请稍后重试");
      }

      await partFile.move(finalFile, { overwrite: true });
      setDownloadState({ version: input.version, percent: 100 });
    }

    if (keepAwakeActive) {
      keepAwakeActive = false;
      void KeepAwake.deactivateKeepAwake(APP_UPDATE_KEEP_AWAKE_TAG).catch(() => undefined);
    }

    if (AppState.currentState !== "active") {
      if (notifyEnabled) {
        await showAppUpdateNotification({
          title: `${title} 下载完成`,
          body: "切回 MiniBili 后将自动打开安装程序",
        });
      }
      const becameActive = await waitForAppActive(FOREGROUND_WAIT_TIMEOUT_MS);
      if (!becameActive) {
        if (notifyEnabled) {
          await finishAppUpdateNotification({
            title: `${title} 下载完成`,
            body: "再次点击「下载新版」即可直接安装",
          });
        }
        return;
      }
    }

    if (notifyEnabled) {
      await finishAppUpdateNotification({
        title: `${title} 下载完成`,
        body: "正在打开安装程序…",
      });
    }

    try {
      await IntentLauncher.startActivityAsync("android.intent.action.VIEW", {
        data: finalFile.contentUri,
        type: APK_MIME_TYPE,
        flags: FLAG_GRANT_READ_URI_PERMISSION,
      });
    } catch (error) {
      throw new AppUpdateError(
        "install",
        "无法打开安装程序，请检查「安装未知应用」权限后重试",
        error,
      );
    }
  } catch (error) {
    const appError =
      error instanceof AppUpdateError
        ? error
        : new AppUpdateError("download", describeDownloadError(error), error);

    captureException(appError.causeError ?? appError, {
      tags: {
        feature: "app-update",
        stage: appError.stage,
      },
      extra: {
        version: input.version,
        releaseName: input.releaseName,
        sourceKind: activeSourceKind,
        bytesWritten,
        totalBytes,
        appState: AppState.currentState,
        userMessage: appError.userMessage,
      },
    });

    if (notifyEnabled) {
      await finishAppUpdateNotification({
        title: `${title} 更新失败`,
        body: appError.userMessage,
      });
    }

    if (appError.stage !== "install" && AppState.currentState === "active") {
      Alert.alert("新版下载失败", `${appError.userMessage}，也可以改用浏览器下载。`, [
        { text: "取消", style: "cancel" },
        {
          text: "浏览器下载",
          onPress: () => openFallbackInBrowser(input.fallbackDownloadUrl),
        },
      ]);
    } else {
      enqueueToast(appError.userMessage, false);
    }
  } finally {
    if (keepAwakeActive) {
      void KeepAwake.deactivateKeepAwake(APP_UPDATE_KEEP_AWAKE_TAG).catch(() => undefined);
    }
    request.task?.release();
    request.task = null;
    if (activeDownload === request) {
      activeDownload = null;
      setDownloadState(null);
    }
  }
}

export function startAppUpdateDownload(
  input: AppUpdateDownloadInput,
): AppUpdateDownloadStartResult {
  if (process.env.EXPO_OS !== "android") {
    return "unsupported";
  }
  if (activeDownload) {
    enqueueToast("新版正在下载", false);
    return "busy";
  }

  const request: ActiveAppUpdateDownload = { task: null };
  activeDownload = request;
  setDownloadState({ version: input.version, percent: 0 });
  void runAppUpdateDownload(request, input);
  return "started";
}
