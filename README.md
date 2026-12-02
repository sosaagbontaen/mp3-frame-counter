# MP3 frame counter

A small TypeScript API that takes an MP3 upload and returns how many MPEG-1 Layer III frames it contains.

```
POST /file-upload   (multipart/form-data, one file)
→ 200 { "frameCount": 6089 }
```

The frame parsing is written from scratch. No MP3 or audio library is used, only Fastify (HTTP) and `@fastify/multipart` (reading the upload).

## Run it

Needs Node.js 20 or newer.

```bash
npm install
npm start            # listens on http://localhost:5001
```

Settings (optional):

| Variable      | Default | Meaning                 |
| ------------- | ------- | ----------------------- |
| `PORT`        | `5001`  | Port to listen on       |
| `MAX_FILE_MB` | `200`   | Largest upload accepted |

## Try it

```bash
curl -F "file=@test/fixtures/sample.mp3" http://localhost:5001/file-upload
# {"frameCount":6089}
```

The sample's count matches `mediainfo` (6089 frames). Any field name works: the first file in the request is used.

### Errors

Every error is JSON with the same shape: `{ "error": "<code>", "message": "<what to do>" }`.

| Status | `error`                 | When                                                 |
| ------ | ----------------------- | ---------------------------------------------------- |
| 400    | `missing_file`          | No file in the request                               |
| 400    | `not_multipart`         | Body is not `multipart/form-data`                    |
| 413    | `file_too_large`        | File is over `MAX_FILE_MB` (checked while streaming) |
| 422    | `invalid_mp3`           | No MPEG-1 Layer III frames found                     |
| 404    | `not_found`             | Any other route                                      |
| 500    | `internal_server_error` | Anything unexpected (details go to the server log)   |

## Test and check

```bash
npm test             # Vitest: header parsing, frame counting, the API
npm run check        # typecheck + ESLint + Prettier + tests
```

## Design

The whiteboard design this was built from: request, validation, streaming, the parse loop and every response.

![Design diagram](docs/design.png)

## How it counts

An MP3 is an optional ID3 tag followed by frames laid end to end. Each frame starts with a 4-byte header that says how long the frame is.

1. **Skip the ID3v2 tag** if the file starts with `ID3`. Its size is "syncsafe" (7 bits per byte).
2. **Find a frame header**: 11 sync bits set, MPEG-1, Layer III, a valid bitrate and sample rate. If the bytes are not a header, move forward one byte and try again (this also steps over junk and a trailing ID3v1 tag).
3. **Work out the frame length**: `floor(144 × bitrate / sampleRate) + padding`.
4. **Count it and jump** to the next frame.
5. **Leave out a Xing/Info frame.** Encoders often make the first frame a summary with no audio. It has a valid header, so it is checked for a `Xing` or `Info` tag and not counted. (This is the difference between 6090 and mediainfo's 6089.)

### Large files

The upload is never held in memory. Each chunk goes straight into `FrameCounter.push()` as it arrives and is then dropped. Frames don't line up with chunks, so between chunks the counter keeps only a few leftover bytes (e.g. half a header) and how many bytes of a jump are still to skip. Tests feed the sample in chunks as small as 1 byte and get the same count. A 139 MB upload is counted in about 0.15 s, with server memory staying well below the file size.

## Layout

```
src/
  index.ts             starts the server (PORT, MAX_FILE_MB)
  app.ts               the route, upload streaming, error mapping
  errors.ts            ApiError and the error response shape
  mp3/frameHeader.ts   reads and validates one 4-byte header
  mp3/frameCounter.ts  streaming counter: ID3 skip, resync, Xing, chunk carry-over
test/                  unit tests and API tests (uses the provided sample)
prototype/             the first Python check of the design (not used by the app)
```

## With more time

- Confirm a frame by checking that the next header follows where expected, to reject false syncs inside corrupt data.
- Support MPEG-2/2.5 and Layers I/II (out of scope for this task).
- Read the frame count stored in the Xing tag and report a mismatch as a warning.
- Rate limiting and authentication before putting it on the internet.
- A Dockerfile and CI running `npm run check`.

## How this was built

I worked out the approach first on a whiteboard: the API contract, the error responses and the parse loop. I checked the logic with a quick Python prototype against mediainfo, then had Claude (an AI assistant) write the TypeScript from that design. The commit history shows the steps.
