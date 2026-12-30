import { bindings, defineConfig, exports } from "@cloudflare/config";

export default defineConfig({
  worker: {
    name: "ghosted-game",
    compatibilityDate: "2026-10-06",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint: "./worker/index.ts",
    assets: {
      notFoundHandling: "single-page-application",
      runWorkerFirst: ["/api/*", "/ws/*"],
    },
    exports: {
      GameRoomDO: exports.durableObject({ storage: "sqlite" }),
      LobbyRegistryDO: exports.durableObject({ storage: "sqlite" }),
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
    },
  },
});
