/**
 * Reading a manual capture.
 *
 * WeRank does not drive a browser against an assistant (ADR-0003), so retrieval
 * data arrives as a file a consultant produced from their own session. That file
 * is untrusted input and its shape is WeRank's to define: an envelope documented
 * in docs/CAPTURE-FORMAT.md, with a version marker.
 *
 * There are deliberately no adapters for the internal JSON of particular
 * assistants. Those shapes are undocumented, differ between accounts, and change
 * without notice; writing a parser for a shape nobody here has seen would be
 * guessing, and a parser that guesses produces evidence that looks real. A
 * capture in an unknown shape is refused with instructions instead.
 *
 * The rule that shapes everything below: a capture is read whole or not at all.
 * S3 requires that a capture it cannot parse is rejected naming what was wrong,
 * never imported partially, because a run holding half its evidence cannot be
 * told apart from a run where the assistant retrieved half as much.
 */

/** The envelope version this code understands. */
export const CAPTURE_VERSION = 1;

/** Guards against a pasted file large enough to be a mistake. */
export const MAX_RETRIEVED = 5_000;
export const MAX_BYTES = 8 * 1024 * 1024;

export interface RetrievedEntry {
  readonly url: string;
  readonly position?: number;
}

export interface Capture {
  readonly assistant: string;
  readonly capturedAt: string | undefined;
  readonly prompt: string;
  readonly answerText: string | undefined;
  readonly fanoutQueries: readonly string[];
  readonly retrieved: readonly RetrievedEntry[];
  readonly cited: readonly string[];
  /** The original, kept verbatim so a later parser change can be re-applied. */
  readonly raw: unknown;
}

export interface CaptureProblem {
  /** Where the problem is, e.g. `retrieved[3].url`. */
  readonly path: string;
  readonly problem: string;
}

export type CaptureResult =
  | { readonly kind: "ok"; readonly capture: Capture }
  | { readonly kind: "invalid"; readonly problems: readonly CaptureProblem[] };

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** An absolute http(s) URL. Anything else cannot identify a page. */
const isPageUrl = (value: unknown): value is string => {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
};

const nonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value.trim() !== "";

export const readCapture = (text: string): CaptureResult => {
  if (text.length > MAX_BYTES) {
    return {
      kind: "invalid",
      problems: [{ path: "", problem: `the file is larger than ${MAX_BYTES} bytes` }],
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return {
      kind: "invalid",
      problems: [
        {
          path: "",
          problem: `the file is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
        },
      ],
    };
  }

  if (!isObject(parsed)) {
    return {
      kind: "invalid",
      problems: [{ path: "", problem: "a capture must be a JSON object, see docs/CAPTURE-FORMAT.md" }],
    };
  }

  const problems: CaptureProblem[] = [];
  const add = (path: string, problem: string): void => {
    problems.push({ path, problem });
  };

  // Version first. Everything after this assumes the documented field names, so
  // checking the rest against an unknown version would report nonsense.
  const version = parsed["werankCapture"];
  if (version === undefined) {
    return {
      kind: "invalid",
      problems: [
        {
          path: "werankCapture",
          problem:
            `required: this does not look like a WeRank capture. If it is a raw export from an ` +
            `assistant, convert it to the envelope in docs/CAPTURE-FORMAT.md first.`,
        },
      ],
    };
  }
  if (version !== CAPTURE_VERSION) {
    return {
      kind: "invalid",
      problems: [
        {
          path: "werankCapture",
          problem: `version ${String(version)} is not understood; this build reads version ${CAPTURE_VERSION}`,
        },
      ],
    };
  }

  if (!nonEmptyString(parsed["prompt"])) {
    add("prompt", "required, and must be a non-empty string");
  }

  const assistant = nonEmptyString(parsed["assistant"]) ? parsed["assistant"] : "unknown";

  const capturedAtRaw = parsed["capturedAt"];
  let capturedAt: string | undefined;
  if (capturedAtRaw !== undefined) {
    if (typeof capturedAtRaw !== "string" || Number.isNaN(Date.parse(capturedAtRaw))) {
      add("capturedAt", "must be an ISO 8601 timestamp when present");
    } else {
      capturedAt = new Date(capturedAtRaw).toISOString();
    }
  }

  const answerRaw = parsed["answerText"];
  if (answerRaw !== undefined && typeof answerRaw !== "string") {
    add("answerText", "must be a string when present");
  }

  const fanoutRaw = parsed["fanoutQueries"] ?? [];
  const fanoutQueries: string[] = [];
  if (!Array.isArray(fanoutRaw)) {
    add("fanoutQueries", "must be an array of strings when present");
  } else {
    fanoutRaw.forEach((entry, index) => {
      if (!nonEmptyString(entry)) add(`fanoutQueries[${index}]`, "must be a non-empty string");
      else fanoutQueries.push(entry.trim());
    });
  }

  const retrievedRaw = parsed["retrieved"] ?? [];
  const retrieved: RetrievedEntry[] = [];
  const seenUrls = new Set<string>();
  if (!Array.isArray(retrievedRaw)) {
    add("retrieved", "must be an array of { url, position } objects");
  } else if (retrievedRaw.length > MAX_RETRIEVED) {
    add("retrieved", `too many entries: ${retrievedRaw.length}, the limit is ${MAX_RETRIEVED}`);
  } else {
    retrievedRaw.forEach((entry, index) => {
      if (!isObject(entry)) {
        add(`retrieved[${index}]`, "must be an object with a url");
        return;
      }
      if (!isPageUrl(entry["url"])) {
        add(`retrieved[${index}].url`, "must be an absolute http or https URL");
        return;
      }
      const position = entry["position"];
      if (position !== undefined) {
        if (typeof position !== "number" || !Number.isInteger(position) || position < 1) {
          add(`retrieved[${index}].position`, "must be a whole number of 1 or more when present");
          return;
        }
      }
      // A capture listing one URL twice describes one page.
      if (seenUrls.has(entry["url"])) return;
      seenUrls.add(entry["url"]);
      retrieved.push(
        position === undefined ? { url: entry["url"] } : { url: entry["url"], position },
      );
    });
  }

  const citedRaw = parsed["cited"] ?? [];
  const cited: string[] = [];
  if (!Array.isArray(citedRaw)) {
    add("cited", "must be an array of absolute URLs");
  } else if (citedRaw.length > MAX_RETRIEVED) {
    add("cited", `too many entries: ${citedRaw.length}, the limit is ${MAX_RETRIEVED}`);
  } else {
    citedRaw.forEach((entry, index) => {
      if (!isPageUrl(entry)) add(`cited[${index}]`, "must be an absolute http or https URL");
      else if (!cited.includes(entry)) cited.push(entry);
    });
  }

  // A capture with no pages at all has nothing to tear down, and storing it
  // would assert that an assistant retrieved nothing, which is a claim rather
  // than an absence of one.
  if (problems.length === 0 && retrieved.length === 0 && cited.length === 0) {
    add(
      "retrieved",
      "a capture must list at least one retrieved page or one citation; there is nothing here to analyse",
    );
  }

  if (problems.length > 0) return { kind: "invalid", problems };

  return {
    kind: "ok",
    capture: {
      assistant,
      capturedAt,
      prompt: (parsed["prompt"] as string).trim(),
      answerText: typeof answerRaw === "string" ? answerRaw : undefined,
      fanoutQueries,
      retrieved,
      cited,
      raw: parsed,
    },
  };
};
