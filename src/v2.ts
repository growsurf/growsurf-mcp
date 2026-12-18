import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  CallToolRequestSchema, ListToolsRequestSchema, type CallToolRequest, type CallToolResult, type Tool,
} from "@modelcontextprotocol/sdk/types.js";
import type { Env } from "./index.js";
import { CURRENCY_ISO_PATTERN, type GrowSurfInsightsBundle } from "./growsurf/insights.js";
import { V2_OUTPUT_SCHEMAS, V2_SETTINGS } from "./growsurf/outputSchemas.js";
import { filterToolsForCredential, TOOL_AUTHORIZATION_MANIFEST, TOOL_TITLES, type VerifiedCredentialContext } from "./toolAuthorization.js";
import { createToolInputGuard } from "./toolInputValidation.js";
import { toToolErrorText } from "./toolError.js";
import { boundedError, summarize } from "./v2Results.js";

export type GrowSurfV2Options = {
  env?: Env;
  insights?: GrowSurfInsightsBundle;
  readOnly?: boolean;
  toolsets?: readonly string[];
};
type Credential = VerifiedCredentialContext & {
  participantToolsRestricted?: boolean;
  programAccess?: "none" | "affiliate" | "all";
  canCreateProgram?: boolean;
  loyaltyProgramsEnabled?: boolean;
};
type Name = keyof typeof V2_OUTPUT_SCHEMAS;
type Definition = {
  set: "programs" | "participants" | "setup" | "guidance";
  target: keyof typeof TOOL_AUTHORIZATION_MANIFEST;
  fields: string[];
  description: string;
  page?: string;
};

// REST validates immutable program currencies against validator 13.15.35 (isISO4217).
// Intl.supportedValuesOf("currency") differs by runtime and omits valid fund codes.
const programCurrencies = (
  "AED AFN ALL AMD ANG AOA ARS AUD AWG AZN BAM BBD BDT BGN BHD BIF BMD BND BOB BOV BRL BSD BTN BWP BYN BZD " +
  "CAD CDF CHE CHF CHW CLF CLP CNY COP COU CRC CUP CVE CZK DJF DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL " +
  "GHS GIP GMD GNF GTQ GYD HKD HNL HTG HUF IDR ILS INR IQD IRR ISK JMD JOD JPY KES KGS KHR KMF KPW KRW KWD " +
  "KYD KZT LAK LBP LKR LRD LSL LYD MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MXV MYR MZN NAD NGN NIO " +
  "NOK NPR NZD OMR PAB PEN PGK PHP PKR PLN PYG QAR RON RSD RUB RWF SAR SBD SCR SDG SEK SGD SHP SLE SLL SOS " +
  "SRD SSP STN SVC SYP SZL THB TJS TMT TND TOP TRY TTD TWD TZS UAH UGX USD USN UYI UYU UYW UZS VED VES VND " +
  "VUV WST XAF XAG XAU XBA XBB XBC XBD XCD XDR XOF XPD XPF XPT XSU XTS XUA XXX YER ZAR ZMW ZWL"
).split(" ");

