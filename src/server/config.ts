import { config as loadEnv } from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
loadEnv({ path: path.join(rootDir, ".env") });

export const config = {
  rootDir,
  port: Number(process.env.PORT ?? 8787),
  /** Comma-separated usernames granted admin on login */
  adminUsers: (process.env.ADMIN_USERS ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean),
  dataDir: process.env.AIDND_DATA_DIR
    ? path.resolve(process.env.AIDND_DATA_DIR)
    : path.join(rootDir, "data"),
  omlx: {
    apiKey: process.env.OMLX_API_KEY ?? "",
    baseUrl: process.env.OMLX_BASE_URL ?? "http://127.0.0.1:6969/v1",
    model: process.env.OMLX_MODEL ?? "Inkling 2 Mini",
    timeoutMs: Number(process.env.OMLX_TIMEOUT_MS ?? 600_000),
    /**
     * Reasoning models (Qwen3.x) burn the token budget on chain-of-thought and
     * return an empty `content` for short roleplay replies. This disables that
     * via chat_template_kwargs.enable_thinking; non-reasoning models ignore it.
     */
    disableThinking:
      (process.env.OMLX_DISABLE_THINKING ?? "true").toLowerCase() !== "false",
  },
  isProd: process.env.NODE_ENV === "production",
} as const;

export function assertOmlxConfigured(): void {
  if (!config.omlx.apiKey) {
    throw new Error(
      "OMLX_API_KEY is not set. Export it in your shell or add it to a .env file.",
    );
  }
}
