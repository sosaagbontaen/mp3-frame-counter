import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";

const sample = readFileSync(new URL("./fixtures/sample.mp3", import.meta.url));
const BOUNDARY = "----test-boundary";

/** Builds a multipart/form-data body by hand, like curl -F would send. */
function multipartBody(parts: { field: string; filename?: string; content: Buffer }[]): Buffer {
  const chunks: Buffer[] = [];
  for (const part of parts) {
    const filename = part.filename ? `; filename="${part.filename}"` : "";
    chunks.push(
      Buffer.from(
        `--${BOUNDARY}\r\nContent-Disposition: form-data; name="${part.field}"${filename}\r\n` +
          (part.filename ? "Content-Type: audio/mpeg\r\n" : "") +
          "\r\n",
      ),
      part.content,
      Buffer.from("\r\n"),
    );
  }
  chunks.push(Buffer.from(`--${BOUNDARY}--\r\n`));
  return Buffer.concat(chunks);
}

function upload(app: FastifyInstance, body: Buffer) {
  return app.inject({
    method: "POST",
    url: "/file-upload",
    headers: { "content-type": `multipart/form-data; boundary=${BOUNDARY}` },
    payload: body,
  });
}

describe("POST /file-upload", () => {
  let app: FastifyInstance;
  afterEach(() => app.close());

  it("returns the frame count for the sample as JSON", async () => {
    app = buildApp({ maxFileBytes: 10 * 1024 * 1024 });
    const res = await upload(
      app,
      multipartBody([{ field: "file", filename: "sample.mp3", content: sample }]),
    );
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toMatch(/^application\/json/);
    expect(res.json()).toEqual({ frameCount: 6089 });
  });

  it("accepts the file under any field name", async () => {
    app = buildApp({ maxFileBytes: 10 * 1024 * 1024 });
    const res = await upload(
      app,
      multipartBody([{ field: "audio", filename: "a.mp3", content: sample }]),
    );
    expect(res.json()).toEqual({ frameCount: 6089 });
  });

  it("returns 400 when no file is sent", async () => {
    app = buildApp({ maxFileBytes: 1024 });
    const res = await upload(app, multipartBody([{ field: "note", content: Buffer.from("hi") }]));
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: "missing_file" });
  });

  it("returns 400 when the body is not multipart", async () => {
    app = buildApp({ maxFileBytes: 1024 });
    const res = await app.inject({
      method: "POST",
      url: "/file-upload",
      headers: { "content-type": "application/json" },
      payload: "{}",
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: "not_multipart" });
  });

  it("returns 413 when the file is over the limit", async () => {
    app = buildApp({ maxFileBytes: 1024 });
    const res = await upload(
      app,
      multipartBody([{ field: "file", filename: "s.mp3", content: sample }]),
    );
    expect(res.statusCode).toBe(413);
    expect(res.json()).toMatchObject({ error: "file_too_large" });
  });

  it("returns 422 when the file has no MP3 frames", async () => {
    app = buildApp({ maxFileBytes: 1024 * 1024 });
    const notAudio = Buffer.from("this is a text file, not an mp3\n".repeat(100));
    const res = await upload(
      app,
      multipartBody([{ field: "file", filename: "x.mp3", content: notAudio }]),
    );
    expect(res.statusCode).toBe(422);
    expect(res.json()).toMatchObject({ error: "invalid_mp3" });
  });

  it("returns a JSON 404 for unknown routes", async () => {
    app = buildApp({ maxFileBytes: 1024 });
    const res = await app.inject({ method: "GET", url: "/nope" });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ error: "not_found" });
  });
});