// JSON Schema email format permits a local hostname. GrowSurf additionally requires a
// public suffix starting with a letter and does not accept adjacent hyphens in the host.
const emailSchema = {
  type: "string", format: "email", maxLength: 254,
  pattern: "^[^@`][^@]*@(?!.*--).+\\.[A-Za-z][A-Za-z0-9-]+$",
};
const identity = "participantIdOrEmail";
const rules: Record<Name, Definition> = {
  list_programs: {
    set: "programs", target: "growsurf_list_campaigns", fields: [], page: "campaigns",
    description: "Find program IDs by name and compare status and counts. Use the returned ID as `campaignId`.",
  },
  get_program: {
    set: "programs", target: "growsurf_get_campaign", fields: ["campaignId"],
    description: "Read one program’s status, currency and counts. For configuration, read the relevant settings section.",
  },
  create_program: {
    set: "programs", target: "growsurf_create_campaign", fields: ["type", "name", "companyName", "currencyISO", "goal"],
    description: "Create a draft with starter rewards off. Confirm the goal and currency first. The currency defaults to `USD` and cannot change.",
  },
  get_program_settings: {
    set: "programs", target: "growsurf_get_campaign_design", fields: ["campaignId", "section"],
    description: "Read one settings summary. Check appearance, email subjects and switches, approval rules or installation details.",
  },
  list_rewards: {
    set: "programs", target: "growsurf_list_campaign_rewards", fields: ["campaignId", "groupId"], page: "rewards",
    description: "List Campaign Reward rules and thresholds. Check participant activity separately for evidence of delivery.",
  },
  get_program_analytics: {
    set: "programs", target: "growsurf_get_campaign_analytics", fields: ["campaignId", "days"],
    description: "Get program totals for signups, referrals, shares and impressions. The default period is 365 days.",
  },
  list_participants: {
    set: "participants", target: "growsurf_list_participants", fields: ["campaignId", "limit", "nextId", "groupId"],
    description: "Compare participant IDs, referral counts and status. Unfiltered results show the highest all-time referral counts first. Follow `nextId` for the next page. The default is 10.",
  },
  get_participant: {
    set: "participants", target: "growsurf_get_participant", fields: ["campaignId", identity],
    description: "Look up one participant by ID or email for contact details, referral status and share link.",
  },
  add_participant: {
    set: "participants", target: "growsurf_add_participant", fields: ["campaignId", "email", "firstName", "lastName", "referredBy", "isAffiliate", "usState"],
    description: "Enroll a participant or complete a pending signup. This can send emails or issue rewards. Pass `usState` if known. In affiliate programs, set `isAffiliate` explicitly. True approves the affiliate without application review.",
  },
  update_participant: {
    set: "participants", target: "growsurf_update_participant", fields: ["campaignId", identity, "firstName", "lastName", "email", "language", "unsubscribed"],
    description: "Change an existing participant’s contact details, language or email subscription. Only supplied fields change.",
  },
  list_participant_activity: {
    set: "participants", target: "growsurf_get_participant_activity_logs", fields: ["campaignId", identity, "limit", "offset"],
    description: "Read one participant’s event history to investigate a referral, email or reward. Page with `offset`.",
  },
  get_team: {
    set: "setup", target: "growsurf_get_team", fields: [],
    description: "Check the team name and verification status. A team must be verified to send participant emails.",
  },
  list_integrations: {
    set: "setup", target: "growsurf_list_integrations", fields: ["campaignId"], page: "integrations",
    description: "See which integrations a program supports and which are connected or enabled.",
  },
  list_webhooks: {
    set: "setup", target: "growsurf_list_campaign_webhooks", fields: ["campaignId"], page: "webhooks",
    description: "Check webhook subscriptions, delivery failures and enabled status. Destination URLs and secrets are omitted.",
  },
  design_program: {
    set: "guidance", target: "growsurf_program_design_advisor",
    fields: ["programType", "industry", "goal", "salesMotion", "businessModel", "audience", "qualifyingAction", "rewardBudgetPerReferral", "currencyISO"],
    description: "Get a referral or affiliate program recommendation before creating a draft. This does not save a program or choose an incentive amount.",
  },
  troubleshoot_referrals: {
    set: "guidance", target: "growsurf_troubleshoot_referral_tracking", fields: ["symptom"],
    description: "Get checks for a known symptom, such as a missing referral. Verify the cause against program or participant records.",
  },
  get_integration_guide: {
    set: "guidance", target: "growsurf_integration_guide", fields: ["programType", "referralTrigger", "singlePageApp"],
    description: "Plan a website integration from signup through referral or sale tracking. These instructions assume you have access to the site code.",
  },
};

export const GROWSURF_V2_TOOL_NAMES = Object.keys(rules) as readonly Name[];
export const GROWSURF_V2_SCOPES = [...new Set(Object.values(rules).flatMap(rule =>
  TOOL_AUTHORIZATION_MANIFEST[rule.target].scopes))];
const sets = new Set<string>(Object.values(rules).map(rule => rule.set));
// Public program summaries, integration status and team verification remain available on free plans.
const basicAccess = new Set<Name>(["list_programs", "get_program", "list_integrations", "get_team"]);

