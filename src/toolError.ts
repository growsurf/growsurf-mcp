import { ZodError } from "zod";

import { toRequestId, type GrowSurfRequestError } from "./growsurf/client.js";

export type ToolInputValidationDetail = {
  field: string;
  code: string;
  message: string;
};

const MAX_MATCHED_PARTICIPANT_IDS = 20;

const PLAN_REQUIRED_HINT =
  "The account's current plan does not allow this API request for this program, for example after a free trial ends. The account owner can upgrade or add a payment method in GrowSurf billing settings. Retrying will not help until the account owner makes that change.";

// Next steps for API error codes a caller can act on. The API's own code, message, and status still
// pass through unchanged; `hint` is added beside them.
const API_ERROR_HINTS = new Map<string, string>([
  ["CAMPAIGN_NOT_FOUND", "Call `growsurf_list_campaigns` and pass one of the returned `id` values as `campaignId`."],
  ["PARTICIPANT_NOT_FOUND", "No participant in this program matches that `participantId` or `participantEmail`. Check the value, or call `growsurf_list_participants` to find the right participant."],
  ["PAID_PLAN_REQUIRED_ERROR", PLAN_REQUIRED_HINT],
  ["PAYMENT_METHOD_REQUIRED_ERROR", PLAN_REQUIRED_HINT],
  ["STATE_RESTRICTED", "The program is not available in this person's US state, so no participant was added. Retrying with the same details fails while the state stays blocked. Check the blocked states with `growsurf_get_campaign_options`, under `compliance.blockedUsStates`."],
]);

const INTERNAL_SOURCE_LOCATION_PATTERN =
  /(?:file:\/\/\/|[A-Za-z]:[\\/]|\/)(?:[^/\\\s()'"]+[\\/])*[^/\\\s()'"]+\.(?:[cm]?[jt]sx?|map):\d+(?::\d+)?/g;

// Removes source locations and stack frames before an error crosses the MCP trust boundary.
const sanitizeToolErrorString = (value: string): string =>
  value
    .split(/\r?\n/)
    .filter((line) => !/^\s*at(?:\s|$)/.test(line))
    .join("\n")
    .replace(INTERNAL_SOURCE_LOCATION_PATTERN, "[internal source location]");

// Keeps the documented validation fields while dropping arbitrary downstream diagnostic data.
const sanitizeValidationErrors = (value: unknown): Array<Record<string, string>> | undefined => {
  if (!Array.isArray(value)) return undefined;

  const sanitized = value.flatMap((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
    const detail = entry as Record<string, unknown>;
    const publicDetail: Record<string, string> = {};
    for (const key of ["field", "code", "message"] as const) {
      if (typeof detail[key] === "string") {
        publicDetail[key] = sanitizeToolErrorString(detail[key]);
      }
    }
    return Object.keys(publicDetail).length > 0 ? [publicDetail] : [];
  });

  return sanitized.length > 0 ? sanitized : undefined;
};

// Builds the public validation-error contract shared by advertised JSON Schema validation and the
// narrower Zod checks inside individual tool handlers.
export const createToolInputValidationError = (
  errors: ToolInputValidationDetail[],
): GrowSurfRequestError => {
  const summary = errors.map((detail) => `${detail.field}: ${detail.message}`).join("; ");
  return {
    name: "ValidationError",
    code: "INVALID_TOOL_INPUT",
    message: `Invalid tool input. ${summary}`,
    status: 400,
    errors,
  };
};

// Turns a rejected tool input into the same `{ name, code, message, errors }` shape a rejected API
// call produces, naming the field and the reason. A ZodError's own `message` is a JSON array of raw
// issues, which carries none of that shape and reads as noise to whoever has to fix the call.
const toInputValidationErrorText = (err: ZodError): string => {
  const errors = err.issues.flatMap<ToolInputValidationDetail>((issue) => {
    if (issue.code === "unrecognized_keys") {
      return issue.keys.map((key) => ({
        field: key,
        code: issue.code,
        message: `Unexpected field. This tool does not accept \`${key}\`.`,
      }));
    }
    return [{
      field: issue.path.map(String).join(".") || "(root)",
      code: issue.code,
      message: sanitizeToolErrorString(issue.message),
    }];
  });
  return JSON.stringify(createToolInputValidationError(errors), null, 2);
};

// Formats only the public API error contract; unknown diagnostic fields never reach MCP clients.
export const toToolErrorText = (err: unknown, includeFullToolHints = true): string => {
  if (!err) return "Unknown error.";
  if (typeof err === "string") return sanitizeToolErrorString(err);
  if (err instanceof ZodError) return toInputValidationErrorText(err);
  if (err instanceof Error) return sanitizeToolErrorString(err.message);
  if (typeof err === "object") {
    const maybe = err as GrowSurfRequestError;
    const publicError: Record<string, unknown> = {};
    for (const key of ["name", "code", "message", "supportUrl", "policyName", "level", "timestamp", "blockedAt"] as const) {
      if (typeof maybe[key] === "string") {
        publicError[key] = sanitizeToolErrorString(maybe[key]);
      }
    }
    if (typeof maybe.status === "number" && Number.isFinite(maybe.status)) {
      publicError.status = maybe.status;
    }
    // Passed through only in the bounded request-id shape, because the response body can carry any value.
    const requestId = toRequestId(maybe.requestId);
    if (requestId) publicError.requestId = requestId;
    const hint = typeof publicError.code === "string" ? API_ERROR_HINTS.get(publicError.code) : undefined;
    // Full-catalog recovery steps can refer to tools or arguments a narrower client cannot use.
    if (hint && (includeFullToolHints || !hint.includes("growsurf_"))) publicError.hint = hint;
    // The API does not bound this list, so cap it to keep one blocked signup from flooding the
    // model context. The total says how many matched when the list is cut.
    const matchedParticipantIds: unknown = maybe.matchedParticipantIds;
    if (Array.isArray(matchedParticipantIds)) {
      const ids = matchedParticipantIds.filter((id): id is string => typeof id === "string");
      if (ids.length > 0) {
        publicError.matchedParticipantIds = ids.slice(0, MAX_MATCHED_PARTICIPANT_IDS).map(sanitizeToolErrorString);
        if (ids.length > MAX_MATCHED_PARTICIPANT_IDS) publicError.matchedParticipantIdsTotal = ids.length;
      }
    }
    const validationErrors = sanitizeValidationErrors(maybe.errors);
    if (validationErrors) publicError.errors = validationErrors;
    return Object.keys(publicError).length > 0 ? JSON.stringify(publicError, null, 2) : "Request failed.";
  }
  return sanitizeToolErrorString(String(err));
};
