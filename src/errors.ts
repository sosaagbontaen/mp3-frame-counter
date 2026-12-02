/** Every error response has the same shape: a code a program can check and a sentence a person can read. */
export interface ErrorBody {
  error: ErrorCode;
  message: string;
}

export type ErrorCode =
  | "missing_file"
  | "not_multipart"
  | "file_too_large"
  | "invalid_mp3"
  | "not_found"
  | "internal_server_error";

/** An error we expect and can explain to the caller. Anything else becomes a 500. */
export class ApiError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }

  toBody(): ErrorBody {
    return { error: this.code, message: this.message };
  }
}