function descriptor(name: Name, source: Tool): Tool {
  const rule = rules[name];
  const properties: Record<string, object> = {};
  const required = new Set(source.inputSchema.required ?? []);
  for (const key of rule.fields) {
    if (key === identity || key === "section") {
      properties[key] = key === identity
        ? { type: "string", minLength: 1, if: { pattern: "@" }, then: emailSchema }
        : { type: "string", enum: Object.keys(V2_SETTINGS) };
      required.add(key);
      continue;
    }
    const field = source.inputSchema.properties?.[key] as Record<string, unknown> | undefined;
    if (!field) throw new Error("Missing GrowSurf tool input: " + key);
    const { description: _description, examples, ...schema } = field;
    if (key === "symptom") {
      schema.enum = examples;
      required.add(key);
    }
    if (key === "limit") schema.maximum = 25;
    if (key === "nextId" || key === "groupId") schema.minLength = 1;
    if (key === "email") Object.assign(schema, emailSchema);
    if (key === "currencyISO" && name === "create_program") schema.enum = programCurrencies;
    properties[key] = schema;
  }
  if (rule.page) properties.offset = { type: "integer", minimum: 0 };
  const inputSchema: Tool["inputSchema"] = { type: "object", properties, required: [...required], additionalProperties: false };
  if (name === "create_program" && (properties.type as { enum: string[] }).enum.includes("LOYALTY")) {
    inputSchema.if = { properties: { type: { const: "LOYALTY" } } };
    inputSchema.then = { not: { required: ["goal"] } };
  }
  // A default program makes campaignId optional. Count only editable fields towards the patch.
  if (name === "update_participant") {
    inputSchema.minProperties = required.size + 1;
    if (!required.has("campaignId")) inputSchema.dependentSchemas = { campaignId: { minProperties: 3 } };
    // A subscription change must identify a single address even with an older REST deployment.
    inputSchema.not = { required: ["email", "unsubscribed"] };
  }
  const tool = { ...source, name, description: rule.description, inputSchema, outputSchema: V2_OUTPUT_SCHEMAS[name] };
  if (name === "get_program_settings") {
    tool.title = TOOL_TITLES.growsurf_get_program_settings;
    tool.annotations = { ...tool.annotations, title: tool.title };
  }
  // Enrollment can send emails or issue rewards. An update can change the provider's suppression list.
  if (name === "add_participant" || name === "update_participant") {
    tool.annotations = { ...tool.annotations, openWorldHint: true, destructiveHint: true, idempotentHint: false };
  }
  return tool;
}

function instructions(visible: Set<string>, credential: Credential | null): string {
  return [
    "Use only listed GrowSurf tools. Never ask for secrets. A truncated result is incomplete. Pass `nextOffset` as `offset` for another page.",
    credential?.programAccess === "affiliate" && "Use paid features only with affiliate programs.",
    visible.has("design_program") && "Use `design_program` for recommendations. Keep benchmark labels, sources and quartiles together. Never choose a reward amount.",
    visible.has("create_program") && "Confirm the audience, incentive and who funds it before creating a draft. Starter rewards stay off.",
    visible.has("add_participant") && "Confirm enrollment before adding a participant. This can send emails and trigger rewards.",
    visible.has("update_participant") && "Confirm the participant and requested changes before editing.",
    visible.has("troubleshoot_referrals") && "Start with `troubleshoot_referrals` for problems. A configured reward does not prove delivery.",
  ].filter(Boolean).join("\n");
}

type BindHandler = (token: string | undefined, format: (text: string) => string) =>
  (request: CallToolRequest) => Promise<CallToolResult>;

type Entry = { name: Name; tool: Tool; guard: (args: unknown) => void };

function resolveEntry(entry: Entry | undefined, args: unknown): string {
  if (!entry) throw new Error("Tool unavailable on this connection.");
  if (!args || typeof args !== "object" || Array.isArray(args)) throw new Error("Expected tool arguments as an object.");
  // Match REST's case normalization without changing the caller's arguments.
  if (entry.name === "create_program" && "currencyISO" in args && typeof args.currencyISO === "string"
    && CURRENCY_ISO_PATTERN.test(args.currencyISO)) {
    entry.guard({ ...args, currencyISO: args.currencyISO.toUpperCase() });
  } else {
    entry.guard(args);
  }
  if (entry.name === "get_program_settings") return "growsurf_get_campaign_" + (args as { section: string }).section;
  return rules[entry.name].target;
}

