import type { AppContext } from "../../types";

const GITHUB_REPO_URL = "https://github.com/lovetingyuan/minibili";
const RELEASES_FEED_URL = `${GITHUB_REPO_URL}/releases.atom`;
const LATEST_RELEASE_URL = `${GITHUB_REPO_URL}/releases/latest`;
const LATEST_TAG_PATTERN =
  /^(?:https:\/\/github\.com)?\/lovetingyuan\/minibili\/releases\/tag\/v(\d+(?:\.\d+)*)\/?$/;
const APK_CONTENT_TYPE = "application/vnd.android.package-archive";
const UPSTREAM_USER_AGENT = "MiniBili-Server";
const FORWARDED_REQUEST_HEADERS = [
  "range",
  "if-range",
  "if-none-match",
  "if-modified-since",
] as const;
const FORWARDED_RESPONSE_HEADERS = [
  "content-length",
  "content-range",
  "etag",
  "last-modified",
  "accept-ranges",
] as const;

interface ReleaseItem {
  changelog: string;
  date: string;
  version: string;
}

interface LatestApkTarget {
  apkUrl: string;
  fileName: string;
  version: string;
}

function decodeHtmlEntities(value: string) {
  return value
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&#39;", "'");
}

function extractTagContent(source: string, tagName: string) {
  const pattern = new RegExp(`<${tagName}\\b[^>]*>([\\s\\S]*?)<\\/${tagName}>`);
  return source.match(pattern)?.[1]?.trim() ?? "";
}

function stripHtml(value: string) {
  return value
    .replaceAll(/<br\s*\/?>/g, "\n")
    .replaceAll(/<\/li>\s*<li>/g, "\n")
    .replaceAll(/<[^>]+>/g, "")
    .trim();
}

function parseChangelog(content: string) {
  const decoded = decodeHtmlEntities(content);
  const items = Array.from(decoded.matchAll(/<li>([\s\S]*?)<\/li>/g), (match) =>
    stripHtml(match[1] ?? ""),
  )
    .map((item) => item.trim())
    .filter(Boolean);

  if (items.length > 0) {
    return items.join("\n");
  }

  return stripHtml(decoded);
}

export function parseReleasesFeed(feed: string): ReleaseItem[] {
  return Array.from(feed.matchAll(/<entry>([\s\S]*?)<\/entry>/g), (match) => match[1] ?? "")
    .map((entry) => ({
      changelog: parseChangelog(extractTagContent(entry, "content")),
      date: extractTagContent(entry, "updated"),
      version: decodeHtmlEntities(extractTagContent(entry, "title")),
    }))
    .filter((release) => release.version.length > 0);
}

async function handleGetReleases(c: AppContext) {
  const response = await fetch(RELEASES_FEED_URL, {
    headers: {
      Accept: "application/atom+xml, application/xml;q=0.9, text/xml;q=0.8",
    },
  });

  if (!response.ok) {
    return new Response(
      JSON.stringify({
        code: response.status,
        message: "Failed to fetch releases",
      }),
      {
        headers: {
          "Content-Type": "application/json",
        },
        status: response.status,
      },
    );
  }

  const payload = parseReleasesFeed(await response.text());

  return c.json({
    code: 0,
    data: payload,
    message: "ok",
  });
}

function parseLatestVersionFromLocation(location: string | null) {
  if (!location) {
    return null;
  }
  const normalized = location.split(/[?#]/, 1)[0] ?? "";
  return LATEST_TAG_PATTERN.exec(normalized)?.[1] ?? null;
}

async function resolveLatestReleaseApk(): Promise<
  { ok: true; target: LatestApkTarget } | { ok: false; status: 404 | 502; message: string }
> {
  let response: Response;
  try {
    response = await fetch(LATEST_RELEASE_URL, {
      method: "HEAD",
      redirect: "manual",
      headers: {
        "User-Agent": UPSTREAM_USER_AGENT,
      },
    });
  } catch (error) {
    console.error(
      JSON.stringify({
        message: "failed to resolve latest release",
        error: error instanceof Error ? error.message : String(error),
      }),
    );
    return { ok: false, status: 502, message: "Failed to resolve latest release" };
  }

  void response.body?.cancel();

  if (response.status === 404) {
    return { ok: false, status: 404, message: "No published release found" };
  }

  const version = parseLatestVersionFromLocation(response.headers.get("location"));
  if (!version) {
    console.error(
      JSON.stringify({
        message: "unexpected latest release redirect",
        status: response.status,
        location: response.headers.get("location"),
      }),
    );
    return { ok: false, status: 502, message: "Failed to parse latest release version" };
  }

  const fileName = `minibili-${version}.apk`;
  return {
    ok: true,
    target: {
      version,
      fileName,
      apkUrl: `${GITHUB_REPO_URL}/releases/download/v${version}/${fileName}`,
    },
  };
}

async function handleDownloadLatestApk(c: AppContext) {
  const resolved = await resolveLatestReleaseApk();
  if (!resolved.ok) {
    return c.json(
      {
        code: resolved.status,
        message: resolved.message,
      },
      resolved.status,
    );
  }

  const { apkUrl, fileName, version } = resolved.target;
  const upstreamHeaders = new Headers({
    "User-Agent": UPSTREAM_USER_AGENT,
  });
  for (const name of FORWARDED_REQUEST_HEADERS) {
    const value = c.req.header(name);
    if (value) {
      upstreamHeaders.set(name, value);
    }
  }

  const method = c.req.method === "HEAD" ? "HEAD" : "GET";
  let upstreamResponse: Response;
  try {
    upstreamResponse = await fetch(apkUrl, {
      method,
      headers: upstreamHeaders,
      redirect: "follow",
    });
  } catch (error) {
    console.error(
      JSON.stringify({
        message: "failed to fetch latest release apk",
        version,
        error: error instanceof Error ? error.message : String(error),
      }),
    );
    return c.json({ code: 502, message: "Failed to download latest APK" }, 502);
  }

  if (upstreamResponse.status === 416) {
    void upstreamResponse.body?.cancel();
    const headers = new Headers();
    const contentRange = upstreamResponse.headers.get("content-range");
    if (contentRange) {
      headers.set("Content-Range", contentRange);
    }
    return new Response(null, { status: 416, headers });
  }

  if (!upstreamResponse.ok && upstreamResponse.status !== 304) {
    void upstreamResponse.body?.cancel();
    const status = upstreamResponse.status === 404 ? 404 : 502;
    console.error(
      JSON.stringify({
        message: "upstream apk response not ok",
        version,
        upstreamStatus: upstreamResponse.status,
      }),
    );
    return c.json(
      {
        code: status,
        message: status === 404 ? "Latest release APK not found" : "Failed to download latest APK",
      },
      status,
    );
  }

  const headers = new Headers();
  for (const name of FORWARDED_RESPONSE_HEADERS) {
    const value = upstreamResponse.headers.get(name);
    if (value) {
      headers.set(name, value);
    }
  }
  if (!headers.has("accept-ranges")) {
    headers.set("Accept-Ranges", "bytes");
  }
  headers.set("Content-Type", upstreamResponse.headers.get("content-type") ?? APK_CONTENT_TYPE);
  headers.set("Content-Disposition", `attachment; filename="${fileName}"`);
  headers.set("Cache-Control", "public, max-age=300");
  headers.set("X-Release-Version", `v${version}`);

  return new Response(method === "HEAD" || upstreamResponse.status === 304 ? null : upstreamResponse.body, {
    status: upstreamResponse.status,
    headers,
  });
}

export { handleDownloadLatestApk, handleGetReleases };
