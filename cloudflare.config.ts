import { bindings, defineConfig, exports } from "@cloudflare/config";

export default defineConfig({
  worker: {
    name: "ghosted-game",
    compatibilityDate: "2026-10-06",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint: "./worker/index.ts",
    assets: {
      notFoundHandling: "single-page-application",
      runWorkerFirst: ["/api/*", "/ws/*", "/privacy", "/terms"],
    },
    exports: {
      GameRoomDO: exports.durableObject({ storage: "sqlite" }),
      LobbyRegistryDO: exports.durableObject({ storage: "sqlite" }),
      UserProfileDO: exports.durableObject({ storage: "sqlite" }),
    },
    env: {
      GAME_ROOMS: bindings.durableObject({
        worker: "ghosted-game",
        exportName: "GameRoomDO",
      }),
      LOBBY_REGISTRY: bindings.durableObject({
        worker: "ghosted-game",
        exportName: "LobbyRegistryDO",
      }),
      USER_PROFILES: bindings.durableObject({
        worker: "ghosted-game",
        exportName: "UserProfileDO",
      }),
      GOOGLE_CLIENT_ID: bindings.secret(),
      GOOGLE_CLIENT_SECRET: bindings.secret(),
      AUTH_SESSION_SECRET: bindings.secret(),
    },
  },
});