/** Preflight a request before a host exchanges credentials, then bind the same selection to the caller. */
export function prepareV2Catalog(options: GrowSurfV2Options, version: string, full: Tool[], bind: BindHandler) {
  const { toolsets, readOnly = false } = options;
  if (typeof readOnly !== "boolean" || (toolsets !== undefined && (!Array.isArray(toolsets) || !toolsets.length ||
    new Set(toolsets).size !== toolsets.length || toolsets.some(set => !sets.has(set))))) {
    throw new Error("Choose unique toolsets from " + [...sets].join(", ") + ".");
  }
  const tools = new Map<string, Entry>();
  for (const name of GROWSURF_V2_TOOL_NAMES) {
    const rule = rules[name];
    if (toolsets && !toolsets.includes(rule.set)) continue;
    const source = full.find(tool => tool.name === rule.target);
    if (!source) throw new Error("Unknown GrowSurf tool: " + rule.target);
    if (readOnly && !source.annotations?.readOnlyHint) continue;
    const tool = descriptor(name, source);
    tools.set(name, { name, tool, guard: createToolInputGuard(tool.inputSchema) });
  }

  function resolveTool(name: string, args: unknown): string {
    return resolveEntry(tools.get(name), args);
  }

  function select(context: Credential | null) {
    const entries = new Map<string, Entry>();
    for (const entry of tools.values()) {
      const { name, tool } = entry;
      const rule = rules[name];
      if (rule.set === "participants" && context?.participantToolsRestricted !== false) continue;
      if (rule.set !== "guidance" && !basicAccess.has(name)
        && context?.programAccess !== "all" && context?.programAccess !== "affiliate") continue;
      if (!filterToolsForCredential([{ name: rule.target }], context).length) continue;
      if (name !== "create_program") {
        entries.set(name, entry);
        continue;
      }

      // A key limited to existing programs cannot create a draft, even with program:write.
      if (context?.canCreateProgram !== true) continue;
      const input = tool.inputSchema;
      const types = (input.properties?.type as { enum: string[] }).enum.filter(type =>
        context.programAccess === "affiliate" ? type === "AFFILIATE" : type !== "LOYALTY" || context.loyaltyProgramsEnabled === true);
      const inputSchema: Tool["inputSchema"] = { ...input, properties: { ...input.properties, type: { type: "string", enum: types } } };
      if (!types.includes("LOYALTY")) {
        delete inputSchema.if;
        delete inputSchema.then;
      }
      entries.set(name, { name, tool: { ...tool, inputSchema }, guard: createToolInputGuard(inputSchema) });
    }
    return entries;
  }

  function formatReferences(entries: Map<string, Entry>) {
    const references = new Map<string, string>([...entries.values()].map(({ name }) => [rules[name].target, name]));
    if (entries.has("get_program_settings")) {
      for (const section of Object.keys(V2_SETTINGS)) {
        references.set("growsurf_get_campaign_" + section, "get_program_settings` with `section` set to `" + section);
      }
    }
    return (text: string) => {
      const names = text.match(/growsurf_[a-z_]+/g);
      if (!names || names.some(name => !references.has(name))) return "";
      return text.replace(/growsurf_[a-z_]+/g, name => references.get(name)!);
    };
  }

  function createServer(credential: Credential | null, downstreamApiToken?: string, refresh?: () => Promise<Credential | null>): Server {
    const initial = select(credential);
    const current = async () => refresh ? select(await refresh()) : initial;
    // MCP sends instructions once at initialization. Lists, calls and guides use fresh permissions.
    const server = new Server({ name: "growsurf-mcp", version }, {
      capabilities: { tools: {} }, instructions: instructions(new Set(initial.keys()), credential),
    });
    const bound = bind(downstreamApiToken, formatReferences(initial));
    server.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: [...(await current()).values()].map(entry => entry.tool),
    }));
    server.setRequestHandler(CallToolRequestSchema, async request => {
      try {
        const { name, arguments: args = {} } = request.params;
        // Reject malformed inputs locally before refreshing a key. Never cache a permission decision
        // between requests or share a refreshed guidance formatter with a concurrent call.
        const target = resolveTool(name, args);
        const entries = await current();
        const entry = entries.get(name);
        if (!entry) throw new Error("Tool unavailable on this connection.");
        if (entry !== tools.get(name)) resolveEntry(entry, args);
        const rule = rules[entry.name];
        const call = refresh && rule.set === "guidance" ? bind(downstreamApiToken, formatReferences(entries)) : bound;
        const inputs = { ...args };
        if (rule.page) delete inputs.offset;
        delete inputs.section;
        if (typeof inputs[identity] === "string") {
          inputs.participantId = inputs[identity];
          delete inputs[identity];
        }
        const result = await call({ method: "tools/call", params: { name: target, arguments: inputs } });
        if (result.isError) return boundedError(result);
        return summarize(entry.name, result.structuredContent, args, rule.page);
      } catch (error) {
        return boundedError({ isError: true, content: [{ type: "text", text: toToolErrorText(error) }] });
      }
    });
    return server;
  }
  return { resolveTool, createServer };
}
