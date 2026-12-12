import { File, FileMode } from "expo-file-system";
import { AppState } from "react-native";

import type { AppUpdateFailureStage } from "./types";

const ZIP_MAGIC_BYTES = [0x50, 0x4b, 0x03, 0x04] as const;

export class AppUpdateError extends Error {
  readonly stage: AppUpdateFailureStage;
  readonly userMessage: string;
  readonly causeError: unknown;

  constructor(stage: AppUpdateFailureStage, userMessage: string, causeError?: unknown) {
    super(
      causeError instanceof Error
        ? `[app-update:${stage}] ${causeError.message}`
        : `[app-update:${stage}] ${userMessage}`,
    );
    this.name = "AppUpdateError";
    this.stage = stage;
    this.userMessage = userMessage;
    this.causeError = causeError;
  }
}

export function delay(ms: number) {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });
}

export function waitForAppActive(timeoutMs: number) {
  if (AppState.currentState === "active") {
    return Promise.resolve(true);
  }
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const subscription = AppState.addEventListener("change", (nextState) => {
      if (nextState === "active" && !settled) {
        settled = true;
        clearTimeout(timer);
        subscription.remove();
        resolve(true);
      }
    });
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        subscription.remove();
        resolve(false);
      }
    }, timeoutMs);
  });
}

/**
 * APK 本质是 ZIP 包，读取前 4 字节魔数（PK\x03\x04）即可拦截空文件或 HTML 错误页，
 * 避免整包读入内存导致 100MB+ 大文件 OOM。
 */
export function hasValidApkHeader(file: File) {
  if (!file.exists || file.size < ZIP_MAGIC_BYTES.length) {
    return false;
  }
  try {
    const handle = file.open(FileMode.ReadOnly);
    try {
      const header = handle.readBytesSync(ZIP_MAGIC_BYTES.length);
      return (
        header.length === ZIP_MAGIC_BYTES.length &&
        ZIP_MAGIC_BYTES.every((byte, index) => header[index] === byte)
      );
    } finally {
      handle.close();
    }
  } catch {
    return false;
  }
}

export function describeDownloadError(error: unknown) {
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  if (message.includes("timeout") || message.includes("timed out")) {
    return "下载超时，请检查网络后重试";
  }
  if (message.includes("http 404")) {
    return "安装包暂不可用，请稍后重试";
  }
  if (message.includes("http 5") || message.includes("http 4")) {
    return "下载服务响应异常，请稍后重试";
  }
  if (
    message.includes("socket") ||
    message.includes("reset") ||
    message.includes("broken pipe") ||
    message.includes("eof") ||
    message.includes("abort")
  ) {
    return "下载连接中断，请保持应用在前台重试";
  }
  return "新版下载失败，请检查网络后重试";
}
