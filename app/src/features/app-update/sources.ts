import type {
  AppUpdateDownloadInput,
  AppUpdateDownloadSource,
  AppUpdateDownloadSourcesResult,
} from "./types";

const GITHUB_PROBE_TIMEOUT_MS = 4500;

function parseContentLength(value: string | null) {
  if (!value) {
    return null;
  }
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/**
 * 通过 HEAD（跟随 302 到 release-assets CDN）检测 GitHub 原生 APK 下载链路的连通性。
 * 只测 github.com 不够，国内网络常见 github.com 返回 302 但 release-assets 被阻断。
 */
async function probeGithubApkReachability(url: string): Promise<{
  reachable: boolean;
  expectedBytes: number | null;
}> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GITHUB_PROBE_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: "HEAD",
      redirect: "follow",
      cache: "no-store",
      signal: controller.signal,
    });
    const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
    const reachable = response.ok && !contentType.includes("text/html");
    return {
      reachable,
      expectedBytes: reachable ? parseContentLength(response.headers.get("content-length")) : null,
    };
  } catch {
    return { reachable: false, expectedBytes: null };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 优先检测 GitHub Release 原生 APK 连通性：
 * - 可连通：优先走 GitHub 原生下载，失败时自动回退到自建服务端接口；
 * - 不可连通：直接走自建服务端接口。
 */
export async function resolveAppUpdateDownloadSources(
  input: AppUpdateDownloadInput,
): Promise<AppUpdateDownloadSourcesResult> {
  const serverSource: AppUpdateDownloadSource = {
    kind: "server",
    url: input.fallbackDownloadUrl,
  };
  const probe = await probeGithubApkReachability(input.githubDownloadUrl);
  if (probe.reachable) {
    return {
      sources: [
        { kind: "github", url: input.githubDownloadUrl },
        serverSource,
      ],
      expectedBytes: probe.expectedBytes,
    };
  }
  return {
    sources: [serverSource],
    expectedBytes: null,
  };
}
