import multipart from "@fastify/multipart";
import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import { ApiError, type ErrorBody } from "./errors.js";
import { FrameCounter } from "./mp3/frameCounter.js";

export interface AppOptions {
  /** Largest upload accepted, in bytes. */
  maxFileBytes: number;
  logger?: boolean;
}

interface FrameCountBody {
  frameCount: number;
}

export function buildApp({ maxFileBytes, logger = false }: AppOptions): FastifyInstance {
  const app = Fastify({ logger });

  // One file per request. The size limit is enforced while the upload streams in,
  // so an oversized file is rejected without ever being held in memory.
  app.register(multipart, { limits: { files: 1, fileSize: maxFileBytes } });

  app.post("/file-upload", async (request, reply): Promise<FrameCountBody> => {
    if (!request.isMultipart()) {
      throw new ApiError(
        400,
        "not_multipart",
        "Send the MP3 as multipart/form-data, e.g. curl -F file=@song.mp3",
      );
    }

    // Takes the first file part, whatever its field name is.
    const upload = await request.file();
    if (!upload) {
      throw new ApiError(400, "missing_file", "No file was uploaded. Send it in the 'file' field.");
    }

    // Count while the upload arrives: each chunk is read once, then dropped.
    const counter = new FrameCounter();
    for await (const chunk of upload.file) {
      // The plugin stops the stream at the size limit and marks it truncated.
      if (upload.file.truncated) throw tooLarge(maxFileBytes);
      counter.push(chunk as Buffer);
    }
    if (upload.file.truncated) throw tooLarge(maxFileBytes);
    const frameCount = counter.finish();

    if (frameCount === 0) {
      throw new ApiError(
        422,
        "invalid_mp3",
        "No MPEG-1 Layer III frames were found. Is this an MP3 file?",
      );
    }

    reply.type("application/json");
    return { frameCount };
  });

  app.setNotFoundHandler((request, reply) => {
    const body: ErrorBody = {
      error: "not_found",
      message: `${request.method} ${request.url} does not exist. Use POST /file-upload.`,
    };
    return reply.code(404).send(body);
  });

  app.setErrorHandler((error: FastifyError | ApiError, request, reply) => {
    const known = toApiError(error, maxFileBytes);
    if (known) return reply.code(known.statusCode).send(known.toBody());

    request.log.error(error);
    const body: ErrorBody = {
      error: "internal_server_error",
      message: "Something went wrong while processing the file. Please try again.",
    };
    return reply.code(500).send(body);
  });

  return app;
}

/** Maps errors we expect (ours and the upload plugin's) to clear API errors. */
function toApiError(error: FastifyError | ApiError, maxFileBytes: number): ApiError | null {
  if (error instanceof ApiError) return error;
  switch (error.code) {
    case "FST_REQ_FILE_TOO_LARGE":
      return tooLarge(maxFileBytes);
    case "FST_INVALID_MULTIPART_CONTENT_TYPE":
      return new ApiError(400, "not_multipart", "Send the MP3 as multipart/form-data.");
    case "FST_FILES_LIMIT":
      return new ApiError(400, "missing_file", "Send exactly one file per request.");
    case "FST_MP_PREMATURE_CLOSE":
      return new ApiError(400, "missing_file", "The upload ended before the file was complete.");
    default:
      return null;
  }
}

function tooLarge(maxFileBytes: number): ApiError {
  const limit =
    maxFileBytes >= 1024 * 1024
      ? `${Math.floor(maxFileBytes / 1024 / 1024)} MB`
      : `${maxFileBytes} bytes`;
  return new ApiError(413, "file_too_large", `The file is larger than the ${limit} limit.`);
}
