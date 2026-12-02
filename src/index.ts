import { buildApp } from "./app.js";

const port = Number(process.env.PORT ?? 5001);
const maxFileMb = Number(process.env.MAX_FILE_MB ?? 200);

const app = buildApp({ maxFileBytes: maxFileMb * 1024 * 1024, logger: true });

try {
  await app.listen({ port, host: "0.0.0.0" });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
