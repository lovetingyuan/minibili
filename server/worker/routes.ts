import { handleHealth } from "./handlers/app";
import { handleDownloadLatestApk, handleGetReleases } from "./handlers/api/releases";
import { handleSubmitFeedback } from "./handlers/api/feedback";
import { handleSyncUserData } from "./handlers/api/user-data";
import { handleUserOpen } from "./handlers/api/user-open";
import { handleShareHtmlRedirect, handleSharePage } from "./handlers/share";
import { handleUsersPage } from "./handlers/users";
import type { AppType } from "./types";

function registerRoutes(app: AppType) {
  app.get("/health", handleHealth);

  app.get("/share", handleSharePage);
  app.get("/share.html", handleShareHtmlRedirect);
  app.get("/users", handleUsersPage);

  app.get("/api/releases", handleGetReleases);
  app.on(["GET", "HEAD"], "/api/releases/latest/apk", handleDownloadLatestApk);
  app.post("/api/feedback", handleSubmitFeedback);
  app.post("/api/user-data/sync", handleSyncUserData);
  app.post("/api/users/open", handleUserOpen);
}

export { registerRoutes };
