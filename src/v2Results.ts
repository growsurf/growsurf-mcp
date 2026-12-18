import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { V2_OUTPUT_SCHEMAS, V2_SETTINGS, V2_SHARE_CHANNELS, type SummaryField } from "./growsurf/outputSchemas.js";

const MAX_RESULT_BYTES = 24_000;
const fits = (result: CallToolResult) => Buffer.byteLength(JSON.stringify(result)) <= MAX_RESULT_BYTES;
type Fields = Record<string, unknown>;

function select(value: unknown, schema: SummaryField): unknown {
  if (typeof schema.type !== "string") {
    const type = value === null ? "null" : typeof value;
    return schema.type.some(allowed => allowed === type) ? value : undefined;
  }
  if (value == null) return undefined;
  if (schema.type === "array") {
    if (!Array.isArray(value) || !schema.items) return undefined;
    return value.map(item => select(item, schema.items!)).filter(item => item !== undefined);
  }
  if (schema.type !== "object") return typeof value === schema.type ? value : undefined;
  if (typeof value !== "object" || Array.isArray(value)) return undefined;
  const result: Fields = {};
  for (const [key, child] of Object.entries(schema.properties ?? {})) {
    if (!Object.hasOwn(value, key)) continue;
    const field = select((value as Fields)[key], child);
    if (field !== undefined) result[key] = field;
  }
  return result;
}

function render(data: Fields): CallToolResult {
  const text = typeof data.markdown === "string" ? data.markdown : JSON.stringify(data);
  return { content: [{ type: "text", text }], structuredContent: data };
}

export function boundedError(error: CallToolResult): CallToolResult {
  return fits(error) ? error : {
    isError: true, content: [{ type: "text", text: "GrowSurf could not return the full error. Check the inputs before trying again." }],
  };
}

// Measure both serialized representations, including escaped characters. Never report a successful
// write as an error because its response was large. Never split JSON or skip rows when paging.
export function summarize(
  name: keyof typeof V2_OUTPUT_SCHEMAS,
  raw: Fields | undefined,
  args: Fields,
  page?: string,
): CallToolResult {
  const schema: SummaryField = name === "get_program_settings"
    ? { type: "object", properties: V2_SETTINGS[args.section as keyof typeof V2_SETTINGS] }
    : V2_OUTPUT_SCHEMAS[name];
  const data = (select(raw, schema) ?? {}) as Fields;
  if (name === "get_program_analytics" && data.analytics) {
    const analytics = data.analytics as Fields;
    // REST includes zeroes for inactive channels. An incomplete breakdown cannot establish a total.
    const shares = V2_SHARE_CHANNELS.map(key => analytics[key]);
    if (shares.every(value => typeof value === "number")) {
      analytics.totalShares = shares.reduce((sum, value) => sum + value, 0);
    } else {
      delete analytics.totalShares;
    }
  }
  const items = page && data[page];
  if (page && Array.isArray(items)) {
    const offset = Number(args.offset ?? 0);
    let size = Math.min(50, Math.max(0, items.length - offset));
    do {
      const next = offset + size;
      const result = render({
        [page]: items.slice(offset, next),
        ...(next < items.length ? { nextOffset: next, truncated: true } : {}),
      });
      if (fits(result)) return result;
      size = Math.floor(size / 2);
    } while (size > 0);
  } else {
    const result = render(data);
    if (fits(result)) return result;
  }
  if (typeof data.markdown === "string") {
    const note = "\n\n[Guide shortened. Use the full connection for the complete guide.]";
    let end = Math.min(data.markdown.length, MAX_RESULT_BYTES / 2);
    while (end > 0) {
      const head = data.markdown.slice(0, end);
      const result = render({ markdown: head.slice(0, Math.max(0, head.lastIndexOf("\n"))) + note, truncated: true });
      if (fits(result)) return result;
      end = Math.floor(end * 0.8);
    }
  }
  const minimal = { truncated: true, message: "The operation succeeded. Use a smaller page or the full connection for details." };
  const withId = render({ ...minimal, id: data.id });
  return fits(withId) ? withId : render(minimal);
}
