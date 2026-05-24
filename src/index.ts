import { buildApp } from "./composition.js";

async function main(): Promise<void> {
  const app = await buildApp();
  const port = app.config.PORT;

  const shutdown = async (signal: string): Promise<void> => {
    app.logger.info({ signal }, "shutting down");
    try {
      await app.server.close();
      await app.pool.end();
      process.exit(0);
    } catch (err) {
      app.logger.error({ err }, "error during shutdown");
      process.exit(1);
    }
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));

  await app.server.listen({ port, host: "0.0.0.0" });
  app.logger.info({ port }, "notification-preferences-service listening");
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error(err);
  process.exit(1);
});
