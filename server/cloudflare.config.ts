import { bindings, defineConfig, exports } from "cf/config";

export default defineConfig({
  worker: {
    name: "minibili-server",
    compatibilityDate: "2026-03-17",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint: "worker/index.ts",
    observability: {
      enabled: true,
    },
    assets: {
      notFoundHandling: "single-page-application",
      runWorkerFirst: ["/api/*", "/health", "/share", "/share.html", "/users"],
    },
    env: {
      BILIBILI_PROXY_URL: bindings.text("https://bili-proxy-iota.vercel.app"),
      BILIBILI_PROXY_TOKEN: bindings.secret(),
      MINIBILI_MANAGEMENT_PASSWD: bindings.secret(),
      RESEND_API_KEY: bindings.secret(),
      DB: bindings.d1({
        name: "minibili",
        id: "228aee80-8352-45c5-8104-ff29c0fc5cc8",
      }),
      RATE_LIMIT_SYNC: bindings.rateLimit({
        namespace: "1001",
        simple: {
          limit: 60,
          period: 60,
        },
      }),
      RATE_LIMIT_SHARE: bindings.rateLimit({
        namespace: "1002",
        simple: {
          limit: 60,
          period: 60,
        },
      }),
      RATE_LIMIT_ADMIN: bindings.rateLimit({
        namespace: "1003",
        simple: {
          limit: 10,
          period: 60,
        },
      }),
      RATE_LIMIT_FEEDBACK: bindings.rateLimit({
        namespace: "1004",
        simple: {
          limit: 3,
          period: 60,
        },
      }),
    },
    exports: {
      UserStorage: exports.durableObject({
        state: "deleted",
      }),
      UserDirectory: exports.durableObject({
        state: "deleted",
      }),
    },
  },
});
