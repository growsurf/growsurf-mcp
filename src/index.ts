import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  CallToolRequestSchema,
  GetPromptRequestSchema,
  ListPromptsRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
  type CallToolRequest,
  type CallToolResult,
  type Tool,
} from "@modelcontextprotocol/sdk/types.js";
import { prepareV2Catalog, type GrowSurfV2Options } from "./v2.js";
export { GROWSURF_V2_SCOPES, GROWSURF_V2_TOOL_NAMES, type GrowSurfV2Options } from "./v2.js";
import { z } from "zod";
import {
  buildCompactTools, compactAuthoredText, compactPlannedCall, resolveCompactCall,
  COMPACT_CONNECTION_INSTRUCTIONS, SUPPORTED_TOOL_SURFACES, type ToolSurface,
} from "./compactTools.js";
export { COMPACT_TOOL_NAMES, SUPPORTED_TOOL_SURFACES, type ToolSurface } from "./compactTools.js";

export const GROWSURF_MCP_VERSION = "0.19.45";
import { apiLibrarySnippetsInputSchema, renderApiLibrarySnippets } from "./growsurf/apiLibrarySnippets.js";
import { resolveCampaignClient } from "./growsurf/campaignScope.js";
import { GrowSurfClient } from "./growsurf/client.js";
import {
  clientSnippetsSchema,
  embeddableElementSchema,
  grsfConfigSnippetSchema,
  integrationGuideInputSchema,
  renderClientSnippets,
  renderEmbeddableElementSnippet,
  renderGrsfConfigSnippet,
  renderIntegrationGuide,
} from "./growsurf/installKit.js";
import {
  buildIntegrationConnectUrl,
  getIntegration,
  ACCEPTED_INTEGRATION_KEYS,
} from "./growsurf/integrations.js";
import { mobileSdkGuideInputSchema, renderMobileSdkGuide } from "./growsurf/mobileSdkGuide.js";
import { CLAIM_OFFER_FIELDS, REWARD_IMAGE_ICON_KEYS, TOOL_OUTPUT_SCHEMAS, type ToolOutputSchema } from "./growsurf/outputSchemas.js";
import { computeParticipantAuthHash } from "./growsurf/participantAuth.js";
import { PAYOUT_DESTINATION_PROVIDER_INPUTS } from "./growsurf/payoutProviders.js";
import { PROGRAM_LANGUAGE_CODES_TEXT } from "./growsurf/programLanguages.js";
import {
  agentProgramCreationEvalInputSchema,
  renderAgentProgramCreationEval,
} from "./growsurf/programCreationEval.js";
import {
  playbookSymptomKeys,
  programDesignAdvisorInputSchema,
  buildProgramDesignAdvice,
  renderTroubleshootingGuide,
  troubleshootReferralTrackingInputSchema,
  type GrowSurfInsightsBundle,
  ADVISOR_GOALS,
  ADVISOR_INDUSTRIES,
  ADVISOR_SALES_MOTIONS,
  ADVISOR_DETAILS,
} from "./growsurf/insights.js";
import { PUBLIC_GROWSURF_RESOURCES, readPublicGrowSurfResource } from "./growsurf/resources.js";
import { buildRewardAssessment, type RewardAssessmentKind } from "./growsurf/rewardEvidence.js";
import { normalizeWebhook } from "./growsurf/webhooks.js";
import { getGrowSurfPrompt, listGrowSurfPrompts } from "./prompts.js";
import { createToolInputValidationError, toToolErrorText } from "./toolError.js";
import { createToolInputGuard, type ToolInputGuard } from "./toolInputValidation.js";
import {
  filterToolsForCredential,
  withToolAuthorizationMetadata,
  type ResolveVerifiedCredentialContext,
} from "./toolAuthorization.js";

export {
  CREDENTIAL_TYPES,
  filterToolsForCredential,
  HOSTED_MCP_REQUESTED_SCOPES,
  MACHINE_SCOPES,
  TOOL_AUTHORIZATION_MANIFEST,
  TOOL_RISK_META_KEY,
  TOOL_RISK_TIERS,
  TOOL_TITLES,
  withToolAuthorizationMetadata,
  type CredentialType,
  type MachineScope,
  type ResolveVerifiedCredentialContext,
  type ToolAuthorizationRequirement,
  type ToolRiskTier,
  type VerifiedCredentialContext,
} from "./toolAuthorization.js";

export {
  ADVISOR_GOALS,
  ADVISOR_INDUSTRIES,
  DEFAULT_TROUBLESHOOTING_PLAYBOOK,
  HOSTED_MCP_URL,
  TROUBLESHOOT_SYMPTOMS,
  buildProgramDesignAdvice,
  matchPlaybookSymptom,
  playbookSymptomKeys,
  renderProgramDesignAdvisor,
  renderTroubleshootingGuide,
  type AdvisorGoal,
  type AdvisorIndustry,
  type GrowSurfInsightsBundle,
  type PlaybookSymptom,
  type ProgramDesignInsights,
  type ProgramDesignAdvice,
  type TroubleshootingPlaybook,
} from "./growsurf/insights.js";

const optionalNonEmptyString = () =>
  z
    .string()
    .optional()
    .transform((v) => {
      const trimmed = v?.trim();
      return trimmed ? trimmed : undefined;
    });

const envSchema = z.object({
  GROWSURF_API_KEY: optionalNonEmptyString(),
  GROWSURF_CAMPAIGN_ID: optionalNonEmptyString(),
  GROWSURF_API_BASE_URL: optionalNonEmptyString(),
  GROWSURF_UPLOAD_ALLOWED_ORIGINS: optionalNonEmptyString(),
  // Deprecated compatibility fields. Never use ambient secrets to service MCP calls.
  GROWSURF_PARTICIPANT_AUTH_SECRET: optionalNonEmptyString(),
  GROWSURF_WEBHOOK_TOKEN: optionalNonEmptyString(),
});

// `Partial<>` is load-bearing. Every field is `.optional().transform(...)`, and zod 4 infers a
// transform pipe as a REQUIRED key whose value may be undefined, where zod 3 inferred an optional
// key. Without this, `createGrowSurfMcpServer({ env })` forces a caller to name all six variables,
// which breaks any caller that sets only some of them. The runtime has always treated every
// field as absent-or-set, so the type says that too.
export type Env = Partial<z.infer<typeof envSchema>>;

const getEnv = (): Env => {
  const parsed = envSchema.safeParse(process.env);
  if (parsed.success) return parsed.data;
  // Throw a clear message for MCP host logs.
  const issues = parsed.error.issues.map((i) => `${i.path.join(".") || "env"}: ${i.message}`).join("; ");
  throw new Error(`Invalid environment. ${issues}`);
};

const requireGrowSurfClient = (env: Env): GrowSurfClient => {
  if (!env.GROWSURF_API_KEY || !env.GROWSURF_CAMPAIGN_ID) {
    throw new Error(
      "Missing GrowSurf REST credentials. Set GROWSURF_API_KEY and GROWSURF_CAMPAIGN_ID to use API-calling tools.",
    );
  }
  return new GrowSurfClient({
    apiKey: env.GROWSURF_API_KEY,
    campaignId: env.GROWSURF_CAMPAIGN_ID,
    ...(env.GROWSURF_API_BASE_URL ? { baseUrl: env.GROWSURF_API_BASE_URL } : {}),
    uploadAllowedOrigins: env.GROWSURF_UPLOAD_ALLOWED_ORIGINS,
  });
};

// Listing/creating campaigns (`GET/POST /campaigns`) has no campaign id, so those only need the API key.
// Team reads/writes and verification are also key-only.
const requireGrowSurfApiKey = (env: Env): GrowSurfClient => {
  if (!env.GROWSURF_API_KEY) {
    throw new Error("Missing GrowSurf REST credentials. Set GROWSURF_API_KEY to use this tool.");
  }
  return new GrowSurfClient({
    apiKey: env.GROWSURF_API_KEY,
    campaignId: env.GROWSURF_CAMPAIGN_ID ?? "",
    ...(env.GROWSURF_API_BASE_URL ? { baseUrl: env.GROWSURF_API_BASE_URL } : {}),
    uploadAllowedOrigins: env.GROWSURF_UPLOAD_ALLOWED_ORIGINS,
  });
};

// The campaign-scoped tools: every tool that operates on a single program (campaign). Each accepts
// a `campaignId` argument that overrides GROWSURF_CAMPAIGN_ID (resolved per call via
// resolveCampaignClient), so an agent can create a program and immediately operate on the returned
// id. The tool-catalog builder below injects the shared campaignId input-schema property into exactly
// these tools, and each handler resolves its client with resolveCampaignClient(env, toolArgs).
// Team-level and static guidance tools are intentionally excluded, as are the tools
// that already declare their own campaignId (create_campaign has none; the guide/snippet and
// integration-connect-link tools carry their own bespoke campaignId param).
const CAMPAIGN_SCOPED_TOOL_NAMES = new Set<string>([
  "growsurf_get_campaign",
  "growsurf_update_campaign",
  "growsurf_clone_campaign",
  "growsurf_list_campaign_rewards",
  "growsurf_create_campaign_reward",
  "growsurf_update_campaign_reward",
  "growsurf_delete_campaign_reward",
  "growsurf_list_campaign_groups",
  "growsurf_create_campaign_group",
  "growsurf_update_campaign_group",
  "growsurf_delete_campaign_group",
  "growsurf_list_program_resources",
  "growsurf_prepare_program_resource_file",
  "growsurf_create_program_resource",
  "growsurf_update_program_resource",
  "growsurf_delete_program_resource",
  "growsurf_get_campaign_design",
  "growsurf_update_campaign_design",
  "growsurf_get_campaign_emails",
  "growsurf_update_campaign_emails",
  "growsurf_get_campaign_options",
  "growsurf_update_campaign_options",
  "growsurf_get_campaign_installation",
  "growsurf_update_campaign_installation",
  "growsurf_get_campaign_custom_domain",
  "growsurf_set_campaign_custom_domain",
  "growsurf_verify_campaign_custom_domain",
  "growsurf_remove_campaign_custom_domain",
  "growsurf_capture_referral_flow_screenshots",
  "growsurf_get_campaign_analytics",
  "growsurf_get_campaign_activation_analytics",
  "growsurf_list_integrations",
  "growsurf_list_campaign_webhooks",
  "growsurf_create_campaign_webhook",
  "growsurf_update_campaign_webhook",
  "growsurf_delete_campaign_webhook",
  "growsurf_test_campaign_webhook",
  "growsurf_list_participants",
  "growsurf_get_participant",
  "growsurf_add_participant",
  "growsurf_update_participant",
  "growsurf_bulk_delete_participants",
  "growsurf_bulk_move_participants",
  "growsurf_email_participant",
  "growsurf_get_participant_analytics",
  "growsurf_get_participant_activity_logs",
  "growsurf_trigger_referral",
  "growsurf_cancel_delayed_referral",
  "growsurf_get_participant_payout_destination",
  "growsurf_request_participant_payout_destination_confirmation",
  "growsurf_record_sale",
  "growsurf_refund_transaction",
  "growsurf_create_mobile_participant_token",
]);

// Sent to the client at connection time, so these rules apply to any call of these tools, not only
// to the sessions that started from a GrowSurf prompt. Keep it short: it is read on every session.
const GROWSURF_SERVER_INSTRUCTIONS = [
  "GrowSurf runs a customer's live referral or affiliate program. The settings you write are what",
  "their participants see, and the reward amounts you write are what the customer pays out.",
  "",
  "To design, recommend, or draft a referral or affiliate program, first call",
  "`growsurf_program_design_advisor` with the available context. Drafting is read-only; give the",
  "first draft before asking creation questions. Present its `configurationPlan` as tool calls,",
  "preserving each `tool` and `arguments` object. Use `decisions.qualifyingAction` consistently",
  "in the offer, rules, and tracking plan. Leave `decisions.unresolved` choices undecided.",
  "For any benchmark or metric-definition question, call the advisor. Quote its `benchmarkFacts`",
  "as complete statements. Request `detail: full` for additional cuts. Copy each metric label,",
  "median, Q1, Q3, sample, and source together.",
  "Do not rename a ratio, change its denominator, or turn quartiles into a full range. If space",
  "is limited, omit figures instead of shortening away their meaning. Do not add outside figures.",
  "",
  "Before executing a program creation, resolve these with the person, asking at most two short questions and",
  "skipping anything they already told you:",
  "",
  "- What the program is for, so share settings match the audience. Use the creation `goal`",
  "  from `configurationPlan`; the advisor's `goal` uses a different enum.",
  "- The incentive, and who funds and fulfills it.",
  "",
  "Never choose a reward or commission amount yourself, including sample offers and copy. A budget",
  "is a spending limit, not a confirmed incentive. If the person has not named an incentive, omit",
  "`rewards` from `growsurf_create_campaign`. The program is then created with GrowSurf's starter",
  "rewards switched off, so it awards nothing until they decide the amount and turn one on. Say that,",
  "rather than reporting an amount you picked.",
  "",
  "Read a configuration tab before you patch it, and change only what the request calls for. Treat",
  "an existing value the customer already set, such as the program's Share URL, as theirs: to make",
  "GrowSurf work on another origin, add that origin to `allowedUrls` instead of replacing the Share",
  "URL, and ask before changing one that is already set.",
  "",
  "Call `growsurf_program_design_advisor` before proposing rewards or a qualifying action, and for",
  "any question about what other GrowSurf programs do: typical or median reward amounts, how common",
  "a reward type or qualifying action is, or any benchmark figure. It is the only source of those",
  "figures. Every input is optional, so call it with what the person already said instead of asking",
  "for a company name or budget first.",
  "",
  "When anything about a program misbehaves (referrals not credited, emails not sending, rewards not",
  "issued, participants missing, the Universal Code not detected, an integration or CRM not syncing,",
  "a Zapier error, fraud flags, analytics numbers that look wrong), call",
  "`growsurf_troubleshoot_referral_tracking` first and run its checks before concluding.",
].join("\n");

// Shared JSON-schema property injected into every campaign-scoped tool's input schema (see the
// tool-catalog builder). Keeping it in one place means the campaign-scoped tool schemas cannot drift.
const CAMPAIGN_ID_JSON_PROP = {
  type: "string",
  minLength: 1,
  description:
    "Target program id for this call: the `id` returned by `growsurf_list_campaigns`, not the program name or a share URL. Defaults to GROWSURF_CAMPAIGN_ID when omitted. Program IDs also identify newly created programs without restarting the server.",
} as const;

// Keep JSON text compact to reduce serialized MCP payload size while preserving valid JSON.
const safeJson = (value: unknown): string => JSON.stringify(value);

type ToolResult = {
  content: Array<{ type: "text"; text: string }>;
  structuredContent?: Record<string, unknown>;
};

// Build the result for a tool that returns JSON: the serialized text block (kept for clients that
// only read text) plus `structuredContent`, which must accompany every success result once a tool
// declares an output schema. Non-object results fall back to text only.
const jsonToolResult = (result: unknown, appendText = ""): ToolResult => {
  const content = [{ type: "text" as const, text: safeJson(result) + appendText }];
  if (result && typeof result === "object" && !Array.isArray(result)) {
    return { content, structuredContent: result as Record<string, unknown> };
  }
  return { content };
};

/** Preserve API fields and carry evidence limits to clients that read structured results only. */
const rewardReadToolResult = (result: unknown, kind: RewardAssessmentKind): ToolResult => {
  const assessment = buildRewardAssessment(result, kind);
  const response = jsonToolResult(result);
  response.content.push({ type: "text", text: safeJson(assessment) });
  if (response.structuredContent) response.structuredContent = { ...response.structuredContent, rewardEvidence: assessment };
  return response;
};

// Build the result for a tool whose output is a markdown document. The text block stays the raw
// markdown, which is what a reader and a model want to see, and the same document is repeated in
// `structuredContent` to satisfy the tool's advertised output schema.
const markdownToolResult = (markdown: string): ToolResult => ({
  content: [{ type: "text", text: markdown }],
  structuredContent: { markdown },
});

// Returns an explanation when a patch would replace a Share URL the customer already set, and
// undefined when the patch is safe to send. Every referral link already handed out points at the
// current Share URL, so overwriting one to reach a different origin breaks live links; adding that
// origin to `allowedUrls` is what the caller almost always wanted.
const findShareUrlConflict = async (
  growsurf: GrowSurfClient,
  fields: Record<string, unknown>,
): Promise<string | undefined> => {
  const nextShareUrl = fields.shareUrl;
  if (typeof nextShareUrl !== "string") return undefined;

  // The guard is a safety net over a reversible setting, not an authorization boundary, so it fails
  // open. Reading the tab needs `program:read` while patching it needs only `program:write`, and a
  // caller holding just the write scope must not lose an update it was always allowed to make.
  let current: unknown;
  try {
    current = await growsurf.getCampaignInstallation();
  } catch {
    return undefined;
  }
  const currentShareUrl = current && typeof current === "object"
    ? (current as { shareUrl?: unknown }).shareUrl
    : undefined;
  if (typeof currentShareUrl !== "string" || currentShareUrl.trim() === "") return undefined;
  if (currentShareUrl.trim() === nextShareUrl.trim()) return undefined;

  return [
    `This program's Share URL is already set to ${currentShareUrl}, and the patch would replace it with ${nextShareUrl}.`,
    "",
    "Every referral link already shared points at the current Share URL, so replacing it sends those",
    "visitors somewhere else. To let GrowSurf run on another origin, such as a development server, add",
    "that origin to `allowedUrls` and leave `shareUrl` out of the patch.",
    "",
    "If the customer does want the landing page changed, confirm it with them and send the same patch",
    "again with `replaceExistingShareUrl: true`.",
  ].join("\n");
};

const omitUndefined = <T extends Record<string, unknown>>(obj: T): Partial<T> => {
  const entries = Object.entries(obj).filter(([, v]) => v !== undefined);
  return Object.fromEntries(entries) as Partial<T>;
};

// The optional profile and attribution fields accept an empty string, because the REST endpoint does
// and `growsurf_update_participant` does. A caller clearing a field, or passing through a form value
// the person left blank, sends `""`; rejecting it here would fail a request REST accepts.
const addParticipantSchema = z.object({
  email: z.string().min(3),
  isAffiliate: z.boolean().optional(),
  firstName: z.string().max(255).optional(),
  lastName: z.string().max(255).optional(),
  referredBy: z.string().max(100).optional(),
  referralStatus: z.enum(["CREDIT_PENDING", "CREDIT_AWARDED"]).optional(),
  referredAt: z.number().int().min(0).nullable().optional(),
  ipAddress: z.string().max(255).optional(),
  usState: z.string().length(2).nullable().optional(),
  fingerprint: z.string().max(255).optional(),
  mobileInstanceId: z.string().max(255).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
  // Omit to use the program's base language. A value that is not one of the program's languages is ignored.
  language: z.string().optional(),
  // `null` is a real value: it places the new participant in Default as a manual placement.
  groupId: z.string().min(1).nullable().optional(),
});

// Shared by `growsurf_add_participant` and `growsurf_create_mobile_participant_token`, which both
// send the public create-participant request body.
const CREATE_PARTICIPANT_LANGUAGE_INPUT = {
  type: "string",
  description: `The language of the participant's portal and program emails. Stored when it is one of the program's languages (\`languages\` in \`growsurf_get_campaign_options\`). A regional tag maps to its language (for example, \`fr-BE\` is stored as \`fr\`). Any other value is ignored and the program's base language applies. Applies only when this call creates the participant. Omit it to use the program's base language. ${PROGRAM_LANGUAGE_CODES_TEXT}`,
} as const;

const CREATE_PARTICIPANT_GROUP_ID_INPUT = {
  type: ["string", "null"],
  minLength: 1,
  description:
    "Places the new participant in this group (`grp_…`), or in Default with `null`. This is a manual placement, so the groups' email and domain rules do not apply to them. Applies only when this call creates the participant; to move an existing participant, use `growsurf_update_participant`. An ID that is not a group in this program returns `400` and adds no one.",
} as const;

const CREATE_PARTICIPANT_REFERRED_AT_INPUT = {
  type: ["integer", "null"],
  minimum: 0,
  description:
    "When the participant was referred, in Unix milliseconds. Used only with a valid `referredBy`. If you omit `referralStatus`, GrowSurf compares this time with the program's referral credit window to set it. Defaults to the time of the request.",
} as const;

const CREATE_PARTICIPANT_MOBILE_INSTANCE_ID_INPUT = { type: "string", maxLength: 255 } as const;

const triggerReferralSchema = z
  .object({
    participantId: z.string().min(1).optional(),
    participantEmail: z.string().min(3).optional(),
    delayInDays: z.number().int().min(0).max(90).optional(),
  })
  .refine((v) => Boolean(v.participantId) || Boolean(v.participantEmail), {
    message: "Provide participantId or participantEmail.",
  });

const cancelDelayedReferralSchema = z
  .object({
    participantId: z.string().min(1).optional(),
    participantEmail: z.string().min(3).optional(),
  })
  .refine((v) => Boolean(v.participantId) || Boolean(v.participantEmail), {
    message: "Provide participantId or participantEmail.",
  });

// Shared by the record-sale and refund schemas: at least one of these transaction identifiers must be
// present so the request can be matched to (or distinguished from) an existing commission.
const hasTransactionIdentifier = (v: {
  externalId?: string | undefined;
  transactionId?: string | undefined;
  orderId?: string | undefined;
  paymentId?: string | undefined;
  invoiceId?: string | undefined;
  paymentIntentId?: string | undefined;
  chargeId?: string | undefined;
}) =>
  Boolean(
    v.externalId || v.transactionId || v.orderId || v.paymentId || v.invoiceId || v.paymentIntentId || v.chargeId,
  );

const TRANSACTION_IDENTIFIER_HINT =
  "at least one transaction identifier (externalId, transactionId, orderId, paymentId, invoiceId, paymentIntentId, or chargeId)";

const PARTICIPANT_IDENTIFIER_JSON_REQUIREMENT = {
  anyOf: [{ required: ["participantId"] }, { required: ["participantEmail"] }],
};

const TRANSACTION_IDENTIFIER_JSON_REQUIREMENT = {
  anyOf: [
    { required: ["externalId"] },
    { required: ["transactionId"] },
    { required: ["orderId"] },
    { required: ["paymentId"] },
    { required: ["invoiceId"] },
    { required: ["paymentIntentId"] },
    { required: ["chargeId"] },
  ],
};

// A provider payment is read from the connected provider, so it needs that provider's own
// `transactionId` and an explicit live/test mode, and `testMode` means nothing without a provider.
// The handler rejects any other combination, so `tools/list` has to say so too.
const PROVIDER_PAYMENT_JSON_REQUIREMENTS = [
  { if: { required: ["paymentProvider"] }, then: { required: ["testMode", "transactionId"] } },
  { if: { not: { required: ["paymentProvider"] } }, then: { not: { required: ["testMode"] } } },
];

const recordSaleSchema = z
  .object({
    paymentProvider: z.enum(["stripe", "chargebee", "recurly"]).optional(),
    testMode: z.boolean().optional(),
    participantId: z.string().min(1).optional(),
    participantEmail: z.string().min(3).optional(),
    currency: z.string().length(3).regex(/^[A-Za-z]{3}$/),
    grossAmount: z.number().int().positive(),
    invoiceId: z.string().min(1).max(500).optional(),
    chargeId: z.string().min(1).max(500).optional(),
    paymentIntentId: z.string().min(1).max(500).optional(),
    transactionId: z.string().min(1).max(500).optional(),
    externalId: z.string().min(1).max(500).optional(),
    orderId: z.string().min(1).max(500).optional(),
    paymentId: z.string().min(1).max(500).optional(),
    customerId: z.string().min(1).max(500).optional(),
    subscriptionId: z.string().min(1).max(500).optional(),
    netAmount: z.number().int().nonnegative().optional(),
    taxAmount: z.number().int().nonnegative().optional(),
    amountCashNet: z.number().int().nonnegative().optional(),
    amountPaid: z.number().int().nonnegative().optional(),
    invoiceTotal: z.number().int().nonnegative().optional(),
    invoiceTotalExcludingTax: z.number().int().nonnegative().optional(),
    invoiceSubtotalExcludingTax: z.number().int().nonnegative().optional(),
    totalTaxAmount: z.number().int().nonnegative().optional(),
    totalTaxAmounts: z.array(z.record(z.string(), z.unknown())).optional(),
    totalTaxes: z.array(z.record(z.string(), z.unknown())).optional(),
    paidAt: z.number().int().nonnegative().optional(),
    description: z.string().max(500).optional(),
  })
  .refine((v) => Boolean(v.participantId) || Boolean(v.participantEmail), {
    message: "Provide participantId or participantEmail.",
  })
  // At least one transaction identifier is required so a resent sale is de-duplicated instead of
  // creating a second commission (symmetric with the refund endpoint).
  .refine(hasTransactionIdentifier, {
    message: `Provide ${TRANSACTION_IDENTIFIER_HINT} so the sale can be de-duplicated.`,
  })
  .refine(v => v.paymentProvider ? typeof v.testMode === "boolean" && Boolean(v.transactionId) : v.testMode === undefined, {
    message: "Provider payments require `paymentProvider`, `transactionId` and an explicit `testMode`.",
  });

const refundTransactionSchema = z
  .object({
    paymentProvider: z.enum(["stripe", "chargebee", "recurly"]).optional(),
    testMode: z.boolean().optional(),
    participantId: z.string().min(1).optional(),
    participantEmail: z.string().min(3).optional(),
    amendmentType: z.enum(["REFUND", "CHARGEBACK"]).optional(),
    amountRefunded: z.number().int().nonnegative().optional(),
    amount: z.number().int().positive().optional(),
    refundId: z.string().min(1).max(500).optional(),
    refundStatus: z.string().min(1).max(500).optional(),
    refundAmount: z.number().int().positive().optional(),
    refundHistoryComplete: z.boolean().optional(),
    currency: z.string().length(3).regex(/^[A-Za-z]{3}$/).optional(),
    invoiceId: z.string().min(1).max(500).optional(),
    chargeId: z.string().min(1).max(500).optional(),
    paymentIntentId: z.string().min(1).max(500).optional(),
    transactionId: z.string().min(1).max(500).optional(),
    externalId: z.string().min(1).max(500).optional(),
    orderId: z.string().min(1).max(500).optional(),
    paymentId: z.string().min(1).max(500).optional(),
    description: z.string().max(500).optional(),
  })
  .refine((v) => Boolean(v.participantId) || Boolean(v.participantEmail), {
    message: "Provide participantId or participantEmail.",
  })
  .refine(hasTransactionIdentifier, {
    message: `Provide ${TRANSACTION_IDENTIFIER_HINT}.`,
  })
  .refine(v => v.paymentProvider ? typeof v.testMode === "boolean" && Boolean(v.transactionId) : v.testMode === undefined, {
    message: "Provider payments require `paymentProvider`, `transactionId` and an explicit `testMode`.",
  });

// Create = type + identity + inline rewards only. Editor-tab config (options, design,
// emails, installation) is NOT accepted here; configure it via the config sub-resource
// tools after the program is created.
// What the program is for. Same list the GrowSurf dashboard offers when someone creates a program,
// and it seeds the share settings that suit that audience (see the tool description). Chosen once,
// at create: the update endpoint does not accept it.
const CAMPAIGN_GOALS = [
  "CUSTOMERS",
  "USERS",
  "SUBSCRIBERS",
  "WAITLIST",
  "B2B_SAAS_SELF_SERVICE",
  "B2B_SAAS_ENTERPRISE",
  "B2C_SUBSCRIPTIONS",
  "FINANCIAL_SERVICES",
  "ONLINE_EDUCATION",
  "INSURANCE",
  "ONLINE_INSURANCE",
  "TELEHEALTH",
  "HEALTHCARE_PROVIDERS",
] as const;

const createCampaignSchema = z.object({
  type: z.enum(["REFERRAL", "AFFILIATE"]),
  name: z.string().min(1).optional(),
  companyName: z.string().min(1).nullable().optional(),
  companyLogoImageUrl: z.string().min(1).nullable().optional(),
  currencyISO: z.string().min(3).max(3).optional(),
  goal: z.enum(CAMPAIGN_GOALS).optional(),
  rewards: z.array(z.record(z.string(), z.unknown())).optional(),
});

// Update = identity/lifecycle only. Editor-tab config (design, emails, options,
// notifications, installation) is edited via the dedicated config sub-resource tools,
// not here — the API rejects those fields on this endpoint.
const updateCampaignSchema = z
  .object({
    name: z.string().min(1).optional(),
    companyName: z.string().min(1).nullable().optional(),
    companyLogoImageUrl: z.string().min(1).nullable().optional(),
    // currencyISO is intentionally absent: currency is chosen once at creation and is immutable —
    // the update endpoint rejects it with a 400. It is only settable via growsurf_create_campaign.
    // Only IN_PROGRESS (publish/resume) and COMPLETE (end) are accepted as PATCH status
    // targets. The API rejects DRAFT/PENDING/CANCELLED with a 400 (they would stamp
    // deletedAt on a live campaign). Matches the public API's accepted status transitions.
    status: z.enum(["IN_PROGRESS", "COMPLETE"]).optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: "Provide at least one field to update.",
  });

// Permissive request body shared by the four campaign config sub-resource update tools.
// Only the fields you send are changed, so every field is optional. To see the full object
// with every field and its current value, fetch the tab first, then send back only what you
// want to change.
const campaignConfigUpdateSchema = z.object({
  fields: z.record(z.string(), z.unknown()),
});

// The Installation tab is the one config tab that carries a value a caller can silently destroy: the
// Share URL is where every referral link already in the wild points. `replaceExistingShareUrl` makes
// replacing one that is already set an explicit act, so adding a development origin cannot take the
// live landing page with it.
const campaignInstallationUpdateSchema = campaignConfigUpdateSchema.extend({
  replaceExistingShareUrl: z.boolean().optional(),
});

// Mirrors openapi CampaignCustomDomainRequest. The API owns hostname-format validation (`400`).
const setCampaignCustomDomainSchema = z.object({
  domain: z.string().min(1).max(255),
});

// Tax valuation settings shared by the reward `value` and `referredValue` fields
// (openapi RewardTaxValuation). For configurable non-commission rewards, a null `taxCharacter`
// inherits the program's confirmed treatment; Commission always uses `NONEMPLOYEE_SERVICES`.
const rewardTaxValuationSchema = z.object({
  fairMarketValueUSD: z.number().min(0).max(90071992547409.9).nullable().optional(),
  taxCharacter: z
    .enum([
      "NONEMPLOYEE_SERVICES",
      "PRIZE_OR_AWARD",
      "PURCHASE_REBATE",
      "OTHER_INCOME",
      "REVIEW_REQUIRED",
    ])
    .nullable()
    .optional(),
}).strict();

// Affiliate commission structure (openapi CommissionStructure) — a CLOSED object. The API rejects
// unknown keys, so the MCP mirrors that exact shape instead of advertising an open `{[key]: any}`
// dictionary. Provide `amount` (+ optional `amountISO`) for a FIXED commission, or `percent` for a
// PERCENT commission; the remaining fields tune hold/duration, caps, and the intro rate.
const COMMISSION_MINOR_UNITS_DESCRIPTION =
  "Amount in minor currency units (the currency's smallest denomination). For USD, $100.00 is `10000`.";
const COMMISSION_AMOUNT_MAXIMUM = 999999999999;
const COMMISSION_AMOUNT_DESCRIPTION =
  `${COMMISSION_MINOR_UNITS_DESCRIPTION} The maximum is \`100000000\` (1,000,000.00) for USD, EUR, and GBP.`;

const commissionStructureSchema = z
  .object({
    type: z.enum(["PERCENT", "FIXED"]).nullable().optional(),
    event: z.enum(["CLICK", "LEAD", "SALE"]).nullable().optional(),
    amount: z.number().int().min(1).max(COMMISSION_AMOUNT_MAXIMUM).nullable().optional().describe(COMMISSION_AMOUNT_DESCRIPTION),
    amountISO: z.string().nullable().optional(),
    percent: z.number().nullable().optional(),
    minPaidReferrals: z.number().int().nullable().optional(),
    holdDuration: z.number().int().nullable().optional(),
    duration: z.enum(["FOREVER", "REPEATING", "ONCE"]).nullable().optional(),
    durationInMonths: z.number().int().nullable().optional(),
    approvalRequired: z.boolean().nullable().optional(),
    hasMaxAmount: z.boolean().nullable().optional(),
    maxAmount: z.number().int().nullable().optional().describe(COMMISSION_MINOR_UNITS_DESCRIPTION),
    maxAmountISO: z.string().nullable().optional(),
    hasIntro: z.boolean().nullable().optional(),
    introType: z.enum(["PERCENT", "FIXED"]).nullable().optional(),
    introPercent: z.number().nullable().optional(),
    introAmount: z.number().int().nullable().optional().describe(COMMISSION_MINOR_UNITS_DESCRIPTION),
    introAmountISO: z.string().nullable().optional(),
    introDuration: z.enum(["REPEATING", "ONCE"]).nullable().optional(),
    introDurationInMonths: z.number().int().nullable().optional(),
  })
  .strict()
  .superRefine((commissionStructure, context) => {
    const isFixedEvent = ["CLICK", "LEAD"].includes(commissionStructure.event ?? "");
    if (!isFixedEvent) return;

    if (commissionStructure.type === "PERCENT") {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["type"],
        message: "CLICK and LEAD commissions must use FIXED.",
      });
    }
    if (typeof commissionStructure.amount !== "number") {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["amount"],
        message: "CLICK and LEAD commissions require a positive fixed amount.",
      });
    }
  });

// JSON-schema mirror of commissionStructureSchema for the MCP tool input contract (closed object).
const commissionStructureJsonSchema = {
  type: "object",
  description:
    "Affiliate commission structure (AFFILIATE rewards only). Provide a positive `amount` (+ optional `amountISO`) for a FIXED commission, or `percent` for a PERCENT commission. CLICK and LEAD commissions must use FIXED.",
  properties: {
    type: { type: ["string", "null"], enum: ["PERCENT", "FIXED", null] },
    event: {
      type: ["string", "null"],
      enum: ["CLICK", "LEAD", "SALE", null],
      description: "The affiliate event that earns the commission. `CLICK` and `LEAD` must use `FIXED`.",
    },
    amount: {
      type: ["integer", "null"],
      minimum: 1,
      maximum: COMMISSION_AMOUNT_MAXIMUM,
      description: COMMISSION_AMOUNT_DESCRIPTION,
    },
    amountISO: { type: ["string", "null"] },
    percent: { type: ["number", "null"] },
    minPaidReferrals: { type: ["integer", "null"] },
    holdDuration: { type: ["integer", "null"] },
    duration: { type: ["string", "null"], enum: ["FOREVER", "REPEATING", "ONCE", null] },
    durationInMonths: { type: ["integer", "null"] },
    approvalRequired: { type: ["boolean", "null"] },
    hasMaxAmount: { type: ["boolean", "null"] },
    maxAmount: { type: ["integer", "null"], description: COMMISSION_MINOR_UNITS_DESCRIPTION },
    maxAmountISO: { type: ["string", "null"] },
    hasIntro: { type: ["boolean", "null"] },
    introType: { type: ["string", "null"], enum: ["PERCENT", "FIXED", null] },
    introPercent: { type: ["number", "null"] },
    introAmount: { type: ["integer", "null"], description: COMMISSION_MINOR_UNITS_DESCRIPTION },
    introAmountISO: { type: ["string", "null"] },
    introDuration: { type: ["string", "null"], enum: ["REPEATING", "ONCE", null] },
    introDurationInMonths: { type: ["integer", "null"] },
  },
  allOf: [
    {
      if: {
        properties: { event: { enum: ["CLICK", "LEAD"] } },
        required: ["event"],
      },
      then: {
        properties: {
          type: { enum: ["FIXED"] },
          amount: { type: "integer", minimum: 1 },
        },
        required: ["amount"],
      },
    },
  ],
  additionalProperties: false,
} as const;

// `description` is the referrer's side and `referralDescription` the friend's. An agent that
// folds both sides into `description` leaves the friend's side empty wherever it is shown alone.
const REWARD_DESCRIPTION_DESCRIPTION =
  "What the referrer gets. Shown to the referrer, and listed by the `{{campaignRewards}}` email token. Name only the reward, in the words the customer gave, such as `$20` or `1 free month`, because the dashboard and emails show it after words such as \"You earned\". For a `DOUBLE_SIDED` reward, put the friend's reward in `referralDescription`, not here.";
const REWARD_REFERRAL_DESCRIPTION_DESCRIPTION =
  "`DOUBLE_SIDED` rewards only. What the referred friend gets, shown to the referred friend. Name only the reward, in the words the customer gave, such as `$20` or `1 free month`. Set it on every `DOUBLE_SIDED` reward; `description` covers the referrer's side only.";

// Writable fields shared by the create and update campaign-reward tools.
const REWARD_METADATA_DESCRIPTION =
  "Custom key/value metadata. Sending it replaces the stored object. Each value must be a string, number, or boolean of up to 500 characters. Each key must have 1 to 40 characters once camelCased, and two keys that camelCase to the same key are rejected. Up to 50 keys. An entry that breaks these rules returns `400`. " +
  "For DOUBLE_SIDED referral rewards, `rewardAmount` is the referrer's amount and `referredRewardAmount` the friend's; without `referredRewardAmount` the friend uses `rewardAmount` unless `referralDescription` is a percent or free offer. Positive amounts use whole units for zero-decimal currencies and at most two decimals otherwise.";

const rewardWritableFields = {
  title: z.string().min(1).max(100).optional(),
  description: z.string().max(255).optional(),
  event: z.enum(["LEAD", "CONVERSION"]).optional(),
  referralDescription: z.string().max(255).nullable().optional(),
  imageUrl: z.string().nullable().optional(),
  imageIconKey: z.enum(REWARD_IMAGE_ICON_KEYS).nullable().optional(),
  // `null` is a real value: it puts the reward in Default.
  groupId: z.string().min(1).nullable().optional(),
  isVisible: z.boolean().optional(),
  isUnlimited: z.boolean().optional(),
  referredRewardUpfront: z.boolean().optional(),
  limit: z.number().int().min(0).optional(),
  conversionsRequired: z.number().int().min(1).optional(),
  numberOfWinners: z.number().int().min(0).optional(),
  order: z.number().int().optional(),
  limitDuration: z.enum(["IN_TOTAL", "PER_MONTH", "PER_YEAR"]).optional(),
  nextMilestonePrefix: z.string().max(255).nullable().optional(),
  nextMilestoneSuffix: z.string().max(255).nullable().optional(),
  couponCode: z.string().max(100).nullable().optional(),
  referralCouponCode: z.string().max(100).nullable().optional(),
  metadata: z.record(z.string(), z.unknown()).optional().describe(REWARD_METADATA_DESCRIPTION),
  commissionStructure: commissionStructureSchema.optional(),
  value: rewardTaxValuationSchema.nullable().optional(),
  referredValue: rewardTaxValuationSchema.nullable().optional(),
};

const createCampaignRewardSchema = z.object({
  type: z.enum(["SINGLE_SIDED", "DOUBLE_SIDED", "MILESTONE", "LEADERBOARD", "AFFILIATE"]),
  ...rewardWritableFields,
});

const updateCampaignRewardSchema = z.object({
  campaignRewardId: z.string().min(1),
  ...rewardWritableFields,
});

const deleteCampaignRewardSchema = z.object({
  campaignRewardId: z.string().min(1),
});

const listCampaignRewardsSchema = z.object({
  groupId: z.string().min(1).optional(),
});

const campaignGroupRuleSchema = z.object({
  type: z.enum(["PARTICIPANT", "EMAIL", "DOMAIN"]),
  value: z.string().min(1).max(254),
});

const createCampaignGroupSchema = z.object({
  name: z.string().min(1).max(100),
  rules: z.array(campaignGroupRuleSchema).max(0).optional(),
});

const updateCampaignGroupSchema = z
  .object({
    groupId: z.string().min(1),
    name: z.string().min(1).max(100).optional(),
    order: z.number().int().min(0).optional(),
    rules: z.array(campaignGroupRuleSchema).max(500).optional(),
  })
  .refine((v) => [v.name, v.order, v.rules].some((x) => x !== undefined), {
    message: "Provide at least one group field to update.",
  });

const deleteCampaignGroupSchema = z.object({
  groupId: z.string().min(1),
});

const programResourceCommonFields = {
  campaignId: z.string().min(1).optional(),
  title: z.string().min(1).max(120),
  description: z.string().max(500).nullable().optional(),
  category: z.string().max(60).nullable().optional(),
  isPublished: z.boolean().optional(),
};

const PROGRAM_RESOURCE_MAX_FILE_BYTES = 10 * 1024 * 1024;
const PROGRAM_RESOURCE_MAX_FILE_NAME_LENGTH = 120;
const PROGRAM_RESOURCE_MAX_BASE64_LENGTH = 4 * Math.ceil(PROGRAM_RESOURCE_MAX_FILE_BYTES / 3);
const PROGRAM_RESOURCE_MIME_BY_EXTENSION = {
  jpg: ["image/jpeg", "image/jpg"],
  jpeg: ["image/jpeg", "image/jpg"],
  png: ["image/png"],
  gif: ["image/gif"],
  webp: ["image/webp"],
  pdf: ["application/pdf"],
  csv: ["text/csv", "application/csv", "text/plain"],
  zip: ["application/zip", "application/x-zip-compressed"],
  doc: ["application/msword", "application/x-ole-storage"],
  docx: ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  xls: ["application/vnd.ms-excel", "application/x-ole-storage"],
  xlsx: ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
  ppt: ["application/vnd.ms-powerpoint", "application/x-ole-storage"],
  pptx: ["application/vnd.openxmlformats-officedocument.presentationml.presentation"],
} as const;

/** Validates base64 structure without a repeated-group regex that can overflow on 10 MB input. */
const isStructurallyValidProgramResourceBase64 = (value: string): boolean => {
  if (value.length % 4 !== 0 || /[^A-Za-z0-9+/=]/.test(value)) return false;
  const firstPadding = value.indexOf("=");
  if (firstPadding === -1) return true;
  const paddingLength = value.length - firstPadding;
  return paddingLength <= 2 && value.endsWith("=".repeat(paddingLength));
};

const prepareProgramResourceFileSchema = z.object({
  fileName: z.string().min(1).refine(
    name => name.length <= 2 * PROGRAM_RESOURCE_MAX_FILE_NAME_LENGTH &&
      Array.from(name).length <= PROGRAM_RESOURCE_MAX_FILE_NAME_LENGTH,
    `fileName must contain at most ${PROGRAM_RESOURCE_MAX_FILE_NAME_LENGTH} Unicode code points.`,
  ),
  mimeType: z.string().min(1),
  fileBase64: z.string().min(4).max(PROGRAM_RESOURCE_MAX_BASE64_LENGTH).refine(
    isStructurallyValidProgramResourceBase64,
    "fileBase64 must contain valid padded base64 bytes without a data-URL prefix or whitespace.",
  ),
  campaignId: z.string().min(1).optional(),
}).strict().superRefine((input, ctx) => {
  if (
    input.fileName !== input.fileName.trim() ||
    /[\\/\u0000-\u001f\u007f]/.test(input.fileName) ||
    input.fileName === "." || input.fileName === ".."
  ) {
    ctx.addIssue({ code: "custom", path: ["fileName"], message: "fileName must be a safe base name." });
    return;
  }
  const extension = input.fileName.includes(".") ? input.fileName.split(".").pop()!.toLowerCase() : "";
  const allowedMimes = PROGRAM_RESOURCE_MIME_BY_EXTENSION[
    extension as keyof typeof PROGRAM_RESOURCE_MIME_BY_EXTENSION
  ];
  if (!allowedMimes || !(allowedMimes as readonly string[]).includes(input.mimeType)) {
    ctx.addIssue({
      code: "custom",
      path: ["mimeType"],
      message: "mimeType must match a supported file extension.",
    });
  }
});

const programResourceUploadResultSchema = z.object({
  asset_id: z.string().min(1).optional(),
  public_id: z.string().min(1),
  version: z.number().int().positive(),
  signature: z.string().min(1),
  resource_type: z.enum(["image", "raw"]),
  type: z.literal("authenticated"),
  bytes: z.number().int().positive().max(10 * 1024 * 1024),
  secure_url: z.string().url().refine((value) => value.startsWith("https://"), "URL must use HTTPS"),
  format: z.string().min(1).optional(),
}).passthrough();

const createProgramResourceSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("FILE"),
    ...programResourceCommonFields,
    uploadTicket: z.string().min(20),
    uploadResult: programResourceUploadResultSchema,
  }).strict(),
  z.object({
    type: z.literal("LINK"),
    ...programResourceCommonFields,
    url: z.string().url().max(2048).refine((value) => value.startsWith("https://"), "URL must use HTTPS"),
  }).strict(),
  z.object({
    type: z.literal("TEXT"),
    ...programResourceCommonFields,
    text: z.string().min(1).max(5000),
  }).strict(),
]);

const updateProgramResourceSchema = z.object({
  resourceId: z.string().min(1),
  campaignId: z.string().min(1).optional(),
  type: z.enum(["FILE", "LINK", "TEXT"]).optional(),
  title: z.string().min(1).max(120).optional(),
  description: z.string().max(500).nullable().optional(),
  category: z.string().max(60).nullable().optional(),
  isPublished: z.boolean().optional(),
  position: z.number().int().min(0).max(99).optional(),
  uploadTicket: z.string().min(20).optional(),
  uploadResult: programResourceUploadResultSchema.optional(),
  url: z.string().url().max(2048).refine((value) => value.startsWith("https://"), "URL must use HTTPS").optional(),
  text: z.string().min(1).max(5000).optional(),
}).strict().superRefine((input, ctx) => {
  if (Object.keys(input).every((key) => key === "resourceId" || key === "campaignId")) {
    ctx.addIssue({ code: "custom", message: "Send at least one Resource field to update." });
  }
  if ((input.uploadTicket === undefined) !== (input.uploadResult === undefined)) {
    ctx.addIssue({
      code: "custom",
      message: "`uploadTicket` and `uploadResult` must be supplied together.",
      path: input.uploadTicket === undefined ? ["uploadTicket"] : ["uploadResult"],
    });
  }
  const suppliedContentTypes = [
    input.url === undefined ? undefined : "LINK",
    input.text === undefined ? undefined : "TEXT",
    input.uploadTicket === undefined && input.uploadResult === undefined ? undefined : "FILE",
  ].filter((value): value is "FILE" | "LINK" | "TEXT" => value !== undefined);
  if (suppliedContentTypes.length > 1) {
    ctx.addIssue({ code: "custom", message: "Send content fields for only one Resource type." });
  }
  if (input.type && suppliedContentTypes.some((contentType) => contentType !== input.type)) {
    ctx.addIssue({
      code: "custom",
      message: "Content fields must match the selected Resource type.",
      path: ["type"],
    });
  }
  if (input.type && suppliedContentTypes.length === 0) {
    ctx.addIssue({
      code: "custom",
      message: `Changing a Program Resource to ${input.type} requires its replacement content.`,
      path: ["type"],
    });
  }
});

const deleteProgramResourceSchema = z.object({
  resourceId: z.string().min(1),
});

const createMobileParticipantTokenSchema = addParticipantSchema;

const participantAuthHashSchema = z.object({
  email: z.string().min(3),
  participantAuthSecret: z.string().min(1),
  affiliateJoin: z.boolean().default(false),
});

const webhookNormalizeSchema = z.object({
  payload: z.unknown(),
});

// The `growsurf_list_integrations` payload, as read by the connect-link tool.
type IntegrationListPayload = {
  integrations?: Array<{
    id?: string;
    connected?: boolean;
    enabled?: boolean;
    autoDisabled?: boolean;
    connectUrl?: string;
  }>;
};

// Integration connect-link tool. `integration` must be one of the connectable keys
// (see ./growsurf/integrations); `campaignId` overrides GROWSURF_CAMPAIGN_ID as the link target.
const integrationConnectLinkSchema = z.object({
  integration: z.enum(ACCEPTED_INTEGRATION_KEYS as unknown as [string, ...string[]]),
  campaignId: z.string().min(1).optional(),
});

// ---- Team tools ----

const updateTeamSchema = z.object({
  name: z.string().min(1).max(255),
});

// ---- Campaign webhook tools ----

// Single source of truth for webhook event names — mirrors openapi WebhookEvent. `.options`
// is reused as the JSON Schema `enum` so the zod and JSON schemas cannot drift.
const webhookEventSchema = z.enum([
  "PARTICIPANT_REACHED_A_GOAL",
  "NEW_PARTICIPANT_ADDED",
  "CAMPAIGN_ENDED",
  "PARTICIPANT_FRAUD_STATUS_UPDATED",
  "NEW_COMMISSION_ADDED",
  "COMMISSION_ADJUSTED",
  "NEW_PAYOUT_ISSUED",
]);

const WEBHOOK_EVENTS = [...webhookEventSchema.options];

const createWebhookSchema = z.object({
  payloadUrl: z.string().min(1),
  events: z.array(webhookEventSchema).optional(),
  secret: z.string().min(1).optional(),
  isEnabled: z.boolean().optional(),
});

const updateWebhookSchema = z
  .object({
    webhookId: z.string().min(1),
    payloadUrl: z.string().min(1).optional(),
    events: z.array(webhookEventSchema).optional(),
    secret: z.string().min(1).optional(),
    isEnabled: z.boolean().optional(),
  })
  .refine(
    (v) =>
      v.payloadUrl !== undefined ||
      v.events !== undefined ||
      v.secret !== undefined ||
      v.isEnabled !== undefined,
    { message: "Provide at least one webhook field to update." },
  );

const deleteWebhookSchema = z.object({ webhookId: z.string().min(1) });

const testWebhookSchema = z.object({
  webhookId: z.string().min(1),
  event: webhookEventSchema.optional(),
});

// ---- Campaign analytics tool ----

const getCampaignAnalyticsSchema = z.object({
  interval: z.enum(["day", "week", "month", "total"]).optional(),
  // Modeled as a free string like the OpenAPI `include` param so additive server values do not
  // require an MCP release solely to pass through the new token.
  include: z.string().optional(),
  days: z.number().int().min(1).max(1825).optional(),
  startDate: z.number().int().optional(),
  endDate: z.number().int().optional(),
  timezone: z.string().min(1).optional(),
  platform: z.enum(["ALL", "WEB", "IOS", "ANDROID"]).optional(),
});

const getCampaignActivationAnalyticsSchema = z
  .object({
    cohortFrom: z.number().int().optional(),
    cohortTo: z.number().int().optional(),
    cohortInterval: z.enum(["day", "week", "month"]).optional(),
    observationWindowDays: z.union([z.literal(7), z.literal(30)]).optional(),
    timezone: z.string().min(1).optional(),
  })
  .superRefine((input, ctx) => {
    if ((input.cohortFrom === undefined) !== (input.cohortTo === undefined)) {
      ctx.addIssue({
        code: "custom",
        message: "Provide both cohortFrom and cohortTo, or omit both.",
        path: input.cohortFrom === undefined ? ["cohortFrom"] : ["cohortTo"],
      });
    }
    if (input.cohortFrom !== undefined && input.cohortTo !== undefined && input.cohortTo <= input.cohortFrom) {
      ctx.addIssue({
        code: "custom",
        message: "cohortTo must be greater than cohortFrom.",
        path: ["cohortTo"],
      });
    }
  });

// ---- Participant email / analytics / activity-log / update tools ----

const listParticipantsSchema = z.object({
  limit: z.number().int().min(1).max(100).optional(),
  nextId: z.string().min(1).optional(),
  metadata: z
    .record(z.string().min(1).max(40), z.union([z.string(), z.number(), z.boolean()]).transform(String))
    .refine((value) => Object.keys(value).length >= 1 && Object.keys(value).length <= 3, {
      message: "metadata accepts 1 to 3 keys.",
    })
    .optional(),
  groupId: z.string().min(1).optional(),
});

// The participant is addressed by GrowSurf participant ID OR email (identical path parameter),
// mirroring the existing trigger/record participant tools. Shared identity fields + refine.
const participantIdentityFields = {
  participantId: z.string().min(1).optional(),
  participantEmail: z.string().min(3).optional(),
};
const hasParticipantIdentity = (v: { participantId?: string | undefined; participantEmail?: string | undefined }) =>
  Boolean(v.participantId) || Boolean(v.participantEmail);
const PARTICIPANT_IDENTITY_HINT = "Provide participantId or participantEmail.";

const getParticipantSchema = z.object({ ...participantIdentityFields }).refine(hasParticipantIdentity, {
  message: PARTICIPANT_IDENTITY_HINT,
});

const emailParticipantSchema = z
  .object({
    ...participantIdentityFields,
    emailType: z.string().min(1).optional(),
    subject: z.string().max(255).optional(),
    body: z.string().min(1).optional(),
    preheader: z.string().optional(),
  })
  .refine(hasParticipantIdentity, { message: PARTICIPANT_IDENTITY_HINT })
  .refine(
    (v) =>
      (Boolean(v.emailType) && !Boolean(v.subject) && !Boolean(v.body)) ||
      (!Boolean(v.emailType) && Boolean(v.subject) && Boolean(v.body)),
    {
      message: "Provide either emailType (template mode) or both subject and body (free-form mode).",
    },
  );

const getParticipantAnalyticsSchema = z
  .object({
    ...participantIdentityFields,
    // Keep this open so new server-supported include tokens do not require an MCP release.
    include: z.string().min(1).optional(),
    interval: z.enum(["day", "week", "month"]).optional(),
    days: z.number().int().min(1).max(1825).optional(),
    startDate: z.number().int().optional(),
    endDate: z.number().int().optional(),
  })
  .refine(hasParticipantIdentity, { message: PARTICIPANT_IDENTITY_HINT });

const getParticipantActivityLogsSchema = z
  .object({
    ...participantIdentityFields,
    limit: z.number().int().min(1).max(100).optional(),
    offset: z.number().int().min(0).optional(),
  })
  .refine(hasParticipantIdentity, { message: PARTICIPANT_IDENTITY_HINT });

const getParticipantPayoutDestinationSchema = z
  .object({
    ...participantIdentityFields,
  })
  .refine(hasParticipantIdentity, { message: PARTICIPANT_IDENTITY_HINT });

const requestParticipantPayoutDestinationConfirmationSchema = z
  .object({
    ...participantIdentityFields,
    provider: z.enum(PAYOUT_DESTINATION_PROVIDER_INPUTS),
  })
  .refine(hasParticipantIdentity, { message: PARTICIPANT_IDENTITY_HINT });

const updateParticipantSchema = z
  .object({
    ...participantIdentityFields,
    affiliateStatus: z.enum(["APPROVED", "SUSPENDED", "BANNED"]).optional(),
    referredBy: z.string().max(100).optional(),
    email: z.string().min(3).optional(),
    firstName: z.string().max(255).optional(),
    lastName: z.string().max(255).optional(),
    metadata: z.record(z.string(), z.unknown()).optional(),
    referralStatus: z.enum(["CREDIT_PENDING", "CREDIT_AWARDED", "CREDIT_EXPIRED"]).optional(),
    vanityKeys: z.array(z.string().min(1).max(20).regex(/^[A-Za-z0-9_-]+$/)).max(5).optional(),
    unsubscribed: z.boolean().optional(),
    notes: z.string().max(500).optional(),
    // `null` is a real value here: it clears the participant's language back to the program's base.
    language: z.string().nullable().optional(),
    // `null` is a real value here: it moves the participant to Default.
    groupId: z.string().min(1).nullable().optional(),
  })
  .refine(hasParticipantIdentity, { message: PARTICIPANT_IDENTITY_HINT })
  .refine(
    (v) =>
      [
        v.affiliateStatus,
        v.referredBy,
        v.email,
        v.firstName,
        v.lastName,
        v.metadata,
        v.referralStatus,
        v.vanityKeys,
        v.unsubscribed,
        v.notes,
        v.language,
        v.groupId,
      ].some((x) => x !== undefined),
    { message: "Provide at least one participant field to update." },
  );

// Bulk delete is campaign-scoped (POST /campaign/{id}/participants/bulk-delete), not addressed by a
// single participant identity — each array entry is itself an ID-or-email identifier.
const bulkDeleteParticipantsSchema = z.object({
  participants: z
    .array(
      z
        .string()
        .min(1)
        .describe("A GrowSurf participant ID or an email address identifying one participant to delete."),
    )
    .min(1)
    .max(200)
    .describe("GrowSurf participant IDs and/or email addresses to delete (1-200 entries; mixed lists allowed)."),
});

const bulkMoveParticipantsSchema = z.object({
  participants: z.array(z.string().min(1)).min(1).max(200),
  // Required by REST; `null` moves the participants to Default.
  groupId: z.string().min(1).nullable(),
});

export type CreateGrowSurfMcpServerOptions = {
  env?: Env;
  /** Explicit opt-in. The default preserves the complete published discovery surface. */
  toolSurface?: ToolSurface;
  resolveCredentialContext?: ResolveVerifiedCredentialContext;
  // Optional aggregate insights (program-design figures, advisor rules, troubleshooting playbook)
  // that a hosted deployment loads for `growsurf_program_design_advisor` and
  // `growsurf_troubleshoot_referral_tracking`. Without it those tools return documentation-based
  // guidance and point at the hosted server.
  insights?: GrowSurfInsightsBundle;
};

export const createGrowSurfMcpServer = (options: CreateGrowSurfMcpServerOptions = {}) => {
  const env = options.env ?? getEnv();
  const toolSurface = options.toolSurface ?? "full";
  if (!SUPPORTED_TOOL_SURFACES.includes(toolSurface)) throw new Error("Unknown tool surface.");
  const isCompact = toolSurface === "compact";
  const formatToolReferences = (text: string) => isCompact ? compactAuthoredText(text) : text;

  const server = new Server(
    {
      name: "growsurf-mcp",
      version: GROWSURF_MCP_VERSION,
    },
    {
      capabilities: {
        tools: {},
        resources: {},
        prompts: {},
      },
      instructions: isCompact ? `${GROWSURF_SERVER_INSTRUCTIONS}\n\n${COMPACT_CONNECTION_INSTRUCTIONS}` : GROWSURF_SERVER_INSTRUCTIONS,
    },
  );

  server.setRequestHandler(ListResourcesRequestSchema, async () => {
    return {
      resources: [
        ...PUBLIC_GROWSURF_RESOURCES,
        ...(env.GROWSURF_API_KEY && env.GROWSURF_CAMPAIGN_ID ? [
          {
            uri: "growsurf://campaign",
            name: "GrowSurf Campaign Details",
            description: "Full campaign (program) details fetched from GrowSurf REST API.",
            mimeType: "application/json",
          },
        ] : []),
      ],
    };
  });

  server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
    const publicResource = readPublicGrowSurfResource(request.params.uri);
    if (publicResource) return {
      ...publicResource,
      contents: publicResource.contents.map(content => ({ ...content, text: formatToolReferences(content.text) })),
    };

    if (request.params.uri === "growsurf://campaign") {
      // The campaign resource has no per-read arguments, so it stays scoped to GROWSURF_CAMPAIGN_ID.
      const campaignResource = requireGrowSurfClient(env);
      const result = await campaignResource.getCampaign();
      return {
        contents: [
          {
            uri: request.params.uri,
            mimeType: "application/json",
            text: safeJson(result),
          },
        ],
      };
    }
    throw new Error(`Unknown resource: ${request.params.uri}`);
  });

  server.setRequestHandler(ListPromptsRequestSchema, async () => {
    return {
      prompts: listGrowSurfPrompts().filter(prompt => !isCompact || prompt.name !== "wire_webhooks"),
    };
  });

  server.setRequestHandler(GetPromptRequestSchema, async (request) => {
    if (isCompact && ["wire_webhooks", "growsurf_wire_webhooks"].includes(request.params.name)) {
      return {
        description: "Configure and test webhooks on the full connection.",
        messages: [{ role: "user" as const, content: { type: "text" as const, text: COMPACT_CONNECTION_INSTRUCTIONS } }],
      };
    }
    const prompt = getGrowSurfPrompt(request.params.name, request.params.arguments ?? {}, formatToolReferences);
    return { ...prompt, messages: prompt.messages.map(message => ({
      ...message, content: { ...message.content, text: isCompact ? `${COMPACT_CONNECTION_INSTRUCTIONS}\n\n${message.content.text}` : message.content.text },
    })) };
  });

  const { getAvailableTools, callTool } = buildToolRuntime(env, options, formatToolReferences);
  server.setRequestHandler(ListToolsRequestSchema, async () => {
    const tools = getAvailableTools();
    if (!options.resolveCredentialContext) return { tools };
    return { tools: filterToolsForCredential(tools, await options.resolveCredentialContext()) };
  });
  server.setRequestHandler(CallToolRequestSchema, callTool);
  return server;
};

/** Prepare an opt-in catalog without using a credential or contacting GrowSurf. */
export const prepareGrowSurfV2 = (options: GrowSurfV2Options = {}) => {
  const env = options.env ?? getEnv();
  const runtime = buildToolRuntime(env, options, text => text);
  return prepareV2Catalog(options, GROWSURF_MCP_VERSION, runtime.getAvailableTools(), (token, format) => {
    const boundEnv = { ...env, GROWSURF_API_KEY: token ?? env.GROWSURF_API_KEY };
    return buildToolRuntime(boundEnv, options, format, true).callTool;
  });
};

// Each connection has its own downstream credential. Only the original handlers call REST.
const buildToolRuntime = (
  env: Env,
  options: CreateGrowSurfMcpServerOptions,
  formatToolReferences: (text: string) => string,
  summaryOnly = false,
) => {
  const installKitEnv = { campaignId: env.GROWSURF_CAMPAIGN_ID };
  const isCompact = options.toolSurface === "compact";
  // Builds the static tool catalog once per server while leaving credential filtering request-scoped.
  const buildToolsWithMetadata = () => {
    const tools: Tool[] = [
        {
          name: "growsurf_integration_guide",
          description: "Plan a web integration for a referral or affiliate program. Returns Markdown steps for installing the Universal Code, identifying participants, tracking referrals or sales, and verifying webhooks. Does not inspect or change a program. Use `growsurf_client_snippets` for browser JavaScript examples, `growsurf_api_library_snippets` for backend code, or `growsurf_mobile_sdk_guide` for native or React Native apps.",
          inputSchema: {
            type: "object",
            properties: {
              programType: { type: "string", enum: ["referral", "affiliate", "both"], default: "both" },
              participantAuthEnabled: { type: "boolean", default: false },
              referralTrigger: { type: "string", enum: ["signup", "signup_plus_qualifying_action"], default: "signup_plus_qualifying_action" },
              singlePageApp: { type: "boolean", default: false },
              webhookSecurity: { type: "string", enum: ["signature", "token_in_url", "none"], default: "signature", description: "Always recommends signature verification. Legacy values are accepted for compatibility and cannot disable verification." },
            },
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_agent_program_creation_eval",
          description:
            "Generate Markdown prompts and acceptance checks for evaluating an agent's program-creation workflow: starter content, rewards, configuration, and frontend installation. Does not create a program or run the checks. Use `growsurf_program_design_advisor` to choose a program design, or `growsurf_integration_guide` to plan its web integration.",
          inputSchema: {
            type: "object",
            properties: {
              programType: { type: "string", enum: ["referral", "affiliate", "both"], default: "both" },
              includeOneShotPrompts: { type: "boolean", default: true },
            },
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_program_design_advisor",
          description:
            "Generate program designs, benchmarks, typical rewards, and metric definitions, including participant-to-referral and lead-to-referral ratios. Read-only. Returns a short draft, complete `benchmarkFacts`, a proposed `configurationPlan`, and unresolved `decisions`. Incentive amounts and qualifying actions remain unresolved unless supplied by the customer. `detail: summary` returns a configuration draft and reward structure; `detail: full` adds detailed benchmark tables. Hosted figures describe GrowSurf's high-performing programs; without a bundle, guidance is documentation-based. `programType: AFFILIATE` selects affiliate advice. `industry: other` covers local services, pets, hospitality, and agencies. All inputs are optional.",
          inputSchema: {
            type: "object",
            properties: {
              programType: { type: "string", enum: ["REFERRAL", "AFFILIATE"], default: "REFERRAL" },
              industry: {
                type: "string",
                enum: [...ADVISOR_INDUSTRIES],
                default: "other",
                description: "Closest industry segment: `financial_services_fintech` (banking, lending, investing, insurance, payments, crypto), `saas_ai` (software sold to businesses, developer tools, AI products), `media_newsletters` (newsletters, podcasts, publishers, content brands), `healthcare_wellness` (clinics, telehealth, fitness, nutrition, mental health, supplements), `education_workforce` (courses, bootcamps, tutoring, hiring and job platforms), `consumer_subscriptions_commerce` (consumer apps, e-commerce, marketplaces, subscription boxes). Use `other` when no segment clearly fits (local services, pets, hospitality, agencies) rather than stretching one; `other` returns the platform-wide figures.",
              },
              goal: {
                type: "string",
                enum: [...ADVISOR_GOALS],
                default: "other",
                description: "What a successful referral means for the business. `paid_conversions` and `leads` imply a qualifying action; `signups`, `subscribers`, and `waitlist` count the signup unless a separate `qualifyingAction` needs clarification. This advisor goal differs from the program creation goal included in `configurationPlan`.",
              },
              businessModel: { type: "string", maxLength: 500, description: "One line on what the business sells and how. Also set `salesMotion` when the buying process is known." },
              salesMotion: { type: "string", enum: [...ADVISOR_SALES_MOTIONS], description: "Use `sales_led` for demos, sales calls, negotiated pricing, or signed contracts; use `self_service` when customers buy directly. This selects the reward structure. Omit when unknown." },
              audience: { type: "string", maxLength: 500, description: "Who refers whom." },
              qualifyingAction: { type: "string", maxLength: 500, description: "The action a referred friend must complete, in the customer's words." },
              rewardBudgetPerReferral: { type: "number", minimum: 0, description: "The customer's spending limit per successful referral, in major currency units. A budget does not select an incentive amount or commission rate. Budget comparisons omit the mixed-currency reward amount bands." },
              currencyISO: { type: "string", pattern: "^[A-Za-z]{3}$", description: "ISO 4217 code. Non-USD advice omits the dollar reward bands. No exchange rate or equivalent-currency benchmark is available." },
              companyName: { type: "string", minLength: 1, maxLength: 200, description: "Used in the heading and proposed program name; omit it when unknown." },
              detail: { type: "string", enum: [...ADVISOR_DETAILS], default: "summary", description: "Use summary for a first design or configuration draft, including a reward structure recommendation. Use full only for requested detailed benchmark tables or specific figures absent from the summary, such as reward amounts, share channels, or integration proportions." },
              includeRules: { type: "boolean", default: false, description: "Append guidance on applying the recommendations. Off by default." },
            },
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_troubleshoot_referral_tracking",
          description:
            "Diagnose referral tracking and program problems. Accepts a symptom or description without requiring a program or participant ID. Covers referrals not credited, participant emails not sending, rewards not issued, participants not added, Universal Code not detected, integrations or CRMs not syncing, Zapier errors, fraud flags, and analytics discrepancies. Returns ordered diagnostic checks, likely causes, fixes, and documentation links. It does not read program or participant records. Unknown `symptom` keys return the available symptoms. A `description` matches only when it contains a symptom label or alias verbatim; otherwise the symptom list is returned.",
          inputSchema: {
            type: "object",
            properties: {
              symptom: { type: "string", minLength: 1, maxLength: 100, examples: playbookSymptomKeys(options.insights), description: `The symptom to diagnose. Known keys: ${playbookSymptomKeys(options.insights).map((key) => "`" + key + "`").join(", ")}. Unknown keys return the symptom list.` },
              description: { type: "string", minLength: 3, maxLength: 2000, description: "The problem in the customer's words, when `symptom` is unknown." },
              campaignId: { ...CAMPAIGN_ID_JSON_PROP, minLength: 1 },
              participantId: { type: "string", minLength: 1, description: "Affected participant id, echoed into participant-level checks." },
              participantEmail: { type: "string", minLength: 3, description: "Affected participant email, when the id is unknown." },
            },
            anyOf: [{ required: ["symptom"] }, { required: ["description"] }],
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_mobile_sdk_guide",
          description:
            "Get Markdown implementation guidance for native iOS/Android SDK 0.10.7 or React Native SDK 0.3.4, including attribution, `shareUrl` sharing, `trackShare`, and the native GrowSurf Window. Choose `platform` and `participantState` to tailor the guide; `includeInstallSnippets` controls installation examples. Does not install an SDK or create a participant token. Use `growsurf_client_snippets` for browser JavaScript or `growsurf_api_library_snippets` for backend token-creation code.",
          inputSchema: {
            type: "object",
            properties: {
              platform: {
                type: "string",
                enum: ["ios", "android", "both", "react_native"],
                default: "both",
                description: "`both` renders the native iOS and Android SDKs. `react_native` renders the React Native SDK for bare React Native apps and Expo development builds.",
              },
              attributionProvider: {
                type: "string",
                enum: ["all", "direct_link", "google_play", "branch", "adjust", "appsflyer", "singular", "none"],
                default: "all",
              },
              participantState: {
                type: "string",
                enum: ["new_participant", "existing_signed_in_user", "both"],
                default: "both",
              },
              serverVerifiedQualifyingAction: { type: "boolean", default: true },
              includeInstallSnippets: { type: "boolean", default: true },
              campaignId: { type: "string" },
              mobilePublicKey: { type: "string" },
            },
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_api_library_snippets",
          description:
            "Generate Markdown code examples for the official backend REST API libraries in TypeScript, Python, PHP, Ruby, and Java. Select `language` and `workflow`; both default to `all`. Covers setup, program lookup, participant creation, referral credit, sales, and mobile participant tokens. Returns code without executing API calls. Use `growsurf_client_snippets` for browser JavaScript or `growsurf_mobile_sdk_guide` for native or React Native app setup.",
          inputSchema: {
            type: "object",
            properties: {
              language: {
                type: "string",
                enum: ["typescript", "python", "php", "ruby", "java", "all"],
                default: "all",
              },
              workflow: {
                type: "string",
                enum: [
                  "setup",
                  "campaign_lookup",
                  "add_participant",
                  "trigger_referral",
                  "record_transaction",
                  "mobile_participant_token",
                  "all",
                ],
                default: "all",
              },
              campaignId: { type: "string" },
              email: { type: "string" },
              referredBy: { type: "string" },
              participantIdOrEmail: { type: "string" },
            },
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_get_campaign",
          description:
            "Fetch your GrowSurf campaign (program) details via REST. Embedded reward settings do not establish that an individual reward was earned, approved, or delivered. Earned reward records belong to the individual participant. Targets `campaignId` if supplied, otherwise `GROWSURF_CAMPAIGN_ID`.",
          inputSchema: { type: "object", properties: {}, additionalProperties: false },
        },
        {
          name: "growsurf_list_campaigns",
          description:
            "List the GrowSurf programs available to the bound team, including their IDs for program selection. Deleted programs are not returned. Does not require `GROWSURF_CAMPAIGN_ID`.",
          inputSchema: { type: "object", properties: {}, additionalProperties: false },
        },
        {
          name: "growsurf_create_campaign",
          description:
            "Create a new GrowSurf program (campaign) with type-appropriate starter content and optional inline rewards. Starter content includes Design, Emails, Options, Installation, and GrowSurf Window defaults. Only `type` is required. The program starts in `DRAFT` status and is owned by the credential's bound team. `currencyISO` defaults to `USD` and is immutable after creation. `goal` sets the sharing settings at creation and cannot be set later. Incentives require the customer's chosen amount or commission rate. Without `rewards`, GrowSurf's starter rewards are switched off and award nothing. A referral program created with a `DOUBLE_SIDED` reward (inline or starter) starts with GrowSurf-hosted referral links (`useGrowSurfHostedLinks`) and the Claim Offer page on; `rewards: []` leaves them off, except for `goal: TELEHEALTH`, which always turns them on. Editor-tab configuration is not accepted here. Does not require `GROWSURF_CAMPAIGN_ID`. The response includes the new program `id`.",
          inputSchema: {
            type: "object",
            properties: {
              type: { type: "string", enum: ["REFERRAL", "AFFILIATE"] },
              name: { type: "string", minLength: 1 },
              companyName: { type: ["string", "null"], minLength: 1 },
              companyLogoImageUrl: { type: ["string", "null"], minLength: 1 },
              currencyISO: { type: "string" },
              goal: {
                type: "string",
                enum: [...CAMPAIGN_GOALS],
                description:
                  "What the program is for, which seeds the share buttons and the starter rewards that suit that audience. Programs whose participants refer other businesses (`CUSTOMERS`, `USERS`, `B2B_SAAS_SELF_SERVICE`, `B2B_SAAS_ENTERPRISE`, `HEALTHCARE_PROVIDERS`) start with the LinkedIn share button visible. Consumer, financial, education, insurance, telehealth, newsletter, and waitlist programs (`B2C_SUBSCRIPTIONS`, `FINANCIAL_SERVICES`, `ONLINE_EDUCATION`, `INSURANCE`, `ONLINE_INSURANCE`, `TELEHEALTH`, `SUBSCRIBERS`, `WAITLIST`) start with it hidden. On a referral program, each goal also sets the rest of its share buttons to suit that audience — a telehealth program keeps the public feeds off, a consumer subscription turns Pinterest and Reddit on; an affiliate program has its own share defaults, so only the LinkedIn default applies to one. When you create a referral program without `rewards`, the goal also decides the starter rewards: most goals get one double-sided reward, `HEALTHCARE_PROVIDERS` gets a single-sided reward, `SUBSCRIBERS` gets a four-step milestone ladder, and `WAITLIST` gets a leaderboard. Every starter reward arrives switched off with a placeholder name, so the program awards nothing until the customer sets the amount and turns one on. `TELEHEALTH` is for consumer telehealth and wellness subscriptions, where patients refer friends; `HEALTHCARE_PROVIDERS` is for provider networks and clinician-facing products, where practices refer peer practices. `INSURANCE` replaces `ONLINE_INSURANCE`, which is still accepted and behaves identically. Omit `goal` and every share button keeps its standard default. Sharing settings remain editable after creation. The goal itself is set only at creation.",
              },
              rewards: {
                type: "array",
                items: {
                  type: "object",
                  required: ["type"],
                  properties: {
                    type: {
                      type: "string",
                      enum: ["SINGLE_SIDED", "DOUBLE_SIDED", "MILESTONE", "LEADERBOARD", "AFFILIATE"],
                      description: "The reward type. Required on every reward. The other fields match `growsurf_create_campaign_reward`. On a `DOUBLE_SIDED` reward, set both `description` (what the referrer gets) and `referralDescription` (what the referred friend gets).",
                    },
                  },
                  additionalProperties: true,
                },
                description:
                  "Rewards to create with the program. Include this only when the person told you the amount and who funds it. Omit it and the program is seeded with starter rewards that are switched off, awarding nothing until the customer enables one. Send `[]` to start with no rewards at all.",
              },
            },
            required: ["type"],
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_update_campaign",
          description:
            "Update your GrowSurf program's (campaign's) identity and lifecycle: name, companyName, companyLogoImageUrl, and status (set IN_PROGRESS to publish/resume the program, COMPLETE to end it). Only the fields you send are changed. `type`, `urlId`, and `currencyISO` are immutable (currency is chosen once at program creation), so this tool does not accept them. Editor-tab config (design, emails, options, installation) is edited with the dedicated config sub-resource tools, not here. Targets `campaignId` if you pass it, otherwise GROWSURF_CAMPAIGN_ID.",
          inputSchema: {
            type: "object",
            properties: {
              name: { type: "string", minLength: 1 },
              companyName: { type: ["string", "null"], minLength: 1 },
              companyLogoImageUrl: { type: ["string", "null"], minLength: 1 },
              status: {
                type: "string",
                enum: ["IN_PROGRESS", "COMPLETE"],
                description:
                  "Lifecycle transition. IN_PROGRESS publishes/resumes the program; COMPLETE ends it. These are the only accepted targets — DRAFT/PENDING/CANCELLED are rejected by the API.",
              },
            },
            // `campaignId` only targets a program, so it does not count as a field to update.
            anyOf: [
              { required: ["name"] },
              { required: ["companyName"] },
              { required: ["companyLogoImageUrl"] },
              { required: ["status"] },
            ],
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_clone_campaign",
          description:
            "Clone your GrowSurf program (campaign) into a new DRAFT program. Integrations and credentials are not copied; active rewards are cloned. Targets `campaignId` if you pass it, otherwise GROWSURF_CAMPAIGN_ID.",
          inputSchema: { type: "object", properties: {}, additionalProperties: false },
        },
        {
          name: "growsurf_list_campaign_rewards",
          description: "List your GrowSurf program's configured Campaign Rewards, including switched-off rewards and rewards whose reward type is not selected. Deleted rewards are excluded. A reward can be earned only when it also appears in the campaign response's embedded `rewards` array. The list includes every group's rewards; each reward's `groupId` names its group (`null` is Default). These settings do not establish that a participant earned or received a reward; earned reward records belong to the individual participant. Targets `campaignId` if supplied, otherwise `GROWSURF_CAMPAIGN_ID`.",
          inputSchema: {
            type: "object",
            properties: {
              groupId: {
                type: "string",
                description:
                  "Return only this group's rewards (`grp_…`). To get Default's rewards, omit `groupId` and keep the rewards whose `groupId` is `null`. An ID that is not a group in this program returns `404`.",
              },
            },
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_create_campaign_reward",
          description:
            "Create a new campaign reward (reward config) on your GrowSurf program. `type` must be compatible with the program type (affiliate programs support only AFFILIATE rewards; referral programs support the other types). An AFFILIATE reward also requires `commissionStructure`. A `DOUBLE_SIDED` reward has two descriptions: set `description` to what the referrer gets and `referralDescription` to what the referred friend gets. A concurrent edit can return `409`; reload the program before retrying. Targets `campaignId` if you pass it, otherwise GROWSURF_CAMPAIGN_ID.",
          inputSchema: {
            type: "object",
            properties: {
              type: { type: "string", enum: ["SINGLE_SIDED", "DOUBLE_SIDED", "MILESTONE", "LEADERBOARD", "AFFILIATE"] },
              title: { type: "string", maxLength: 100 },
              description: { type: "string", maxLength: 255, description: REWARD_DESCRIPTION_DESCRIPTION },
              event: {
                type: "string",
                enum: ["LEAD", "CONVERSION"],
                description:
                  "The referral event that earns this Campaign Reward. Use `LEAD` for a referred signup or `CONVERSION` for a qualifying action. A `LEAD` reward requires a later custom conversion trigger. Referral reward types only.",
              },
              referralDescription: { type: ["string", "null"], maxLength: 255, description: REWARD_REFERRAL_DESCRIPTION_DESCRIPTION },
              imageUrl: { type: ["string", "null"] },
              imageIconKey: {
                type: ["string", "null"],
                enum: [...REWARD_IMAGE_ICON_KEYS, null],
                description:
                  "The starter icon shown for the reward, or `null` when `imageUrl` is your own image. Participant pages draw this icon in your program's accent color. Also set `imageUrl` to the icon's image so the iOS and Android SDKs can show it. Sending `imageUrl` without `imageIconKey` clears it.",
              },
              groupId: {
                type: ["string", "null"],
                description:
                  "The group this reward belongs to (`grp_…`), or `null` for Default. A participant earns only their own group's rewards. `LEADERBOARD` rewards apply to the whole program and cannot be in a group. An ID that is not a group in this program returns `400`.",
              },
              isVisible: { type: "boolean" },
              isUnlimited: { type: "boolean" },
              referredRewardUpfront: { type: "boolean" },
              limit: { type: "integer", minimum: 0 },
              conversionsRequired: { type: "integer", minimum: 1 },
              numberOfWinners: { type: "integer", minimum: 0 },
              order: { type: "integer" },
              limitDuration: { type: "string", enum: ["IN_TOTAL", "PER_MONTH", "PER_YEAR"] },
              nextMilestonePrefix: { type: ["string", "null"], maxLength: 255 },
              nextMilestoneSuffix: { type: ["string", "null"], maxLength: 255 },
              couponCode: { type: ["string", "null"], maxLength: 100 },
              referralCouponCode: { type: ["string", "null"], maxLength: 100 },
              metadata: { type: "object", additionalProperties: true, description: REWARD_METADATA_DESCRIPTION },
              commissionStructure: commissionStructureJsonSchema,
              value: {
                type: ["object", "null"],
                description:
                  "Tax valuation for the reward (the referrer's side of a double-sided reward). `fairMarketValueUSD` is the manual fair-market value in USD (major units). `taxCharacter` is the reason the recipient earns the reward. For configurable non-commission rewards, `null` inherits the program's confirmed treatment. Commission rewards always use `NONEMPLOYEE_SERVICES`.",
                properties: {
                  fairMarketValueUSD: { type: ["number", "null"], minimum: 0 },
                  taxCharacter: {
                    type: ["string", "null"],
                    enum: [
                      "NONEMPLOYEE_SERVICES",
                      "PRIZE_OR_AWARD",
                      "PURCHASE_REBATE",
                      "OTHER_INCOME",
                      "REVIEW_REQUIRED",
                      null,
                    ],
                  },
                },
                additionalProperties: false,
              },
              referredValue: {
                type: ["object", "null"],
                description:
                  "Tax valuation for the referred friend's side of a double-sided reward. `taxCharacter` is the reason the recipient earns the reward. For configurable non-commission rewards, `null` inherits the program's confirmed treatment. Commission rewards have no referred-friend side, so GrowSurf clears these settings. Use `PURCHASE_REBATE` only when that is the correct tax character.",
                properties: {
                  fairMarketValueUSD: { type: ["number", "null"], minimum: 0 },
                  taxCharacter: {
                    type: ["string", "null"],
                    enum: [
                      "NONEMPLOYEE_SERVICES",
                      "PRIZE_OR_AWARD",
                      "PURCHASE_REBATE",
                      "OTHER_INCOME",
                      "REVIEW_REQUIRED",
                      null,
                    ],
                  },
                },
                additionalProperties: false,
              },
            },
            required: ["type"],
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_update_campaign_reward",
          description:
            "Update an existing campaign reward (reward config) on your GrowSurf program. `campaignRewardId` is the reward key (e.g. crew_...). The reward `type` is immutable. On a `DOUBLE_SIDED` reward, `description` is what the referrer gets and `referralDescription` is what the referred friend gets; change each side in its own field. A concurrent edit can return `409`; reload the program before retrying. Targets `campaignId` if you pass it, otherwise GROWSURF_CAMPAIGN_ID.",
          inputSchema: {
            type: "object",
            properties: {
              campaignRewardId: { type: "string" },
              title: { type: "string", maxLength: 100 },
              description: { type: "string", maxLength: 255, description: REWARD_DESCRIPTION_DESCRIPTION },
              event: {
                type: "string",
                enum: ["LEAD", "CONVERSION"],
                description:
                  "The referral event that earns this Campaign Reward. Use `LEAD` for a referred signup or `CONVERSION` for a qualifying action. A `LEAD` reward requires a later custom conversion trigger. Referral reward types only.",
              },
              referralDescription: { type: ["string", "null"], maxLength: 255, description: REWARD_REFERRAL_DESCRIPTION_DESCRIPTION },
              imageUrl: { type: ["string", "null"] },
              imageIconKey: {
                type: ["string", "null"],
                enum: [...REWARD_IMAGE_ICON_KEYS, null],
                description:
                  "The starter icon shown for the reward, or `null` when `imageUrl` is your own image. Participant pages draw this icon in your program's accent color. Also set `imageUrl` to the icon's image so the iOS and Android SDKs can show it. Sending `imageUrl` without `imageIconKey` clears it.",
              },
              groupId: {
                type: ["string", "null"],
                description:
                  "The group this reward belongs to (`grp_…`), or `null` for Default. A participant earns only their own group's rewards. `LEADERBOARD` rewards apply to the whole program and cannot be in a group. An ID that is not a group in this program returns `400`.",
              },
              isVisible: { type: "boolean" },
              isUnlimited: { type: "boolean" },
              referredRewardUpfront: { type: "boolean" },
              limit: { type: "integer", minimum: 0 },
              conversionsRequired: { type: "integer", minimum: 1 },
              numberOfWinners: { type: "integer", minimum: 0 },
              order: { type: "integer" },
              limitDuration: { type: "string", enum: ["IN_TOTAL", "PER_MONTH", "PER_YEAR"] },
              nextMilestonePrefix: { type: ["string", "null"], maxLength: 255 },
              nextMilestoneSuffix: { type: ["string", "null"], maxLength: 255 },
              couponCode: { type: ["string", "null"], maxLength: 100 },
              referralCouponCode: { type: ["string", "null"], maxLength: 100 },
              metadata: { type: "object", additionalProperties: true, description: REWARD_METADATA_DESCRIPTION },
              commissionStructure: commissionStructureJsonSchema,
              value: {
                type: ["object", "null"],
                description:
                  "Tax valuation for the reward (the referrer's side of a double-sided reward). `fairMarketValueUSD` is the manual fair-market value in USD (major units). `taxCharacter` is the reason the recipient earns the reward. For configurable non-commission rewards, `null` inherits the program's confirmed treatment. Commission rewards always use `NONEMPLOYEE_SERVICES`.",
                properties: {
                  fairMarketValueUSD: { type: ["number", "null"], minimum: 0 },
                  taxCharacter: {
                    type: ["string", "null"],
                    enum: [
                      "NONEMPLOYEE_SERVICES",
                      "PRIZE_OR_AWARD",
                      "PURCHASE_REBATE",
                      "OTHER_INCOME",
                      "REVIEW_REQUIRED",
                      null,
                    ],
                  },
                },
                additionalProperties: false,
              },
              referredValue: {
                type: ["object", "null"],
                description:
                  "Tax valuation for the referred friend's side of a double-sided reward. `taxCharacter` is the reason the recipient earns the reward. For configurable non-commission rewards, `null` inherits the program's confirmed treatment. Commission rewards have no referred-friend side, so GrowSurf clears these settings. Use `PURCHASE_REBATE` only when that is the correct tax character.",
                properties: {
                  fairMarketValueUSD: { type: ["number", "null"], minimum: 0 },
                  taxCharacter: {
                    type: ["string", "null"],
                    enum: [
                      "NONEMPLOYEE_SERVICES",
                      "PRIZE_OR_AWARD",
                      "PURCHASE_REBATE",
                      "OTHER_INCOME",
                      "REVIEW_REQUIRED",
                      null,
                    ],
                  },
                },
                additionalProperties: false,
              },
            },
            required: ["campaignRewardId"],
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_delete_campaign_reward",
          description:
            "Delete a campaign reward (reward config) from your GrowSurf program. The reward is deactivated, removed from the program's reward set, and any connected upfront-discount coupons are cleaned up. `campaignRewardId` is the reward key. Returns { id, success }. Targets `campaignId` if you pass it, otherwise GROWSURF_CAMPAIGN_ID.",
          inputSchema: {
            type: "object",
            properties: {
              campaignRewardId: { type: "string" },
            },
            required: ["campaignRewardId"],
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_list_campaign_groups",
          description:
            "List your GrowSurf program's groups in display order. Groups give some participants a different reward list. Each participant is in one group, and `groupId: null` is Default, which holds the program's standard rewards and is not in this list. A group's rewards replace Default's whole reward list for its members' new referrals. Leaderboard rewards stay program-wide. Targets `campaignId` if you pass it, otherwise GROWSURF_CAMPAIGN_ID.",
          inputSchema: { type: "object", properties: {}, additionalProperties: false },
        },
        {
          name: "growsurf_create_campaign_group",
          description:
            "Create an empty group on your GrowSurf program. Add Campaign Rewards with this group's `groupId` before adding participants or rules. Omit `rules` or send an empty array; nonempty rules return `400`. Use `growsurf_update_campaign_group` to add rules after configuring rewards. Group names must be unique, ignoring case; Default is reserved. Targets `campaignId` if you pass it, otherwise GROWSURF_CAMPAIGN_ID.",
          inputSchema: {
            type: "object",
            properties: {
              name: { type: "string", minLength: 1, maxLength: 100, description: "The group name (internal only, never shown to participants)." },
              rules: {
                type: "array",
                maxItems: 0,
                description: "Omit this field or send an empty array. Add rules with `growsurf_update_campaign_group` after configuring at least one reward.",
                items: {
                  type: "object",
                  properties: {
                    type: {
                      type: "string",
                      enum: ["PARTICIPANT", "EMAIL", "DOMAIN"],
                      description:
                        "`PARTICIPANT` — an existing participant ID; the participant moves in now. `EMAIL` — an exact email address. `DOMAIN` — a company domain such as `hooli.com`, which also matches its subdomains. Email and domain rules place new signups and affiliate approvals.",
                    },
                    value: { type: "string", minLength: 1, maxLength: 254, description: "The participant ID, email address, or domain." },
                  },
                  required: ["type", "value"],
                  additionalProperties: false,
                },
              },
            },
            required: ["name"],
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_update_campaign_group",
          description:
            "Rename, reorder, or change the rules of a group on your GrowSurf program. Sending `rules` replaces the whole list. An added `PARTICIPANT` rule moves that participant in now; a removed one moves them back to Default if they are still in this group. Email and domain rule changes move no one. To change the group's rewards, use `growsurf_update_campaign_reward`. Group names must be unique in the program (case is ignored), and \"Default\" is reserved. Targets `campaignId` if you pass it, otherwise GROWSURF_CAMPAIGN_ID.",
          inputSchema: {
            type: "object",
            properties: {
              groupId: { type: "string", description: "The group ID (`grp_…`)." },
              name: { type: "string", minLength: 1, maxLength: 100, description: "The group name (internal only, never shown to participants)." },
              order: { type: "integer", minimum: 0, description: "The group's position in the program's group list." },
              rules: {
                type: "array",
                maxItems: 500,
                items: {
                  type: "object",
                  properties: {
                    type: {
                      type: "string",
                      enum: ["PARTICIPANT", "EMAIL", "DOMAIN"],
                      description:
                        "`PARTICIPANT` — an existing participant ID; the participant moves in now. `EMAIL` — an exact email address. `DOMAIN` — a company domain such as `hooli.com`, which also matches its subdomains. Email and domain rules place new signups and affiliate approvals.",
                    },
                    value: { type: "string", minLength: 1, maxLength: 254, description: "The participant ID, email address, or domain." },
                  },
                  required: ["type", "value"],
                  additionalProperties: false,
                },
                description: "Replaces the group's whole rule list. Up to 500.",
              },
            },
            required: ["groupId"],
            // `groupId` addresses the group; one real field has to change too.
            anyOf: [
              { required: ["name"] },
              { required: ["order"] },
              { required: ["rules"] },
            ],
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_delete_campaign_group",
          description:
            "Delete a group from your GrowSurf program. Its members move to Default, and its Campaign Rewards are removed from the program. Rewards already earned keep their amounts and can still be sent. Returns { id, success, movedToDefault }. Targets `campaignId` if you pass it, otherwise GROWSURF_CAMPAIGN_ID.",
          inputSchema: {
            type: "object",
            properties: {
              groupId: { type: "string", description: "The group ID (`grp_…`)." },
            },
            required: ["groupId"],
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_list_program_resources",
          description:
            "List the participant resources configured for your GrowSurf program, including drafts. Results stay in display order. Targets `campaignId` if you pass it, otherwise GROWSURF_CAMPAIGN_ID.",
          inputSchema: { type: "object", properties: {}, additionalProperties: false },
        },
        {
          name: "growsurf_prepare_program_resource_file",
          description:
            "Prepare a local file for a `FILE` Program Resource. Accepts a safe file name, matching supported MIME type, and padded base64 bytes, up to 10 MB. GrowSurf requests a one-time ticket and uploads only to the secure HTTPS destination selected by GrowSurf. Returns the original `uploadTicket` and `uploadResult` required for file resource creation or replacement. Altered upload results are not valid. The tool does not accept upload URLs or credentials and never retries an ambiguous upload. Requires `GROWSURF_UPLOAD_ALLOWED_ORIGINS` on the server; without it, only `LINK` and `TEXT` resources are available. Targets `campaignId` if supplied, otherwise `GROWSURF_CAMPAIGN_ID`.",
          inputSchema: {
            type: "object",
            properties: {
              fileName: {
                type: "string",
                minLength: 1,
                maxLength: PROGRAM_RESOURCE_MAX_FILE_NAME_LENGTH,
                description: "A safe base name with an allowed extension: jpg/jpeg/png/gif/webp/pdf/csv/zip/doc/docx/xls/xlsx/ppt/pptx.",
              },
              mimeType: {
                type: "string",
                enum: [...new Set(Object.values(PROGRAM_RESOURCE_MIME_BY_EXTENSION).flat())],
                description: "The supported MIME type matching fileName's extension.",
              },
              fileBase64: {
                type: "string",
                minLength: 4,
                maxLength: PROGRAM_RESOURCE_MAX_BASE64_LENGTH,
                description: "Canonical padded base64 file bytes only. Do not include a data-URL prefix or whitespace.",
              },
            },
            required: ["fileName", "mimeType", "fileBase64"],
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_create_program_resource",
          description:
            "Create a `FILE`, `LINK`, or `TEXT` resource for participants. `LINK` requires an HTTPS `url`. `TEXT` requires plain `text`. A `FILE` up to 10 MB requires a one-time `uploadTicket` and the unmodified `uploadResult` from GrowSurf's secure upload flow. New resources default to draft unless `isPublished` is set. API reference: https://growsurf.com/openapi.json. Targets `campaignId` if supplied, otherwise `GROWSURF_CAMPAIGN_ID`.",
          inputSchema: {
            type: "object",
            properties: {
              type: { type: "string", enum: ["FILE", "LINK", "TEXT"] },
              title: { type: "string", minLength: 1, maxLength: 120 },
              description: { type: ["string", "null"], maxLength: 500 },
              category: { type: ["string", "null"], maxLength: 60 },
              isPublished: { type: "boolean" },
              uploadTicket: {
                type: "string",
                minLength: 20,
                description: "The one-time upload ticket. Used only with `FILE`.",
              },
              uploadResult: {
                type: "object",
                description: "The unmodified result returned by the secure upload flow. Used only with `FILE`.",
                properties: {
                  asset_id: { type: "string" },
                  public_id: { type: "string" },
                  version: { type: "integer", minimum: 1 },
                  signature: { type: "string" },
                  resource_type: { type: "string", enum: ["image", "raw"] },
                  type: { type: "string", const: "authenticated" },
                  bytes: { type: "integer", minimum: 1, maximum: 10 * 1024 * 1024 },
                  secure_url: { type: "string", pattern: "^https://" },
                  format: { type: "string" },
                },
                required: ["public_id", "version", "signature", "resource_type", "type", "bytes", "secure_url"],
                additionalProperties: true,
              },
              url: { type: "string", maxLength: 2048, pattern: "^https://", description: "Used only with `LINK`." },
              text: { type: "string", minLength: 1, maxLength: 5000, description: "Used only with `TEXT`." },
            },
            required: ["type", "title"],
            allOf: [
              {
                if: { properties: { type: { const: "FILE" } } },
                then: {
                  required: ["uploadTicket", "uploadResult"],
                  not: { anyOf: [{ required: ["url"] }, { required: ["text"] }] },
                },
              },
              {
                if: { properties: { type: { const: "LINK" } } },
                then: {
                  required: ["url"],
                  not: {
                    anyOf: [
                      { required: ["text"] },
                      { required: ["uploadTicket"] },
                      { required: ["uploadResult"] },
                    ],
                  },
                },
              },
              {
                if: { properties: { type: { const: "TEXT" } } },
                then: {
                  required: ["text"],
                  not: {
                    anyOf: [
                      { required: ["url"] },
                      { required: ["uploadTicket"] },
                      { required: ["uploadResult"] },
                    ],
                  },
                },
              },
            ],
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_update_program_resource",
          description:
            "Update at least one participant resource field, or move it to a zero-based `position`. Only supplied fields change. A replacement `FILE` requires a one-time `uploadTicket` and the unmodified `uploadResult` from GrowSurf's secure upload flow. API reference: https://growsurf.com/openapi.json. Targets `campaignId` if supplied, otherwise `GROWSURF_CAMPAIGN_ID`.",
          inputSchema: {
            type: "object",
            minProperties: 2,
            properties: {
              resourceId: { type: "string" },
              type: { type: "string", enum: ["FILE", "LINK", "TEXT"] },
              title: { type: "string", minLength: 1, maxLength: 120 },
              description: { type: ["string", "null"], maxLength: 500 },
              category: { type: ["string", "null"], maxLength: 60 },
              isPublished: { type: "boolean" },
              position: { type: "integer", minimum: 0, maximum: 99 },
              uploadTicket: { type: "string", minLength: 20, description: "The one-time upload ticket for a replacement `FILE`." },
              uploadResult: {
                type: "object",
                description: "The unmodified result returned by the secure upload flow for a replacement `FILE`.",
                properties: {
                  asset_id: { type: "string" },
                  public_id: { type: "string" },
                  version: { type: "integer", minimum: 1 },
                  signature: { type: "string" },
                  resource_type: { type: "string", enum: ["image", "raw"] },
                  type: { type: "string", const: "authenticated" },
                  bytes: { type: "integer", minimum: 1, maximum: 10 * 1024 * 1024 },
                  secure_url: { type: "string", pattern: "^https://" },
                  format: { type: "string" },
                },
                required: ["public_id", "version", "signature", "resource_type", "type", "bytes", "secure_url"],
                additionalProperties: true,
              },
              url: { type: "string", maxLength: 2048, pattern: "^https://", description: "Used with `LINK`." },
              text: { type: "string", minLength: 1, maxLength: 5000, description: "Used with `TEXT`." },
            },
            required: ["resourceId"],
            anyOf: [
              { required: ["type"] },
              { required: ["title"] },
              { required: ["description"] },
              { required: ["category"] },
              { required: ["isPublished"] },
              { required: ["position"] },
              { required: ["uploadTicket"] },
              { required: ["uploadResult"] },
              { required: ["url"] },
              { required: ["text"] },
            ],
            allOf: [
              { if: { required: ["uploadTicket"] }, then: { required: ["uploadResult"] } },
              { if: { required: ["uploadResult"] }, then: { required: ["uploadTicket"] } },
              {
                not: {
                  anyOf: [
                    { required: ["url", "text"] },
                    { required: ["url", "uploadTicket"] },
                    { required: ["url", "uploadResult"] },
                    { required: ["text", "uploadTicket"] },
                    { required: ["text", "uploadResult"] },
                  ],
                },
              },
              {
                if: { required: ["type"], properties: { type: { const: "FILE" } } },
                then: {
                  required: ["uploadTicket", "uploadResult"],
                  not: { anyOf: [{ required: ["url"] }, { required: ["text"] }] },
                },
              },
              {
                if: { required: ["type"], properties: { type: { const: "LINK" } } },
                then: {
                  required: ["url"],
                  not: {
                    anyOf: [
                      { required: ["text"] },
                      { required: ["uploadTicket"] },
                      { required: ["uploadResult"] },
                    ],
                  },
                },
              },
              {
                if: { required: ["type"], properties: { type: { const: "TEXT" } } },
                then: {
                  required: ["text"],
                  not: {
                    anyOf: [
                      { required: ["url"] },
                      { required: ["uploadTicket"] },
                      { required: ["uploadResult"] },
                    ],
                  },
                },
              },
            ],
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_delete_program_resource",
          description:
            "Delete a participant resource from your GrowSurf program. This does not remove its reusable Media Center asset. Targets `campaignId` if you pass it, otherwise GROWSURF_CAMPAIGN_ID.",
          inputSchema: {
            type: "object",
            properties: { resourceId: { type: "string" } },
            required: ["resourceId"],
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_get_campaign_design",
          description:
            "Fetch the configured design fields for your GrowSurf program, including GrowSurf Window content, colors, sharing sections, participant avatars under `participantAvatarStyle`, Claim Offer fields under `referredExperience.offerPopupFields`, the Terms page, FAQ page, and How it works text under `landingPages.content`, the website widget under `widget`, the participant Traffic report under `trafficInsights` (it starts on for new affiliate programs and hidden for referral programs, and every setting is returned with its default copy), participant sign-in copy under `login`, payout-destination confirmation page copy under `payoutDestinationConfirmation`, country-name overrides under `countryLabels`, and the participant Settings panel under `participantSettings` (its `languageSectionTitle` and `languageSectionInstructionsText` label the language picker shown when the program has more than one language). `participantAvatarStyle` is `CHARACTERS`, `INITIALS`, `ANIMALS`, or `GRADIENT`; missing or unknown values mean `INITIALS`. `visualStyle` is the program Style (`GLOW`, `CLEAN`, `FLAT`, `ROUND`, `TINT`, or `GLASS`) and is omitted when the program has no saved Style. The confirmation section is omitted when no confirmation fields are stored. Stored `null` fields are returned as `null`; omitted and `null` fields use localized defaults. Targets `campaignId` if you pass it, otherwise GROWSURF_CAMPAIGN_ID.",
          inputSchema: { type: "object", properties: {}, additionalProperties: false },
        },
        {
          name: "growsurf_update_campaign_design",
          description:
            "Update the design configuration for your GrowSurf program, including participant avatars under `participantAvatarStyle`, Claim Offer fields under `referredExperience.offerPopupFields` and the side content of its GrowSurf page (`referredExperience.offerPageDescription` HTML, up to 5 `offerPageSteps` of `{ text, iconKey }`, and up to 3 `offerPageLinks` of `{ text, url }` where an empty `url` links to the Share URL), the website widget under `widget` (button or card, placement, timing, and visible pages), the participant Traffic report under `trafficInsights`, participant sign-in copy under `login`, payout-destination confirmation page copy under `payoutDestinationConfirmation`, and the participant Settings panel under `participantSettings`, such as the language picker's `languageSectionTitle` (up to 100 characters) and `languageSectionInstructionsText` (up to 255 characters). `trafficInsights.isPublicDisplayed` controls visibility; its labels cannot be blank. `participantAvatarStyle` accepts `CHARACTERS`, `INITIALS`, `ANIMALS`, or `GRADIENT`. `visualStyle` accepts `GLOW`, `CLEAN`, `FLAT`, `ROUND`, `TINT`, or `GLASS`; it sets corners, shadows, button shape and background on program pages and the GrowSurf Window. Changing it also fills `theme.buttons.borderRadius` and the `theme.globalBoxShadow` fields unless the same request sets them. Text fields use the same character limits as the dashboard Program Editor. Text the Program Editor requires, such as Window labels, button text, and status names, cannot be set to `null`, empty, or only spaces. Only supplied `fields` change; omitted fields retain their existing content and arrays replace wholesale. One call can change many fields, so send related changes together instead of one field per call. Read `growsurf_get_campaign_design` first and use its field names and allowed values exactly, at the same nested path. The Terms page, FAQ page, and How it works text sit under `landingPages.content`: send `fields.landingPages.content.terms` (HTML), `fields.landingPages.content.termsTitle`, and `fields.landingPages.content.termsLinkText`, never a top-level `content`. An invalid field returns an error that names the field. When only its parent sections are missing, the error suggests the full path, unless many fields share that name. After a design change is saved, call `growsurf_capture_referral_flow_screenshots` for short-lived preview screenshots of the referrer and referred-friend experiences. They show the saved program, not the customer's site. Image, icon, and link fields must be hosted `http(s)` URLs, not `data:` URIs. Targets `campaignId` if supplied, otherwise `GROWSURF_CAMPAIGN_ID`.",
          inputSchema: {
            type: "object",
            properties: {
              fields: {
                type: "object",
                additionalProperties: true,
                properties: {
                  referredExperience: {
                    type: "object",
                    additionalProperties: true,
                    properties: {
                      offerPopupFields: {
                        ...CLAIM_OFFER_FIELDS,
                        uniqueItems: true,
                        contains: { type: "object", required: ["key"], properties: { key: { const: "email" } } },
                        maxContains: 1,
                        allOf: [
                          { contains: { properties: { key: { const: "firstName" } } }, minContains: 0, maxContains: 1 },
                          { contains: { properties: { key: { const: "lastName" } } }, minContains: 0, maxContains: 1 },
                          {
                            contains: { properties: { key: { not: { enum: ["email", "firstName", "lastName"] } } } },
                            minContains: 0,
                            maxContains: 50,
                          },
                        ],
                        items: {
                          ...CLAIM_OFFER_FIELDS.items,
                          required: ["key", "type", "label", "isRequired"],
                          additionalProperties: false,
                          allOf: [
                            {
                              if: { properties: { key: { enum: ["email", "firstName", "lastName"] } } },
                              then: { properties: { type: { const: "text" } }, not: { required: ["title"] } },
                            },
                            {
                              if: { properties: { key: { const: "email" } } },
                              then: { properties: { isRequired: { const: true } }, not: { required: ["placeholder"] } },
                            },
                            {
                              if: { properties: { type: { enum: ["dropdown", "radio"] } } },
                              then: { required: ["options"] },
                              else: { not: { required: ["options"] } },
                            },
                            {
                              if: { properties: { type: { enum: ["radio", "checkbox"] } } },
                              then: { not: { required: ["placeholder"] } },
                            },
                          ],
                        },
                      },
                    },
                  },
                },
              },
            },
            required: ["fields"],
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_get_campaign_emails",
          description:
            "Fetch the Emails tab configuration for your GrowSurf program, including participant email templates, settings, and read-only fields. `settings.sender.fromEmail` is read-only and can be changed in the dashboard after domain verification. When updating, omit unchanged sender fields; `fromName` and `replyToEmail` cannot be cleared with `null`. Targets `campaignId` if supplied, otherwise `GROWSURF_CAMPAIGN_ID`.",
          inputSchema: { type: "object", properties: {}, additionalProperties: false },
        },
        {
          name: "growsurf_update_campaign_emails",
          description:
            "Update writable Emails tab fields for your GrowSurf program under `fields`, in their existing nested shape. `settings.sender.fromEmail` is read-only; sender address changes require domain verification in the dashboard. `settings.sender.fromName` and `settings.sender.replyToEmail` accept non-empty strings, not `null`. Omit either field to keep its current value, including an unset value returned by a read. The `invite` and transactional email `isEnabled` toggles are read-only. An email `subject` cannot be empty. Email bodies require their template links and footer tokens. When `settings.design.layoutMode` is `INLINE`, each body must include `{{emailFooter}}`; `{{emailHeader}}` is optional. `layoutMode` is read-only. Omitted fields retain their existing content; arrays replace wholesale. One call can change many fields, so send related changes together instead of one field per call. Read `growsurf_get_campaign_emails` first and use its field names and allowed values exactly. An invalid field returns an error that names the field. Targets `campaignId` if supplied, otherwise `GROWSURF_CAMPAIGN_ID`.",
          inputSchema: {
            type: "object",
            properties: {
              fields: {
                type: "object",
                properties: {
                  settings: {
                    type: "object",
                    properties: {
                      sender: {
                        type: "object",
                        description: "Patch `fromName` or `replyToEmail`. Change the read-only `fromEmail` in the dashboard after domain verification.",
                        properties: {
                          fromName: { type: "string", description: "Sender name, up to 100 characters. Must not be blank or an email address. Omit to keep the current value; `null` cannot clear it." },
                          replyToEmail: { type: "string", description: "Valid reply-to email address, up to 100 characters. Omit to keep the current value; `null` cannot clear it." },
                        },
                        // Reject the known read-only field instead of silently discarding it or
                        // sending a doomed partial update. Other config validation stays with REST.
                        not: { required: ["fromEmail"] },
                        additionalProperties: true,
                      },
                    },
                    additionalProperties: true,
                  },
                },
                additionalProperties: true,
              },
            },
            required: ["fields"],
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_get_campaign_options",
          description:
            "Fetch the Options tab configuration for your GrowSurf program (referral triggers, anti-fraud lists and toggles, US state restrictions under `compliance`, affiliate enrollment and application review, notifications, the program's languages under `languages`, and other behavior options). `languages.baseLanguageTranslation` is read-only: it counts Program Editor text that is not in a non-English base language yet, which the customer can translate from Options > Languages in the dashboard. Returns the full object with every field and its current value, the same shape you send back on update. `autoFulfillRewards: false` permits manual fulfillment and does not prove that any reward went undelivered. Targets `campaignId` if you pass it, otherwise GROWSURF_CAMPAIGN_ID.",
          inputSchema: { type: "object", properties: {}, additionalProperties: false },
        },
        {
          name: "growsurf_update_campaign_options",
          description:
            "Update the Options tab configuration for your GrowSurf program under `fields`, in its existing nested shape. Only supplied fields change; omitted fields retain their existing values and arrays replace wholesale. `languages.additionalLanguages` takes the full list of extra languages; send `[]` to turn them off. The base language is dropped from that list and duplicates collapse. `languages.showFlags` shows or hides the flag next to each language name. `languages.flagCountries` picks the flag for a language that offers more than one, such as `{ \"en\": \"GB\" }`; `null` restores the default flag. Turning on `languages.additionalLanguages` returns `403` if your account does not include additional languages. While any are on, every `languages` change, including turning them off, returns the same `403`. Translations are managed in the GrowSurf dashboard, not through this tool. The response's read-only `languages.baseLanguageTranslation` counts Program Editor text that is not in a non-English base language yet (`untranslated` of `total`; `null` for `en`, or when the account does not include additional languages). When `untranslated` is above `0` a few minutes after a `baseLanguage` change, tell the customer they can translate that text from Options > Languages in the dashboard. The field is ignored if you send it back. Do not rewrite the text yourself. `notificationEmails.recipients` needs at least one valid email address. A value that is already saved is accepted unchanged, even when it breaks a newer limit. One call can change many fields, so send related changes together instead of one field per call. Read `growsurf_get_campaign_options` first and use its field names and allowed values exactly. An invalid field returns an error that names the field. Targets `campaignId` if supplied, otherwise `GROWSURF_CAMPAIGN_ID`.",
          inputSchema: {
            type: "object",
            properties: {
              fields: { type: "object", additionalProperties: true },
            },
            required: ["fields"],
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_get_campaign_installation",
          description:
            "Fetch the Installation tab configuration for your GrowSurf program (embed/installation and tracking setup). Returns the full object with every field and its current value — the same shape you send back on update. Targets `campaignId` if you pass it, otherwise GROWSURF_CAMPAIGN_ID.",
          inputSchema: { type: "object", properties: {}, additionalProperties: false },
        },
        {
          name: "growsurf_update_campaign_installation",
          description:
            "Update the Installation tab configuration for your GrowSurf program under `fields`. Only supplied fields change; omitted fields retain their existing values and arrays replace wholesale. `allowedUrls` includes permitted browser origins such as `http://localhost:3000`. An origin missing from both `shareUrl` and `allowedUrls` can return `403`. Referral links already shared point at the current `shareUrl`. Replacing an existing Share URL requires the customer's explicit approval and `replaceExistingShareUrl: true`; otherwise the patch is refused. One call can change many fields, so send related changes together instead of one field per call. Read `growsurf_get_campaign_installation` first and use its field names and allowed values exactly. An invalid field returns an error that names the field. Targets `campaignId` if supplied, otherwise `GROWSURF_CAMPAIGN_ID`.",
          inputSchema: {
            type: "object",
            properties: {
              fields: {
                type: "object",
                description:
                  "Installation fields to patch. Common keys include `shareUrl`, `allowedUrls`, `signupEvent`, `referralTrigger`, `signup`, `useGrowSurfHostedLinks`, `mobile`, `offerPageRedirectSeconds`, and `instructionSelections`. Arrays replace wholesale.",
                properties: {
                  shareUrl: {
                    type: "string",
                    description:
                      "The program's Share URL: the landing page referred friends reach after opening a participant's referral link.",
                  },
                  allowedUrls: {
                    type: "array",
                    items: { type: "string" },
                    description:
                      "Every browser origin allowed to use the program, including local and staging origins. Send the full array because arrays replace wholesale. Known shared-platform root domains, such as `github.io`, do not grant access. Add your site's hostname, such as `https://piedpiper.github.io`, or a domain you own. Path-based shared hosts, such as `unbouncepages.com`, require a domain you own. Each new entry must be a full URL that includes its scheme, such as `https://`.",
                  },
                  signup: {
                    type: "object",
                    description:
                      "Custom signup-form settings. `signup.url` is the custom signup form URL, not the program's `shareUrl`.",
                    properties: {
                      isCustomForm: { type: "boolean" },
                      url: {
                        type: ["string", "null"],
                        description:
                          "The custom signup form URL. This is not the program's `shareUrl` (Share URL).",
                      },
                      redirectUrl: { type: ["string", "null"] },
                      trackInputFields: { type: "boolean" },
                      additionalSignupUrls: {
                        type: "array",
                        items: { type: "string", maxLength: 500 },
                        description:
                          "Extra pages where GrowSurf watches signup form fields when `trackInputFields` is on. Each URL must include an `http(s)://` scheme. Sending this array replaces the entire list.",
                      },
                      forms: {
                        type: "array",
                        maxItems: 500,
                        items: { type: "object", additionalProperties: true },
                        description:
                          "Forms GrowSurf listens to when `signupEvent` is `FORM_DETECTION`, in the shape `growsurf_get_campaign_installation` returns. A selected form (`isSelected: true`) must have exactly one field whose `key` is `email`. A form sent back unchanged is not checked again. Sending this array replaces the entire list.",
                      },
                    },
                    additionalProperties: true,
                  },
                  offerPageRedirectSeconds: {
                    type: ["integer", "null"],
                    enum: [5, 10, 15, null],
                    description:
                      "Shows the Claim Offer Popup on a GrowSurf page before a referred friend reaches the customer's site, then redirects after this many seconds. Requires `useGrowSurfHostedLinks: true`. `null` turns the page off. Set the page's side content with `referredExperience.offerPageDescription`, `offerPageSteps`, and `offerPageLinks` through `growsurf_update_campaign_design`.",
                  },
                  instructionSelections: {
                    type: "object",
                    description: "Guide choices. Send only the choices to change.",
                    properties: {
                      webTracking: { type: "string", enum: ["hosted", "website"], description: "Web referral tracking guide shown in step 1. Referral programs only; does not change the referral setup." },
                      platform: { type: "string", enum: ["web", "ios", "android"] },
                      mobileAttributionProvider: { type: "string", enum: ["branch", "appsflyer", "adjust", "singular", "other"] },
                      stepProviders: {
                        type: "object",
                        description: "Selected method for each guide step. Available keys depend on program type.",
                        properties: {
                          step2Signup: { type: "string", enum: ["restApi", "javascript"] },
                          step2Affiliate: { type: "string", enum: ["stripe", "chargebee", "recurly", "restApi"] },
                          step2Referral: {
                            type: "string",
                            enum: ["restApi", "zapier", "stripe", "chargebee", "recurly", "paypal", "hubspot", "highlevel", "salesforce", "klaviyo", "customerio", "baskHealth", "telegra", "mdIntegrations", "lithos", "carevalidate"],
                            description: "`baskHealth`, `telegra`, `mdIntegrations`, `lithos`, and `carevalidate` are available only for programs with the `TELEHEALTH` goal.",
                          },
                          step3Affiliate: { type: "string", enum: ["paypal", "wise"] },
                          step3Referral: {
                            type: "string",
                            enum: ["webhooks", "zapier", "paypal", "tangocard", "tremendous", "stripe", "chargebee", "recurly", "baskHealth"],
                            description: "`baskHealth` is available only for programs with the `TELEHEALTH` goal.",
                          },
                        },
                        additionalProperties: true,
                      },
                    },
                    additionalProperties: true,
                  },
                },
                additionalProperties: true,
              },
              replaceExistingShareUrl: {
                type: "boolean",
                description:
                  "Set this to `true` only after the customer confirms they want a different landing page. Without it, a patch that would replace a Share URL that is already set is refused.",
              },
            },
            required: ["fields"],
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_get_campaign_custom_domain",
          description:
            "Fetch the custom domain that serves your GrowSurf program's landing pages, such as `https://refer.example.com`. Returns `domain` (`null` when none is set), `isVerified`, `verifiedAt`, and `dnsRecord`, the `CNAME` record to add at the DNS provider. This read does not check DNS; use `growsurf_verify_campaign_custom_domain` for a live check. Targets `campaignId` if supplied, otherwise `GROWSURF_CAMPAIGN_ID`.",
          inputSchema: { type: "object", properties: {}, additionalProperties: false },
        },
        {
          name: "growsurf_set_campaign_custom_domain",
          description:
            "Set or replace the custom domain for your GrowSurf program's landing pages. Pass a hostname such as `refer.example.com` in `domain`; `https://` is added if you leave it out. Paths, ports, queries, and `http://` return `400`. Replacing a domain removes the old one right away, and its pages stop loading there, so confirm with the customer before replacing a domain that is already set. Sending the current domain again changes nothing. A domain used by another program returns `409`, and `403` means the account cannot use custom domains yet: a higher plan is needed, or for an affiliate program, a payment method on file. A new domain starts unverified: add the `CNAME` record from the returned `dnsRecord` at the DNS provider (`dnsRecord.name` pointing to `dnsRecord.value`), then call `growsurf_verify_campaign_custom_domain`. Targets `campaignId` if supplied, otherwise `GROWSURF_CAMPAIGN_ID`.",
          inputSchema: {
            type: "object",
            properties: {
              domain: {
                type: "string",
                minLength: 1,
                maxLength: 255,
                description: "The hostname to serve the program's landing pages from, with or without `https://`, such as `refer.example.com`.",
              },
            },
            required: ["domain"],
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_verify_campaign_custom_domain",
          description:
            "Check the program's custom domain DNS now and return the result in `isVerified`. Call it after the `CNAME` record from `dnsRecord` is in place. If the record is wrong or has not propagated yet, `isVerified` stays `false`; try again later. The first time the check passes, GrowSurf sets up the domain's SSL certificate, and pages can take a few minutes to load over `https://` after that. More than one `CNAME` record on the hostname returns `400`. Returns `404` when no custom domain is set. A domain that is already verified is returned as is, without a new check. Targets `campaignId` if supplied, otherwise `GROWSURF_CAMPAIGN_ID`.",
          inputSchema: { type: "object", properties: {}, additionalProperties: false },
        },
        {
          name: "growsurf_remove_campaign_custom_domain",
          description:
            "Remove the custom domain from your GrowSurf program. Its landing pages stop loading on that domain and go back to their GrowSurf URL. Returns `{ domain, success }`. Returns `404` when no custom domain is set. Targets `campaignId` if supplied, otherwise `GROWSURF_CAMPAIGN_ID`.",
          inputSchema: { type: "object", properties: {}, additionalProperties: false },
        },
        {
          name: "growsurf_capture_referral_flow_screenshots",
          description:
            "Capture temporary GrowSurf preview screenshots after a draft program is saved. Returns short-lived URLs for what a participant sees when they share and what a referred friend sees: the program's GrowSurf-hosted pages when it uses them, otherwise the GrowSurf window and the referred-friend experience on a sample page, with an `expiresAt` timestamp in UTC. If a hosted page cannot be loaded, that image shows the sample page instead. The screenshots reflect the saved program at capture time and do not verify installation on the customer's site. A failed inline image alone does not establish that the URL expired. This tool does not accept arbitrary URLs, HTML, JavaScript, or external screenshot targets. Targets `campaignId` if supplied, otherwise `GROWSURF_CAMPAIGN_ID`.",
          inputSchema: { type: "object", properties: {}, additionalProperties: false },
        },
        {
          name: "growsurf_get_team",
          description:
            "Fetch the team bound to the API key or OAuth connection. `verificationStatus` is `VERIFIED` once GrowSurf has verified the team, which is required before a program can email participants. Personal profiles and internal identifiers are not returned. Requires `GROWSURF_API_KEY`; does not require `GROWSURF_CAMPAIGN_ID`.",
          inputSchema: { type: "object", properties: {}, additionalProperties: false },
        },
        {
          name: "growsurf_update_team",
          description:
            "Update the display name of the team bound to the API key or OAuth connection. Personal profiles, billing, and team ownership are not editable here. Requires `GROWSURF_API_KEY`; does not require `GROWSURF_CAMPAIGN_ID`.",
          inputSchema: {
            type: "object",
            properties: {
              name: {
                type: "string",
                minLength: 1,
                maxLength: 255,
                description: "The team's display name.",
              },
            },
            required: ["name"],
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_request_team_verification",
          description:
            "Ask GrowSurf to verify the team bound to the API key or OAuth connection. Verification is required before a program can email participants. Calling this again while a request is pending does not create a duplicate. Returns the team with its updated `verificationStatus`. Requires `GROWSURF_API_KEY`; does not require `GROWSURF_CAMPAIGN_ID`.",
          inputSchema: { type: "object", properties: {}, additionalProperties: false },
        },
        {
          name: "growsurf_resend_team_owner_verification_email",
          description:
            "Resend the email-verification message to the bound team's owner. The response never reveals the owner's email address. A `200` with `status: SENT` is returned only when an email was sent. Returns `400` if the email is already verified and `429` if one was sent too recently. Requires `GROWSURF_API_KEY`; does not require `GROWSURF_CAMPAIGN_ID`.",
          inputSchema: { type: "object", properties: {}, additionalProperties: false },
        },
        {
          name: "growsurf_get_campaign_analytics",
          description:
            "Fetch analytics for your GrowSurf program: participants, referrals, impressions, per-channel shares, and affiliate revenue, commission, and payout metrics when applicable. Pass `interval` (`day`, `week`, or `month`) for a per-period `series`. Pass comma-separated `include` values for `previousPeriod`, `statusCounts`, `rates`, `email`, or `engagement`. `engagement` groups unique active, sharing, repeat, and retained participants by when portal views and share actions occurred. Its `coverageStartAt`, `state`, and `reason` distinguish measured zeroes from partial or unavailable history. Scope the timeframe with `days` (default 365, max 1825) or an explicit `startDate`/`endDate` window. Explicit dates must both be positive Unix timestamps in milliseconds, with `endDate` >= `startDate` and a maximum span of 1825 days. `timezone` and `platform` apply to engagement only. Targets `campaignId` if passed, otherwise `GROWSURF_CAMPAIGN_ID`.",
          inputSchema: {
            type: "object",
            properties: {
              interval: {
                type: "string",
                enum: ["day", "week", "month", "total"],
                description: "day/week/month adds a per-period `series`; total (default) returns totals only.",
              },
              include: {
                type: "string",
                description:
                  "Comma-separated optional data: `previousPeriod`, `statusCounts`, `rates`, `email`, and `engagement`. Combine values when the question needs more than one view.",
              },
              days: { type: "integer", minimum: 1, maximum: 1825 },
              startDate: { type: "integer", minimum: 1, description: "Start of the timeframe, positive Unix timestamp in milliseconds. Supply `endDate` too; the window must span at most 1825 days." },
              endDate: { type: "integer", minimum: 1, description: "End of the timeframe, positive Unix timestamp in milliseconds. Supply `startDate` too; `endDate` must be >= `startDate` and at most 1825 days later." },
              timezone: {
                type: "string",
                description: "IANA timezone for engagement interval and distinct-day calculations. Used with `include=engagement`.",
              },
              platform: {
                type: "string",
                enum: ["ALL", "WEB", "IOS", "ANDROID"],
                description: "Client-platform filter for engagement. Defaults to `ALL`.",
              },
            },
            allOf: [
              { if: { required: ["startDate"] }, then: { required: ["endDate"] } },
              { if: { required: ["endDate"] }, then: { required: ["startDate"] } },
            ],
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_get_campaign_activation_analytics",
          description:
            "Fetch strict activation for eligible participants in one enrollment cohort. Referral programs group by `enrolledAsAdvocateAt`; affiliate programs group by `approvedAsAffiliateAt`. The ordered stages are `ELIGIBLE`, `PORTAL_VIEWED`, `SHARE_ACTION`, `UNIQUE_REFERRAL_VISIT`, `LEAD`, and `CREDITED_REFERRAL`. Each participant gets the selected 7- or 30-day observation window. Omit both cohort bounds for the latest fully matured cohort. Read `coverageStartAt`, `state`, and `reason` before interpreting a null or zero; unavailable history does not mean an action never happened. Targets `campaignId` if passed, otherwise `GROWSURF_CAMPAIGN_ID`.",
          inputSchema: {
            type: "object",
            properties: {
              cohortFrom: {
                type: "integer",
                description: "Inclusive eligibility-cohort start, Unix timestamp in ms. Use with `cohortTo`.",
              },
              cohortTo: {
                type: "integer",
                description: "Exclusive eligibility-cohort end, Unix timestamp in ms. Must be greater than `cohortFrom`.",
              },
              cohortInterval: {
                type: "string",
                enum: ["day", "week", "month"],
                description: "Bucket size for `cohorts`. Defaults to `day`.",
              },
              observationWindowDays: {
                type: "integer",
                enum: [7, 30],
                description: "Days after eligibility in which stages can count. Defaults to `30`.",
              },
              timezone: {
                type: "string",
                description: "IANA timezone used to advance cohort boundaries. Defaults to `UTC`.",
              },
            },
            allOf: [
              { if: { required: ["cohortFrom"] }, then: { required: ["cohortTo"] } },
              { if: { required: ["cohortTo"] }, then: { required: ["cohortFrom"] } },
            ],
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_list_integrations",
          description:
            "List the integrations available to your GrowSurf program, including Stripe, PayPal, Wise, Mailchimp, Slack, Zapier, and Webhooks. Each entry includes `connected` (credentials stored), `enabled` (working), `autoDisabled` (delivery stopped after repeated failures until the user reconnects), and `connectUrl` (dashboard connection link). Integrations that do not apply to the program type are omitted, such as Wise on a referral program. Read-only. Account connection takes place in the GrowSurf dashboard and is not available through the API. Targets `campaignId` if supplied, otherwise `GROWSURF_CAMPAIGN_ID`.",
          inputSchema: { type: "object", properties: {}, additionalProperties: false },
        },
        {
          name: "growsurf_list_campaign_webhooks",
          description: "List your GrowSurf program's webhooks (secrets are never returned). Targets `campaignId` if you pass it, otherwise GROWSURF_CAMPAIGN_ID.",
          inputSchema: { type: "object", properties: {}, additionalProperties: false },
        },
        {
          name: "growsurf_create_campaign_webhook",
          description:
            "Add a webhook to your GrowSurf program. `payloadUrl` is required. `events` is the list of events this webhook is subscribed to. Omit it to subscribe the webhook to every event its program type offers, or send `[]` for none. An event the program type does not offer returns `400`. A program can have up to 5 webhooks, counting the primary webhook, so you can create up to 4. Creating another returns `400`. `secret` is write-only — GrowSurf uses it to sign deliveries (the GrowSurf-Signature HMAC header) and never returns it. A program can have only one saved Bask Health webhook across all `bask.ninja` hosts and paths, including disabled webhooks. A second Bask Health webhook returns `400`. A concurrent change to webhook settings can return `409`; reload the webhooks before retrying. Targets `campaignId` if you pass it, otherwise GROWSURF_CAMPAIGN_ID.",
          inputSchema: {
            type: "object",
            properties: {
              payloadUrl: { type: "string" },
              events: { type: "array", items: { type: "string", enum: WEBHOOK_EVENTS } },
              secret: { type: "string", description: "Write-only. Signs deliveries; never returned." },
              isEnabled: { type: "boolean" },
            },
            required: ["payloadUrl"],
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_update_campaign_webhook",
          description:
            "Update a webhook on your GrowSurf program by id (`webhookId` is `primary` for the program's primary webhook). Only the fields you send are changed. `secret` is write-only and never returned. A program can have only one saved Bask Health webhook across all `bask.ninja` hosts and paths, including disabled webhooks. An update that leaves more than one Bask Health webhook returns `400`. A concurrent change to webhook settings can return `409`; reload the webhooks before retrying. Targets `campaignId` if you pass it, otherwise GROWSURF_CAMPAIGN_ID.",
          inputSchema: {
            type: "object",
            properties: {
              webhookId: { type: "string" },
              payloadUrl: { type: "string" },
              events: {
                type: "array",
                items: { type: "string", enum: WEBHOOK_EVENTS },
                description:
                  "Replacement event list. Events must be ones the program type offers; an event this webhook already has on is also accepted.",
              },
              secret: { type: "string", description: "Write-only." },
              isEnabled: { type: "boolean" },
            },
            required: ["webhookId"],
            // `webhookId` and `campaignId` address the webhook; one real field has to change too.
            anyOf: [
              { required: ["payloadUrl"] },
              { required: ["events"] },
              { required: ["secret"] },
              { required: ["isEnabled"] },
            ],
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_delete_campaign_webhook",
          description:
            "Remove a webhook from your GrowSurf program by id. Returns { id, success }. Targets `campaignId` if you pass it, otherwise GROWSURF_CAMPAIGN_ID.",
          inputSchema: {
            type: "object",
            properties: {
              webhookId: { type: "string" },
            },
            required: ["webhookId"],
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_test_campaign_webhook",
          description:
            "Send a live test event to a webhook on your GrowSurf program using its stored URL and secret. Optionally pass `event` to choose which event type to simulate; when omitted, the webhook's first enabled event is used (returns 400 if the webhook has no enabled events). Returns the mock payload and the receiving endpoint's response. Targets `campaignId` if you pass it, otherwise GROWSURF_CAMPAIGN_ID.",
          inputSchema: {
            type: "object",
            properties: {
              webhookId: { type: "string" },
              event: { type: "string", enum: WEBHOOK_EVENTS },
            },
            required: ["webhookId"],
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_list_participants",
          description:
            "List participants in your GrowSurf program. Unfiltered results are ordered by all-time referral count, highest first. `limit` is 1-100 (default 10). Pass response `nextId` into the next call to continue paging. Pass `metadata` to return only participants whose stored metadata matches every given key and value exactly, for example `{ \"customerId\": \"12345\" }` to look someone up by your own customer ID; filtered results are ordered by participant ID. Results include participant IDs. Targets `campaignId` if you pass it, otherwise GROWSURF_CAMPAIGN_ID.",
          inputSchema: {
            type: "object",
            properties: {
              limit: { type: "integer", minimum: 1, maximum: 100 },
              nextId: {
                type: "string",
                description: "Participant ID returned as `nextId` from the previous page.",
              },
              metadata: {
                type: "object",
                description:
                  "Exact-match filter on participant metadata, up to 3 keys, for example `{ \"customerId\": \"12345\" }`. Values compare as strings.",
                additionalProperties: { type: "string" },
                minProperties: 1,
                maxProperties: 3,
              },
              groupId: {
                type: "string",
                description:
                  "Return only this group's members (`grp_…`). Works alone or with `metadata`. Default has no ID, so it cannot be named here. An ID that is not a group in this program returns `404`.",
              },
            },
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_get_participant",
          description:
            "Fetch a single participant by GrowSurf participant ID or email address. `referralStatus` describes credit to their referrer; `referralCount` counts referrals this participant generated, so zero is consistent with `CREDIT_AWARDED`. In `rewards`, `approved` records approval; `status`, `isFulfilled`, and `fulfilledAt` record fulfillment marking, not confirmation of delivery. When no participant matches, the tool returns an error result, not an empty result. Targets `campaignId` if you pass it, otherwise GROWSURF_CAMPAIGN_ID.",
          inputSchema: {
            type: "object",
            properties: {
              participantId: { type: "string" },
              participantEmail: { type: "string" },
            },
            anyOf: [{ required: ["participantId"] }, { required: ["participantEmail"] }],
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_add_participant",
          description:
            "Add or fetch a participant by email. If the email already exists, the existing participant is returned unchanged. One exception: if that participant claimed an offer in the Claim Offer Popup and the signup is not complete yet, this call completes the signup with the original referrer and saves any non-blank `firstName`, `lastName`, and `metadata` you send. This is trusted direct enrollment and bypasses the public application review flow for affiliates. For affiliate programs, set `isAffiliate` to `true` to enroll a new participant as approved or `false` to create a non-affiliate. If you omit it, a valid `referredBy` creates a referred non-affiliate; without a valid referrer, the new participant is enrolled as approved. A valid `referredBy` can be combined with `isAffiliate: true`. A `409` means the same participant is already being added or cannot join right now, so do not retry in a loop. A `422` means the program's fraud rules blocked the participant. A `409` with `STATE_RESTRICTED` means the program is not available in the person's US state, so the participant is not added. Pass `usState` to check the state. Targets `campaignId` if you pass it, otherwise `GROWSURF_CAMPAIGN_ID`.",
          inputSchema: {
            type: "object",
            properties: {
              email: { type: "string" },
              isAffiliate: {
                type: "boolean",
                description:
                  "Affiliate programs only. Controls affiliate enrollment for a new participant. `true` enrolls the participant with `affiliateStatus: APPROVED`; `false` creates a non-affiliate without `affiliateStatus`. Existing participants are returned unchanged.",
              },
              firstName: { type: "string", maxLength: 255 },
              lastName: { type: "string", maxLength: 255 },
              referredBy: { type: "string", maxLength: 100 },
              referralStatus: { type: "string", enum: ["CREDIT_PENDING", "CREDIT_AWARDED"] },
              referredAt: CREATE_PARTICIPANT_REFERRED_AT_INPUT,
              ipAddress: { type: "string", maxLength: 255 },
              usState: {
                type: ["string", "null"],
                minLength: 2,
                maxLength: 2,
                description: "The person's US state as a two-letter code, such as `FL`. Omit it when unknown.",
              },
              fingerprint: { type: "string", maxLength: 255 },
              mobileInstanceId: CREATE_PARTICIPANT_MOBILE_INSTANCE_ID_INPUT,
              metadata: { type: "object", additionalProperties: true },
              language: CREATE_PARTICIPANT_LANGUAGE_INPUT,
              groupId: CREATE_PARTICIPANT_GROUP_ID_INPUT,
            },
            required: ["email"],
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_update_participant",
          description:
            "Update a participant by GrowSurf participant ID or email. Only the fields you send are changed; read-only fields such as counters, `isAffiliate`, `origin`, and fraud state are rejected with a `400`. In affiliate programs, `affiliateStatus` accepts `APPROVED`, `SUSPENDED`, or `BANNED`; `APPROVED` enrolls the participant, while `SUSPENDED` and `BANNED` require an existing affiliate. Affiliate enrollment cannot be removed through REST. `notes` is freeform internal notes (never shown to participants). Targets `campaignId` if you pass it, otherwise `GROWSURF_CAMPAIGN_ID`.",
          inputSchema: {
            type: "object",
            properties: {
              participantId: { type: "string" },
              participantEmail: { type: "string" },
              affiliateStatus: {
                type: "string",
                enum: ["APPROVED", "SUSPENDED", "BANNED"],
                description:
                  "Affiliate programs only. Sets the affiliate status. `APPROVED` also enrolls a participant who is not yet an affiliate. `SUSPENDED` and `BANNED` are rejected for non-affiliates.",
              },
              referredBy: { type: "string", maxLength: 100 },
              email: { type: "string", description: "Change the participant's email address." },
              firstName: { type: "string", maxLength: 255 },
              lastName: { type: "string", maxLength: 255 },
              metadata: { type: "object", additionalProperties: true },
              referralStatus: { type: "string", enum: ["CREDIT_PENDING", "CREDIT_AWARDED", "CREDIT_EXPIRED"] },
              vanityKeys: {
                type: "array",
                maxItems: 5,
                items: { type: "string", minLength: 1, maxLength: 20, pattern: "^[A-Za-z0-9_-]+$" },
              },
              unsubscribed: { type: "boolean" },
              notes: {
                type: "string",
                maxLength: 500,
                description: "Freeform internal notes (internal only, never exposed to participants).",
              },
              language: {
                type: ["string", "null"],
                description: `The language of the participant's portal and program emails. Must be one of the program's languages (\`languages\` in \`growsurf_get_campaign_options\`); any other code returns a \`400\`. Send \`null\` or the program's base language to clear it, so the participant follows the base language. ${PROGRAM_LANGUAGE_CODES_TEXT}`,
              },
              groupId: {
                type: ["string", "null"],
                description:
                  "Moves the participant to this group (`grp_…`), or to Default with `null`. This is a manual placement, so the groups' email and domain rules do not override it later. The move applies to new referrals only; rewards already earned keep their amounts. An ID that is not a group in this program returns `400`.",
              },
            },
            anyOf: [{ required: ["participantId"] }, { required: ["participantEmail"] }],
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_bulk_delete_participants",
          description:
            "Bulk delete participants from your GrowSurf program in one request. DESTRUCTIVE: deletion is permanent and cannot be undone. Successful rows lose participant access immediately; related record cleanup completes automatically, subject to required financial record retention. Each entry in `participants` is a GrowSurf participant ID or an email address (mixed lists are allowed), up to 200 entries per request — chunk larger lists across multiple calls. Returns a `summary` (total, deletedCount, notFoundCount, duplicateCount, errorCount) plus per-row `results` in request order, each with `status` DELETED, NOT_FOUND, DUPLICATE (resolves to the same participant as an earlier entry), or ERROR — both `200` and `202` responses can include NOT_FOUND or ERROR rows, and the summary reports these outcomes. A `202` response includes `analyticsErasure` when analytics erasure is pending. `DELETED` means participant access was removed; reports can retain the participant until cleanup completes. Do not repeat successful rows to finish cleanup. Targets `campaignId` if you pass it, otherwise GROWSURF_CAMPAIGN_ID.",
          inputSchema: {
            type: "object",
            properties: {
              participants: {
                type: "array",
                minItems: 1,
                maxItems: 200,
                items: {
                  type: "string",
                  minLength: 1,
                  description: "A GrowSurf participant ID or an email address identifying one participant to delete.",
                },
                description:
                  "GrowSurf participant IDs and/or email addresses to delete (1-200 entries; mixed lists allowed).",
              },
            },
            required: ["participants"],
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_bulk_move_participants",
          description:
            "Move participants in your GrowSurf program to a group, or to Default with `groupId: null`. Each entry in `participants` is a GrowSurf participant ID or an email address (mixed lists are allowed), up to 200 entries per request. All found participants move together: if the move fails, no one moves. A move is a manual placement, so the groups' email and domain rules do not override it later. A move applies to new referrals only; rewards already earned keep their amounts. Returns a `summary` (total, groupId, movedCount, notFoundCount, duplicateCount, errorCount) plus per-row `results` in request order, each with `status` MOVED, NOT_FOUND, DUPLICATE, or ERROR. Targets `campaignId` if you pass it, otherwise GROWSURF_CAMPAIGN_ID.",
          inputSchema: {
            type: "object",
            properties: {
              participants: {
                type: "array",
                minItems: 1,
                maxItems: 200,
                items: { type: "string", minLength: 1, description: "A GrowSurf participant ID or an email address." },
                description: "GrowSurf participant IDs and/or email addresses to move (1-200 entries; mixed lists allowed).",
              },
              groupId: {
                type: ["string", "null"],
                description: "The group to move them to (`grp_…`), or `null` for Default. Required.",
              },
            },
            required: ["participants", "groupId"],
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_email_participant",
          description:
            "Send an email to a participant (by GrowSurf participant ID or email). Provide EITHER `emailType` to trigger one of the program's configured email templates, OR `subject` + `body` for a free-form email (optionally `preheader`). For programs with `settings.design.layoutMode` set to `INLINE`, `body` must include `{{emailFooter}}`; `{{emailHeader}}` is optional. Free-form emails are sent with the same compliance handling (company name, postal address, and an unsubscribe link are added automatically, and unsubscribed participants are suppressed). Sending requires the team to be verified by GrowSurf and a verified custom email domain on the program (set up in *Program Editor > 3. Emails > Email Settings*). Returns 400 until one is verified. Returns `400` while the program's emails are paused because too many emails bounced or were marked as spam. Goal, winner, commission, and payout emails still send. Resume emails in *Program Editor > 3. Emails*. The email is accepted for delivery. Targets `campaignId` if you pass it, otherwise GROWSURF_CAMPAIGN_ID.",
          inputSchema: {
            type: "object",
            properties: {
              participantId: { type: "string" },
              participantEmail: { type: "string" },
              emailType: {
                type: "string",
                description: "The program email template to trigger. Send the camelCase key; the available types depend on the program type. The template's `isEnabled` setting controls automatic sends only, so this tool can trigger any sendable template. System and transactional types (login link, payout destination confirmation, tax notifications), the invite email, and the follow-up reminder cannot be sent. `welcomeNonReferred` can only be sent to advocates or approved, enrolled affiliates in a program that has not ended. Referral programs: `welcomeNonReferred`, `referralLinkViewedFirstTime`, `referralLinkUsed`, `referredSignup`, `welcomeReferred`, `offerClaimed`, `goalAchieved`, `campaignEndedWinners`, `campaignEndedNonWinners`, `progressUpdateMonthly`. Affiliate programs: `welcomeNonReferred`, `referralLinkViewedFirstTime`, `referredSignup`, `offerClaimed`, `commissionGenerated`, `commissionAdjusted`, `payoutPending`, `payoutSentSuccess`, `progressUpdateMonthly`.",
              },
              subject: { type: "string", maxLength: 255, description: "Free-form subject. Supports dynamic text (`{{...}}` tokens), the same as the body." },
              body: { type: "string", description: "Free-form HTML body. You can personalize it with dynamic text, inserting `{{...}}` tokens like `{{firstName}}` or `{{shareUrl}}`. See [Guide to using dynamic text in GrowSurf emails](https://support.growsurf.com/article/213-guide-to-using-dynamic-text-in-growsurf-emails)." },
              preheader: { type: "string" },
            },
            allOf: [
              PARTICIPANT_IDENTIFIER_JSON_REQUIREMENT,
              {
                oneOf: [
                  {
                    required: ["emailType"],
                    not: {
                      anyOf: [{ required: ["subject"] }, { required: ["body"] }],
                    },
                  },
                  {
                    required: ["subject", "body"],
                    not: { required: ["emailType"] },
                  },
                ],
              },
            ],
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_get_participant_analytics",
          description:
            "Fetch analytics for one participant by GrowSurf participant ID or email. The base response includes all-time engagement, rank, share, and applicable affiliate revenue, commission, and payout metrics. Add `activation` to `include` for the program-specific eligibility anchor and covered first milestones, including `firstPortalViewedAt` and `firstShareChannel`. A null milestone with a partial or unavailable `state` is unknown, not proof that the action never happened. Request both `activation` and `series` for covered `portalViews` and `shareActions` buckets. Filter optional series and email data with `days` (up to 1825) or both `startDate` and `endDate` as positive Unix timestamps in milliseconds. `endDate` must be at or after `startDate`, and the range can span at most 1825 days. These date parameters do not filter the base response or activation milestones. Targets `campaignId` if passed, otherwise `GROWSURF_CAMPAIGN_ID`.",
          inputSchema: {
            type: "object",
            properties: {
              participantId: { type: "string" },
              participantEmail: { type: "string" },
              include: {
                type: "string",
                description: "Comma-separated optional data. Current values are `series`, `email`, and `activation`; the API returns `400` for unknown values.",
              },
              interval: {
                type: "string",
                enum: ["day", "week", "month"],
                description: "Bucket size for `series` and email series. Defaults to `day`.",
              },
              days: {
                type: "integer",
                minimum: 1,
                maximum: 1825,
                description: "Number of days for optional `series` and `email` analytics. Defaults to 365. Does not filter the all-time base response.",
              },
              startDate: {
                type: "integer",
                minimum: 1,
                description: "Start of the optional-data timeframe, positive Unix timestamp in milliseconds. Supply `endDate` too; the window must span at most 1825 days.",
              },
              endDate: {
                type: "integer",
                minimum: 1,
                description: "End of the optional-data timeframe, positive Unix timestamp in milliseconds. Supply `startDate` too; `endDate` must be >= `startDate` and at most 1825 days later.",
              },
            },
            anyOf: [{ required: ["participantId"] }, { required: ["participantEmail"] }],
            allOf: [
              { if: { required: ["startDate"] }, then: { required: ["endDate"] } },
              { if: { required: ["endDate"] }, then: { required: ["startDate"] } },
            ],
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_get_participant_activity_logs",
          description:
            "List a participant's activity logs (by GrowSurf participant ID or email), most recent first, offset/limit paginated. `limit` is 1-100 (default 20); `offset` skips logs. The response `offset` is the cursor for the next page (null when there are no more). Targets `campaignId` if you pass it, otherwise GROWSURF_CAMPAIGN_ID.",
          inputSchema: {
            type: "object",
            properties: {
              participantId: { type: "string" },
              participantEmail: { type: "string" },
              limit: { type: "integer", minimum: 1, maximum: 100 },
              offset: { type: "integer", minimum: 0 },
            },
            anyOf: [{ required: ["participantId"] }, { required: ["participantEmail"] }],
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_trigger_referral",
          description:
            "Trigger referral credit for a referred participant (use when your trigger is Sign up + Qualifying Action). Optionally pass `delayInDays` (whole days, 0-90) to hold the credit for N days before awarding it (e.g. to cover a refund window). Omit it, or pass `0`, to award credit immediately. Targets `campaignId` if you pass it, otherwise GROWSURF_CAMPAIGN_ID.",
          inputSchema: {
            type: "object",
            properties: {
              participantId: { type: "string" },
              participantEmail: { type: "string" },
              delayInDays: { type: "integer", minimum: 0, maximum: 90 },
            },
            anyOf: [{ required: ["participantId"] }, { required: ["participantEmail"] }],
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_cancel_delayed_referral",
          description:
            "Cancel a pending delayed referral trigger for a participant before the delay elapses (e.g. on refund/cancellation). Returns { success, message }; `success` is `false` when the participant has no pending delayed trigger. Targets `campaignId` if you pass it, otherwise GROWSURF_CAMPAIGN_ID.",
          inputSchema: {
            type: "object",
            properties: {
              participantId: { type: "string" },
              participantEmail: { type: "string" },
            },
            anyOf: [{ required: ["participantId"] }, { required: ["participantEmail"] }],
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_get_participant_payout_destination",
          description:
            "Get a participant's payout-destination status (by GrowSurf participant ID or email) across every payout provider enabled for the program (PayPal, Venmo, or Wise). For each provider it reports the current `status`, the confirmed payout email, the legal recipient type, and — when a delivery bounced or a recipient was invalidated — the repair reason. `activeProvider` is the provider that currently gets paid, or null until the participant confirms one. Targets `campaignId` if you pass it, otherwise GROWSURF_CAMPAIGN_ID.",
          inputSchema: {
            type: "object",
            properties: {
              participantId: { type: "string" },
              participantEmail: { type: "string" },
            },
            anyOf: [{ required: ["participantId"] }, { required: ["participantEmail"] }],
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_request_participant_payout_destination_confirmation",
          description:
            "Ask a participant to confirm their payout destination for a provider (by GrowSurf participant ID or email). Sends them a one-time confirmation link for the chosen `provider`; only the participant can open the link and confirm — this just triggers the message, and the provider must be enabled for the program. Returns { status, provider, providerDisplayName, expiresAt }. Targets `campaignId` if you pass it, otherwise GROWSURF_CAMPAIGN_ID.",
          inputSchema: {
            type: "object",
            properties: {
              participantId: { type: "string" },
              participantEmail: { type: "string" },
              provider: {
                type: "string",
                enum: [...PAYOUT_DESTINATION_PROVIDER_INPUTS],
                description: "The payout provider the participant should confirm a destination for: `PAYPAL`, `VENMO`, or `WISECOM`. `VENMO` is available only when connected PayPal Payouts and payout-email confirmation are enabled in a USD program. Venmo recipients must be in the United States.",
              },
            },
            required: ["provider"],
            anyOf: [{ required: ["participantId"] }, { required: ["participantEmail"] }],
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_record_sale",
          description:
            "Record a sale/transaction for an affiliate program. Use webhooks to know when commissions are added. Requires at least one transaction identifier (externalId, transactionId, orderId, paymentId, invoiceId, paymentIntentId, or chargeId) so repeated calls are de-duplicated instead of double-paying the referrer; reuse the same one when refunding. Targets `campaignId` if you pass it, otherwise GROWSURF_CAMPAIGN_ID.",
          inputSchema: {
            type: "object",
            properties: {
              participantId: { type: "string" },
              participantEmail: { type: "string" },
              currency: { type: "string", minLength: 3, maxLength: 3, pattern: "^[A-Za-z]{3}$", description: "3-letter ISO 4217 currency code for the sale. A sale in another currency is converted to the program currency." },
              grossAmount: { type: "integer", minimum: 1 },
              paymentProvider: { type: "string", enum: ["stripe", "chargebee", "recurly"],
                description: "Connected provider for this payment. Requires `transactionId` and `testMode`. Supply matching `grossAmount` and `currency`; other payment IDs and tax or net-amount overrides are not accepted. GrowSurf reads payment details from the provider and detects duplicate webhook/API/manual submissions." },
              testMode: { type: "boolean", description: "Required with `paymentProvider`: `true` for test or `false` for live. Otherwise omit." },
              invoiceId: { type: "string", maxLength: 500 },
              chargeId: { type: "string", maxLength: 500 },
              paymentIntentId: { type: "string", maxLength: 500 },
              transactionId: { type: "string", maxLength: 500, description: "Transaction identifier to store for this sale. Used to detect duplicate submissions." },
              externalId: { type: "string", maxLength: 500 },
              orderId: { type: "string", maxLength: 500 },
              paymentId: { type: "string", maxLength: 500 },
              customerId: { type: "string", maxLength: 500 },
              subscriptionId: { type: "string", maxLength: 500 },
              netAmount: { type: "integer", minimum: 0 },
              taxAmount: { type: "integer", minimum: 0 },
              amountCashNet: { type: "integer", minimum: 0 },
              amountPaid: { type: "integer", minimum: 0 },
              invoiceTotal: { type: "integer", minimum: 0 },
              invoiceTotalExcludingTax: { type: "integer", minimum: 0 },
              invoiceSubtotalExcludingTax: { type: "integer", minimum: 0 },
              totalTaxAmount: { type: "integer", minimum: 0 },
              totalTaxAmounts: {
                type: "array",
                items: {
                  type: "object",
                  properties: { amount: { type: "integer", minimum: 0 } },
                  additionalProperties: true,
                },
              },
              totalTaxes: {
                type: "array",
                items: {
                  type: "object",
                  properties: { amount: { type: "integer", minimum: 0 } },
                  additionalProperties: true,
                },
              },
              paidAt: { type: "integer", minimum: 0, description: "When the payment was captured or settled, as a Unix timestamp in milliseconds." },
              description: { type: "string", maxLength: 500 },
            },
            required: ["currency", "grossAmount"],
            allOf: [PARTICIPANT_IDENTIFIER_JSON_REQUIREMENT, TRANSACTION_IDENTIFIER_JSON_REQUIREMENT, ...PROVIDER_PAYMENT_JSON_REQUIREMENTS],
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_refund_transaction",
          description:
            "Record a refund, partial refund, or chargeback for a previously recorded affiliate transaction in GrowSurf and reverse or adjust the referrer's commission. This records the amendment without sending a refund through the payment provider. Requires the same transaction identifier as the original sale. Omitted `amountRefunded` means a full refund. Already-paid commissions are not clawed back and are recorded for tax only. Targets `campaignId` if supplied, otherwise `GROWSURF_CAMPAIGN_ID`.",
          inputSchema: {
            type: "object",
            properties: {
              participantId: { type: "string" },
              participantEmail: { type: "string" },
              amendmentType: {
                type: "string",
                enum: ["REFUND", "CHARGEBACK"],
                description: "Defaults to `REFUND`, which covers full refunds, partial refunds, and refund cancellations. `CHARGEBACK` is always a full reversal.",
              },
              paymentProvider: { type: "string", enum: ["stripe", "chargebee", "recurly"],
                description: "Connected provider for the original payment. Requires its `transactionId` and `testMode`. This amends GrowSurf records without sending a refund through the provider." },
              testMode: { type: "boolean", description: "Original payment mode: `true` for test or `false` for live. Requires `paymentProvider`." },
              amountRefunded: {
                type: "integer",
                minimum: 0,
                description: "Total refunded so far, in the currency's minor unit. Omit for a full refund. For a partial refund send the running total, not the amount of this one refund. Required when `refundStatus` is `canceled`: send the total that stays refunded after the cancellation (`0` when none remain).",
              },
              amount: { type: "integer", minimum: 1 },
              refundId: {
                type: "string",
                maxLength: 500,
                description: "Stable per-refund identifier. Required when canceling a refund or changing the refunded total after a cancellation. Reuse the original refund's identifier for its cancellation. An amendment without enough refund identity returns `409` without applying the cancellation. Newly observed higher cumulative refunds and incomplete coverage are retained for reconciliation.",
              },
              refundStatus: {
                type: "string",
                maxLength: 500,
                description: "Refund status. Send `canceled` with the original `refundId` to cancel that refund.",
              },
              refundAmount: {
                type: "integer",
                description: "Positive amount for this individual refund, no greater than the sale amount, in the sale currency's minor unit. Send it with `refundId` on each original refund to support cancellations and out-of-order amendments. The amount for a given `refundId` cannot change. A cancellation can omit it when the original amount is already recorded. Incomplete refund history returns `409` without applying the cancellation. Newly observed higher cumulative refunds and incomplete coverage are retained for reconciliation.",
              },
              refundHistoryComplete: {
                type: "boolean",
                description: "Set true only after reconciling and recording every original refundId and refundAmount, including refunds later canceled. This confirmation resolves previously incomplete history. Omit during ordinary delivery. Replaying an old confirmation cannot resolve a later gap; confirm a newly reconciled refund or complete provider list.",
              },
              currency: { type: "string", minLength: 3, maxLength: 3, pattern: "^[A-Za-z]{3}$" },
              invoiceId: { type: "string", maxLength: 500 },
              chargeId: { type: "string", maxLength: 500 },
              paymentIntentId: { type: "string", maxLength: 500 },
              transactionId: { type: "string", maxLength: 500 },
              externalId: { type: "string", maxLength: 500 },
              orderId: { type: "string", maxLength: 500 },
              paymentId: { type: "string", maxLength: 500 },
              description: { type: "string", maxLength: 500 },
            },
            allOf: [PARTICIPANT_IDENTIFIER_JSON_REQUIREMENT, TRANSACTION_IDENTIFIER_JSON_REQUIREMENT, ...PROVIDER_PAYMENT_JSON_REQUIREMENTS],
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_create_mobile_participant_token",
          description:
            "Create or fetch a participant, then create a participant-scoped mobile SDK token via GrowSurf REST. Participant creation is trusted direct enrollment and bypasses the public application review flow for affiliates. The program must have mobile SDK access enabled. A `409` with `STATE_RESTRICTED` means the program is not available in the person's US state, so no token is created. Pass `usState` to check the state. `isNew` is `false` when the participant already existed; a repeat call can return `true` while the first signup is still finishing. Targets `campaignId` if you pass it, otherwise `GROWSURF_CAMPAIGN_ID`.",
          inputSchema: {
            type: "object",
            properties: {
              email: { type: "string" },
              isAffiliate: {
                type: "boolean",
                description:
                  "Sets whether the participant is an affiliate. Use `true` only for trusted direct enrollment. Public applicants should follow the program's configured application flow.",
              },
              firstName: { type: "string", maxLength: 255 },
              lastName: { type: "string", maxLength: 255 },
              referredBy: { type: "string", maxLength: 100 },
              referralStatus: { type: "string", enum: ["CREDIT_PENDING", "CREDIT_AWARDED"] },
              referredAt: CREATE_PARTICIPANT_REFERRED_AT_INPUT,
              ipAddress: { type: "string", maxLength: 255 },
              usState: {
                type: ["string", "null"],
                minLength: 2,
                maxLength: 2,
                description: "The person's US state as a two-letter code, such as `FL`. Omit it when unknown.",
              },
              fingerprint: { type: "string", maxLength: 255 },
              mobileInstanceId: CREATE_PARTICIPANT_MOBILE_INSTANCE_ID_INPUT,
              metadata: { type: "object", additionalProperties: true },
              language: CREATE_PARTICIPANT_LANGUAGE_INPUT,
              groupId: CREATE_PARTICIPANT_GROUP_ID_INPUT,
            },
            required: ["email"],
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_participant_auth_hash",
          description:
            "Compute a SHA-256 HMAC using the caller-supplied `participantAuthSecret`. Server environment secrets are never used. Use a test secret during implementation; keep production signing in your backend. `affiliateJoin` requires permission for this signed-in user to join the affiliate program directly.",
          inputSchema: {
            type: "object",
            properties: {
              email: { type: "string" },
              participantAuthSecret: { type: "string", minLength: 1 },
              affiliateJoin: { type: "boolean", default: false },
            },
            required: ["email", "participantAuthSecret"],
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_webhook_normalize",
          description:
            "Validate/normalize a GrowSurf webhook payload and generate a best-effort idempotency key for dedupe.",
          inputSchema: {
            type: "object",
            properties: {
              payload: {
                type: ["object", "array", "string", "number", "boolean", "null"],
                description: "JSON value to validate. A valid webhook envelope is an object with `event`, `createdAt`, and `data`. Other JSON values return `ok: false`.",
              },
            },
            required: ["payload"],
            additionalProperties: false,
          },
        },
        {
          name: "growsurf_client_snippets",
          description:
            "Generate Markdown browser JavaScript and CSS examples for referral tracking, embeddable elements, and the GrowSurf Window, with placement guidance. Does not install code or change a program. Use `growsurf_embeddable_element_snippet` for one HTML element, `growsurf_grsf_config_snippet` for `window.grsfConfig`, or `growsurf_api_library_snippets` for backend REST code.",
          inputSchema: {
            type: "object",
            properties: {
              programType: { type: "string", enum: ["referral", "affiliate", "both"], default: "both" },
              participantAuthEnabled: { type: "boolean", default: false },
              referralTrigger: { type: "string", enum: ["signup", "signup_plus_qualifying_action"], default: "signup_plus_qualifying_action" },
              singlePageApp: { type: "boolean", default: false },
              includeEmbeddableElements: { type: "boolean", default: true },
              includeGrowSurfWindow: { type: "boolean", default: true },
              includeUnreadBadge: { type: "boolean", default: true },
              includeEventSubscriptions: { type: "boolean", default: false }
            },
            additionalProperties: false
          }
        },
        {
          name: "growsurf_embeddable_element_snippet",
          description: "Generate one embeddable element's HTML as Markdown. Choose `element`; optionally include participant authentication attributes. Does not install the element or change a program. Use `growsurf_client_snippets` for a broader browser integration or `growsurf_grsf_config_snippet` for page-level participant auto authentication.",
          inputSchema: {
            type: "object",
            properties: {
              element: {
                type: "string",
                enum: ["form", "invite", "rewards", "referral_status", "referral_summary", "affiliate_summary", "commissions", "payouts"]
              },
              withAuthAttributes: { type: "boolean", default: false },
              participant: {
                type: "object",
                properties: {
                  email: { type: "string" },
                  firstName: { type: "string" },
                  lastName: { type: "string" }
                },
                required: ["email"],
                additionalProperties: false
              }
            },
            required: ["element"],
            additionalProperties: false
          }
        },
        {
          name: "growsurf_grsf_config_snippet",
          description:
            "Generate the HTML code for GrowSurf Participant Auto Authentication using `window.grsfConfig`. The generated code belongs in `<head>`, before the GrowSurf Universal Code. With no arguments it returns the commented template with placeholder values. Set `enableParticipantAutoAuth: true` only when you also pass the participant's `email` and `hash`; get the `hash` from `growsurf_participant_auth_hash`.",
          inputSchema: {
            type: "object",
            properties: {
              useCampaignIdPlaceholder: { type: "boolean", default: true },
              campaignId: { type: "string" },
              enableParticipantAutoAuth: {
                type: "boolean",
                default: false,
                description: "Output a live `window.grsfConfig` block for one participant. Requires `email` and `hash`.",
              },
              email: { type: "string", minLength: 3, description: "The participant's email. Required when `enableParticipantAutoAuth` is true." },
              hash: { type: "string", minLength: 32, description: "The participant's auth hash from `growsurf_participant_auth_hash`. Required when `enableParticipantAutoAuth` is true." },
              affiliateJoin: { type: "boolean", default: false },
              includeAutoAuthCommentHeader: { type: "boolean", default: true }
            },
            required: [],
            if: { properties: { enableParticipantAutoAuth: { const: true } }, required: ["enableParticipantAutoAuth"] },
            then: { required: ["email", "hash"] },
            additionalProperties: false
          }
        },
        {
          name: "growsurf_get_integration_connect_link",
          description:
            "Return a dashboard link to an integration's connect panel in the GrowSurf Program Editor (Options > Integrations). Connecting Stripe, PayPal, Wise, or another account requires the user to complete the dashboard flow; the API cannot connect an account on their behalf. `integration` accepts supported keys, including camelCase keys such as `constantContact` and `helpScout`. The result reports whether the integration is `connected`, `enabled`, or `autoDisabled`. If the program check cannot run, `programVerified` is `false` and the result still includes a production dashboard link. Tango Card, Tremendous, Bask Health, CareValidate, MD Integrations, Lithos, and Telegra apply only to referral programs. Wise applies only to affiliate programs. Targets `campaignId` if supplied, otherwise `GROWSURF_CAMPAIGN_ID`.",
          inputSchema: {
            type: "object",
            properties: {
              integration: {
                type: "string",
                // Includes the legacy `tangocard` spelling so a caller pinned to an earlier
                // release keeps working; the tool resolves it to `tangoCard`.
                enum: [...ACCEPTED_INTEGRATION_KEYS],
                description:
                  "The integration to connect. Must exactly match one of the supported keys (for example `wisecom`; some are camelCase, e.g. `constantContact`, `campaignMonitor`, `helpScout`, `pabblyConnect`, `baskHealth`).",
              },
              campaignId: {
                type: "string",
                description: "Target program for the link. Required unless the server has a default program set with `GROWSURF_CAMPAIGN_ID`.",
              },
            },
            required: ["integration"],
            additionalProperties: false,
          },
        }
    ];
    // Inject the campaignId argument into every campaign-scoped tool so an agent can target
    // a program by id (for example one just returned by growsurf_create_campaign) without a server
    // restart. Team-level and static tools are left untouched.
    for (const tool of tools) {
      if (!CAMPAIGN_SCOPED_TOOL_NAMES.has(tool.name)) continue;
      const inputSchema = tool.inputSchema as { properties?: Record<string, unknown>; required?: string[] };
      inputSchema.properties = { ...(inputSchema.properties ?? {}), campaignId: CAMPAIGN_ID_JSON_PROP };
      // Without a default, the handler cannot resolve a program. Advertise that requirement and
      // let the shared input guard report a structured field error before resolving the client.
      if (!env.GROWSURF_CAMPAIGN_ID) {
        inputSchema.required = [...new Set([...(inputSchema.required ?? []), "campaignId"])];
      }
    }
    // Advertise an output schema for every tool that returns structured JSON, so clients know the
    // result shape. Tools that return markdown or plain text are not in the map and stay as-is.
    for (const tool of tools) {
      const outputSchema = TOOL_OUTPUT_SCHEMAS[tool.name];
      if (outputSchema) (tool as { outputSchema?: ToolOutputSchema }).outputSchema = outputSchema;
    }
    return tools.map(withToolAuthorizationMetadata);
  };

  let toolsWithMetadataCache: ReturnType<typeof buildToolsWithMetadata> | undefined;
  let compactToolsCache: ReturnType<typeof buildCompactTools> | undefined;
  const getAvailableTools = () => {
    const fullTools = (toolsWithMetadataCache ??= buildToolsWithMetadata());
    return isCompact ? (compactToolsCache ??= buildCompactTools(fullTools)) : fullTools;
  };
  const toolInputGuards = new Map<string, ToolInputGuard>();
  const callTool = async (request: CallToolRequest): Promise<CallToolResult> => {
    try {
      const listedTool = getAvailableTools().find((tool) => tool.name === request.params.name);
      if (isCompact && !listedTool) {
        return { content: [{ type: "text", text: `Tool unavailable on the compact connection. ${COMPACT_CONNECTION_INSTRUCTIONS}` }], isError: true };
      }
      // A compact wrapper must not bypass the hosted credential contract of its targets.
      if (isCompact && listedTool && options.resolveCredentialContext) {
        const context = await options.resolveCredentialContext();
        if (!filterToolsForCredential([listedTool], context).length) {
          return { content: [{ type: "text", text: "This credential cannot call the requested tool." }], isError: true };
        }
      }
      if (listedTool) {
        let inputGuard = toolInputGuards.get(listedTool.name);
        if (!inputGuard) {
          inputGuard = createToolInputGuard(listedTool.inputSchema);
          toolInputGuards.set(listedTool.name, inputGuard);
        }
        inputGuard(request.params.arguments ?? {});
      }
      if (isCompact) {
        const resolved = resolveCompactCall(request.params.name, request.params.arguments ?? {});
        request = { ...request, params: { ...request.params, ...resolved } };
      }
      // Optional per-call program override — an explicit `campaignId` tool argument wins over
      // GROWSURF_CAMPAIGN_ID (see resolveCampaignClient), so an agent can operate on a program it
      // just created without restarting the server. Tools that are not campaign-scoped ignore it.
      const toolArgs = (request.params.arguments ?? {}) as { campaignId?: string } & Record<string, unknown>;
      switch (request.params.name) {
        case "growsurf_integration_guide": {
          const input = integrationGuideInputSchema.parse(request.params.arguments ?? {});
          const text = renderIntegrationGuide(input, installKitEnv, formatToolReferences, !summaryOnly);
          return markdownToolResult(text);
        }
        case "growsurf_agent_program_creation_eval": {
          const input = agentProgramCreationEvalInputSchema.parse(request.params.arguments ?? {});
          const text = renderAgentProgramCreationEval(input, formatToolReferences);
          return markdownToolResult(text);
        }
        case "growsurf_program_design_advisor": {
          const input = programDesignAdvisorInputSchema.parse(request.params.arguments ?? {});
          const advice = buildProgramDesignAdvice(input, options.insights, isCompact ? {
            mapConfigurationCall: compactPlannedCall,
            formatToolReferences,
          } : { summaryOnly });
          // A proposed call must satisfy the same public input contract as an executed call.
          // This checks the plan without performing any of its writes.
          for (const step of advice.configurationPlan) {
            const target = getAvailableTools().find((tool) => tool.name === step.tool);
            if (!target) throw new Error(`Unknown tool in configuration plan: ${step.tool}`);
            let inputGuard = toolInputGuards.get(target.name);
            if (!inputGuard) {
              inputGuard = createToolInputGuard(target.inputSchema);
              toolInputGuards.set(target.name, inputGuard);
            }
            inputGuard(step.arguments);
          }
          return { ...markdownToolResult(advice.markdown), structuredContent: advice };
        }
        case "growsurf_troubleshoot_referral_tracking": {
          const input = troubleshootReferralTrackingInputSchema.parse(request.params.arguments ?? {});
          return markdownToolResult(renderTroubleshootingGuide(input, options.insights, {
            campaignId: env.GROWSURF_CAMPAIGN_ID, formatToolReferences, summaryOnly,
          }));
        }
        case "growsurf_mobile_sdk_guide": {
          const input = mobileSdkGuideInputSchema.parse(request.params.arguments ?? {});
          const text = renderMobileSdkGuide(input, { campaignId: env.GROWSURF_CAMPAIGN_ID });
          return markdownToolResult(text);
        }
        case "growsurf_api_library_snippets": {
          const input = apiLibrarySnippetsInputSchema.parse(request.params.arguments ?? {});
          const text = renderApiLibrarySnippets(input, { campaignId: env.GROWSURF_CAMPAIGN_ID });
          return markdownToolResult(text);
        }
        case "growsurf_get_campaign": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const result = await growsurf.getCampaign();
          return rewardReadToolResult(result, "configuration");
        }
        case "growsurf_list_campaigns": {
          const growsurf = requireGrowSurfApiKey(env);
          const result = await growsurf.listCampaigns();
          return jsonToolResult(result);
        }
        case "growsurf_create_campaign": {
          const growsurf = requireGrowSurfApiKey(env);
          const input = createCampaignSchema.parse(request.params.arguments ?? {});
          const body = omitUndefined({
            type: input.type,
            name: input.name,
            companyName: input.companyName,
            companyLogoImageUrl: input.companyLogoImageUrl,
            currencyISO: input.currencyISO,
            goal: input.goal,
            rewards: input.rewards,
          }) as Record<string, unknown>;
          const result = await growsurf.createCampaign(body);
          const newProgramId =
            result && typeof result === "object" && typeof (result as { id?: unknown }).id === "string"
              ? (result as { id: string }).id
              : undefined;
          const hint = newProgramId
            ? `\n\nNew program id: ${newProgramId}. Pass it as campaignId to the other tools (or set GROWSURF_CAMPAIGN_ID) to configure and operate this program.`
            : "";
          return jsonToolResult(result, hint);
        }
        case "growsurf_update_campaign": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const input = updateCampaignSchema.parse(request.params.arguments ?? {});
          const fields = omitUndefined({
            name: input.name,
            companyName: input.companyName,
            companyLogoImageUrl: input.companyLogoImageUrl,
            status: input.status,
          }) as Record<string, unknown>;
          const result = await growsurf.updateCampaign(fields);
          return jsonToolResult(result);
        }
        case "growsurf_clone_campaign": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const result = await growsurf.cloneCampaign();
          return jsonToolResult(result);
        }
        case "growsurf_list_campaign_rewards": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const input = listCampaignRewardsSchema.parse(request.params.arguments ?? {});
          const result = await growsurf.listCampaignRewards(input.groupId === undefined ? {} : { groupId: input.groupId });
          return rewardReadToolResult(result, "configuration");
        }
        case "growsurf_create_campaign_reward": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const input = createCampaignRewardSchema.parse(request.params.arguments ?? {});
          const reward = omitUndefined({
            type: input.type,
            title: input.title,
            description: input.description,
            event: input.event,
            referralDescription: input.referralDescription,
            imageUrl: input.imageUrl,
            imageIconKey: input.imageIconKey,
            groupId: input.groupId,
            isVisible: input.isVisible,
            isUnlimited: input.isUnlimited,
            referredRewardUpfront: input.referredRewardUpfront,
            limit: input.limit,
            conversionsRequired: input.conversionsRequired,
            numberOfWinners: input.numberOfWinners,
            order: input.order,
            limitDuration: input.limitDuration,
            nextMilestonePrefix: input.nextMilestonePrefix,
            nextMilestoneSuffix: input.nextMilestoneSuffix,
            couponCode: input.couponCode,
            referralCouponCode: input.referralCouponCode,
            metadata: input.metadata,
            commissionStructure: input.commissionStructure,
            value: input.value,
            referredValue: input.referredValue,
          }) as Record<string, unknown>;
          const result = await growsurf.createCampaignReward(reward);
          return jsonToolResult(result);
        }
        case "growsurf_update_campaign_reward": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const input = updateCampaignRewardSchema.parse(request.params.arguments ?? {});
          const { campaignRewardId, ...rest } = input;
          const fields = omitUndefined(rest) as Record<string, unknown>;
          const result = await growsurf.updateCampaignReward(campaignRewardId, fields);
          return jsonToolResult(result);
        }
        case "growsurf_delete_campaign_reward": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const input = deleteCampaignRewardSchema.parse(request.params.arguments ?? {});
          const result = await growsurf.deleteCampaignReward(input.campaignRewardId);
          return jsonToolResult(result);
        }
        case "growsurf_list_campaign_groups": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const result = await growsurf.listRewardGroups();
          return jsonToolResult(result);
        }
        case "growsurf_create_campaign_group": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const input = createCampaignGroupSchema.parse(request.params.arguments ?? {});
          const result = await growsurf.createRewardGroup(omitUndefined(input) as Record<string, unknown>);
          return jsonToolResult(result);
        }
        case "growsurf_update_campaign_group": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const input = updateCampaignGroupSchema.parse(request.params.arguments ?? {});
          const { groupId, ...rest } = input;
          const result = await growsurf.updateRewardGroup(groupId, omitUndefined(rest) as Record<string, unknown>);
          return jsonToolResult(result);
        }
        case "growsurf_delete_campaign_group": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const input = deleteCampaignGroupSchema.parse(request.params.arguments ?? {});
          const result = await growsurf.deleteRewardGroup(input.groupId);
          return jsonToolResult(result);
        }
        case "growsurf_list_program_resources": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const result = await growsurf.listProgramResources();
          return jsonToolResult(result);
        }
        case "growsurf_prepare_program_resource_file": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const input = prepareProgramResourceFileSchema.parse(request.params.arguments ?? {});
          const bytes = Buffer.from(input.fileBase64, "base64");
          if (bytes.toString("base64") !== input.fileBase64) {
            throw createToolInputValidationError([{
              field: "fileBase64",
              code: "invalid_string",
              message: "Must use canonical padded base64 encoding.",
            }]);
          }
          if (bytes.byteLength < 1 || bytes.byteLength > PROGRAM_RESOURCE_MAX_FILE_BYTES) {
            throw createToolInputValidationError([{
              field: "fileBase64",
              code: "invalid_size",
              message: "The decoded file must be between 1 byte and 10 MB.",
            }]);
          }
          const result = await growsurf.prepareProgramResourceFile({
            fileName: input.fileName,
            mimeType: input.mimeType,
            bytes,
          });
          return jsonToolResult(result);
        }
        case "growsurf_create_program_resource": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const input = createProgramResourceSchema.parse(request.params.arguments ?? {});
          const body = { ...input } as Record<string, unknown>;
          delete body.campaignId;
          const result = await growsurf.createProgramResource(body);
          return jsonToolResult(result);
        }
        case "growsurf_update_program_resource": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const input = updateProgramResourceSchema.parse(request.params.arguments ?? {});
          const resourceId = input.resourceId;
          const fields = { ...input } as Record<string, unknown>;
          delete fields.resourceId;
          delete fields.campaignId;
          const result = await growsurf.updateProgramResource(resourceId, omitUndefined(fields));
          return jsonToolResult(result);
        }
        case "growsurf_delete_program_resource": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const input = deleteProgramResourceSchema.parse(request.params.arguments ?? {});
          const result = await growsurf.deleteProgramResource(input.resourceId);
          return jsonToolResult(result);
        }
        case "growsurf_get_campaign_design": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const result = await growsurf.getCampaignDesign();
          return jsonToolResult(result);
        }
        case "growsurf_update_campaign_design": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const input = campaignConfigUpdateSchema.parse(request.params.arguments ?? {});
          const result = await growsurf.updateCampaignDesign(input.fields);
          return jsonToolResult(result);
        }
        case "growsurf_get_campaign_emails": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const result = await growsurf.getCampaignEmails();
          return jsonToolResult(result);
        }
        case "growsurf_update_campaign_emails": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const input = campaignConfigUpdateSchema.parse(request.params.arguments ?? {});
          const result = await growsurf.updateCampaignEmails(input.fields);
          return jsonToolResult(result);
        }
        case "growsurf_get_campaign_options": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const result = await growsurf.getCampaignOptions();
          return rewardReadToolResult(result, "options");
        }
        case "growsurf_update_campaign_options": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const input = campaignConfigUpdateSchema.parse(request.params.arguments ?? {});
          const result = await growsurf.updateCampaignOptions(input.fields);
          return jsonToolResult(result);
        }
        case "growsurf_get_campaign_installation": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const result = await growsurf.getCampaignInstallation();
          return jsonToolResult(result);
        }
        case "growsurf_update_campaign_installation": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const input = campaignInstallationUpdateSchema.parse(request.params.arguments ?? {});
          const conflict = input.replaceExistingShareUrl === true
            ? undefined
            : await findShareUrlConflict(growsurf, input.fields);
          if (conflict) {
            return {
              content: [{ type: "text", text: conflict }],
              isError: true,
            };
          }
          const result = await growsurf.updateCampaignInstallation(input.fields);
          return jsonToolResult(result);
        }
        case "growsurf_get_campaign_custom_domain": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const result = await growsurf.getCampaignCustomDomain();
          return jsonToolResult(result);
        }
        case "growsurf_set_campaign_custom_domain": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const input = setCampaignCustomDomainSchema.parse(request.params.arguments ?? {});
          const result = await growsurf.setCampaignCustomDomain(input.domain);
          return jsonToolResult(result);
        }
        case "growsurf_verify_campaign_custom_domain": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const result = await growsurf.verifyCampaignCustomDomain();
          return jsonToolResult(result);
        }
        case "growsurf_remove_campaign_custom_domain": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const result = await growsurf.deleteCampaignCustomDomain();
          return jsonToolResult(result);
        }
        case "growsurf_capture_referral_flow_screenshots": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const result = await growsurf.captureReferralFlowScreenshots();
          return jsonToolResult(result);
        }
        case "growsurf_get_team": {
          const growsurf = requireGrowSurfApiKey(env);
          const result = await growsurf.getTeam();
          return jsonToolResult(result);
        }
        case "growsurf_update_team": {
          const growsurf = requireGrowSurfApiKey(env);
          const input = updateTeamSchema.parse(request.params.arguments ?? {});
          const result = await growsurf.updateTeam({ name: input.name });
          return jsonToolResult(result);
        }
        case "growsurf_request_team_verification": {
          const growsurf = requireGrowSurfApiKey(env);
          const result = await growsurf.requestTeamVerification();
          return jsonToolResult(result);
        }
        case "growsurf_resend_team_owner_verification_email": {
          const growsurf = requireGrowSurfApiKey(env);
          const result = await growsurf.resendTeamOwnerVerificationEmail();
          return jsonToolResult(result);
        }
        case "growsurf_get_campaign_analytics": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const input = getCampaignAnalyticsSchema.parse(request.params.arguments ?? {});
          const query = omitUndefined({
            interval: input.interval,
            include: input.include,
            days: input.days,
            startDate: input.startDate,
            endDate: input.endDate,
            timezone: input.timezone,
            platform: input.platform,
          }) as {
            interval?: string;
            include?: string;
            days?: number;
            startDate?: number;
            endDate?: number;
            timezone?: string;
            platform?: string;
          };
          const result = await growsurf.getCampaignAnalytics(query);
          return jsonToolResult(result);
        }
        case "growsurf_get_campaign_activation_analytics": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const input = getCampaignActivationAnalyticsSchema.parse(request.params.arguments ?? {});
          const query = omitUndefined({
            cohortFrom: input.cohortFrom,
            cohortTo: input.cohortTo,
            cohortInterval: input.cohortInterval,
            observationWindowDays: input.observationWindowDays,
            timezone: input.timezone,
          }) as {
            cohortFrom?: number;
            cohortTo?: number;
            cohortInterval?: string;
            observationWindowDays?: number;
            timezone?: string;
          };
          const result = await growsurf.getCampaignActivationAnalytics(query);
          return jsonToolResult(result);
        }
        case "growsurf_list_integrations": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const result = await growsurf.listIntegrations();
          return jsonToolResult(result);
        }
        case "growsurf_list_campaign_webhooks": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const result = await growsurf.listWebhooks();
          return jsonToolResult(result);
        }
        case "growsurf_create_campaign_webhook": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const input = createWebhookSchema.parse(request.params.arguments ?? {});
          const webhook = omitUndefined({
            payloadUrl: input.payloadUrl,
            events: input.events,
            secret: input.secret,
            isEnabled: input.isEnabled,
          }) as Record<string, unknown>;
          const result = await growsurf.createWebhook(webhook);
          return jsonToolResult(result);
        }
        case "growsurf_update_campaign_webhook": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const input = updateWebhookSchema.parse(request.params.arguments ?? {});
          const { webhookId, ...rest } = input;
          const fields = omitUndefined(rest) as Record<string, unknown>;
          const result = await growsurf.updateWebhook(webhookId, fields);
          return jsonToolResult(result);
        }
        case "growsurf_delete_campaign_webhook": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const input = deleteWebhookSchema.parse(request.params.arguments ?? {});
          const result = await growsurf.deleteWebhook(input.webhookId);
          return jsonToolResult(result);
        }
        case "growsurf_test_campaign_webhook": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const input = testWebhookSchema.parse(request.params.arguments ?? {});
          const body = omitUndefined({ event: input.event }) as Record<string, unknown>;
          const result = await growsurf.testWebhook(
            input.webhookId,
            Object.keys(body).length ? body : undefined,
          );
          return jsonToolResult(result);
        }
        case "growsurf_list_participants": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const input = listParticipantsSchema.parse(request.params.arguments ?? {});
          const query = omitUndefined({
            limit: input.limit,
            nextId: input.nextId,
            metadata: input.metadata,
            groupId: input.groupId,
          }) as {
            limit?: number;
            nextId?: string;
            metadata?: Record<string, string>;
            groupId?: string;
          };
          const result = await growsurf.listParticipants(query);
          return rewardReadToolResult(result, "participant");
        }
        case "growsurf_get_participant": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const input = getParticipantSchema.parse(request.params.arguments ?? {});
          const result = input.participantId
            ? await growsurf.getParticipantById(input.participantId)
            : await growsurf.getParticipantByEmail(input.participantEmail!);
          return rewardReadToolResult(result, "participant");
        }
        case "growsurf_add_participant": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const input = addParticipantSchema.parse(request.params.arguments ?? {});
          if (input.metadata && Object.prototype.hasOwnProperty.call(input.metadata, "gdprAgreements")) {
            return {
              content: [
                {
                  type: "text",
                  text:
                    "Invalid metadata: 'gdprAgreements' is a restricted key. Pass GDPR agreements using the dedicated field (JS SDK) or remove it from metadata (REST).",
                },
              ],
              isError: true,
            };
          }
          const result = await growsurf.addParticipant(omitUndefined(input) as Parameters<GrowSurfClient["addParticipant"]>[0]);
          return jsonToolResult(result);
        }
        case "growsurf_update_participant": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const input = updateParticipantSchema.parse(request.params.arguments ?? {});
          if (input.metadata && Object.prototype.hasOwnProperty.call(input.metadata, "gdprAgreements")) {
            return {
              content: [
                {
                  type: "text",
                  text:
                    "Invalid metadata: 'gdprAgreements' is a restricted key. Pass GDPR agreements using the dedicated field (JS SDK) or remove it from metadata (REST).",
                },
              ],
              isError: true,
            };
          }
          const { participantId, participantEmail, ...rest } = input;
          const fields = omitUndefined(rest) as Record<string, unknown>;
          const result = participantId
            ? await growsurf.updateParticipantById(participantId, fields)
            : await growsurf.updateParticipantByEmail(participantEmail!, fields);
          return jsonToolResult(result);
        }
        case "growsurf_bulk_delete_participants": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const input = bulkDeleteParticipantsSchema.parse(request.params.arguments ?? {});
          const result = await growsurf.bulkDeleteParticipants(input.participants);
          return jsonToolResult(result);
        }
        case "growsurf_bulk_move_participants": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const input = bulkMoveParticipantsSchema.parse(request.params.arguments ?? {});
          const result = await growsurf.bulkMoveParticipants(input.participants, input.groupId);
          return jsonToolResult(result);
        }
        case "growsurf_email_participant": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const input = emailParticipantSchema.parse(request.params.arguments ?? {});
          const body = omitUndefined({
            emailType: input.emailType,
            subject: input.subject,
            body: input.body,
            preheader: input.preheader,
          }) as Record<string, unknown>;
          const result = input.participantId
            ? await growsurf.emailParticipantById(input.participantId, body)
            : await growsurf.emailParticipantByEmail(input.participantEmail!, body);
          return jsonToolResult(result);
        }
        case "growsurf_get_participant_analytics": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const input = getParticipantAnalyticsSchema.parse(request.params.arguments ?? {});
          const query = omitUndefined({
            include: input.include,
            interval: input.interval,
            days: input.days,
            startDate: input.startDate,
            endDate: input.endDate,
          }) as { include?: string; interval?: string; days?: number; startDate?: number; endDate?: number };
          const result = input.participantId
            ? await growsurf.getParticipantAnalyticsById(input.participantId, query)
            : await growsurf.getParticipantAnalyticsByEmail(input.participantEmail!, query);
          return jsonToolResult(result);
        }
        case "growsurf_get_participant_activity_logs": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const input = getParticipantActivityLogsSchema.parse(request.params.arguments ?? {});
          const query = omitUndefined({ limit: input.limit, offset: input.offset }) as {
            limit?: number;
            offset?: number;
          };
          const result = input.participantId
            ? await growsurf.listParticipantActivityLogsById(input.participantId, query)
            : await growsurf.listParticipantActivityLogsByEmail(input.participantEmail!, query);
          return jsonToolResult(result);
        }
        case "growsurf_trigger_referral": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const input = triggerReferralSchema.parse(request.params.arguments ?? {});
          const result = input.participantId
            ? await growsurf.triggerReferralByParticipantId(input.participantId, input.delayInDays)
            : await growsurf.triggerReferralByParticipantEmail(input.participantEmail!, input.delayInDays);
          return jsonToolResult(result);
        }
        case "growsurf_cancel_delayed_referral": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const input = cancelDelayedReferralSchema.parse(request.params.arguments ?? {});
          const result = input.participantId
            ? await growsurf.cancelDelayedReferralByParticipantId(input.participantId)
            : await growsurf.cancelDelayedReferralByParticipantEmail(input.participantEmail!);
          return jsonToolResult(result);
        }
        case "growsurf_get_participant_payout_destination": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const input = getParticipantPayoutDestinationSchema.parse(request.params.arguments ?? {});
          const result = input.participantId
            ? await growsurf.getPayoutDestinationById(input.participantId)
            : await growsurf.getPayoutDestinationByEmail(input.participantEmail!);
          return jsonToolResult(result);
        }
        case "growsurf_request_participant_payout_destination_confirmation": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const input = requestParticipantPayoutDestinationConfirmationSchema.parse(request.params.arguments ?? {});
          const body = { provider: input.provider };
          const result = input.participantId
            ? await growsurf.requestPayoutDestinationConfirmationById(input.participantId, body)
            : await growsurf.requestPayoutDestinationConfirmationByEmail(input.participantEmail!, body);
          return jsonToolResult(result);
        }
        case "growsurf_record_sale": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const input = recordSaleSchema.parse(request.params.arguments ?? {});
          const sale = omitUndefined({
            paymentProvider: input.paymentProvider,
            testMode: input.testMode,
            currency: input.currency,
            grossAmount: input.grossAmount,
            invoiceId: input.invoiceId,
            chargeId: input.chargeId,
            paymentIntentId: input.paymentIntentId,
            transactionId: input.transactionId,
            externalId: input.externalId,
            orderId: input.orderId,
            paymentId: input.paymentId,
            customerId: input.customerId,
            subscriptionId: input.subscriptionId,
            netAmount: input.netAmount,
            taxAmount: input.taxAmount,
            amountCashNet: input.amountCashNet,
            amountPaid: input.amountPaid,
            invoiceTotal: input.invoiceTotal,
            invoiceTotalExcludingTax: input.invoiceTotalExcludingTax,
            invoiceSubtotalExcludingTax: input.invoiceSubtotalExcludingTax,
            totalTaxAmount: input.totalTaxAmount,
            totalTaxAmounts: input.totalTaxAmounts,
            totalTaxes: input.totalTaxes,
            paidAt: input.paidAt,
            description: input.description,
          }) as Record<string, unknown>;
          const result = input.participantId
            ? await growsurf.recordSaleByParticipantId(input.participantId, sale)
            : await growsurf.recordSaleByParticipantEmail(input.participantEmail!, sale);
          return jsonToolResult(result);
        }
        case "growsurf_refund_transaction": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const input = refundTransactionSchema.parse(request.params.arguments ?? {});
          const amendment = omitUndefined({
            paymentProvider: input.paymentProvider,
            testMode: input.testMode,
            amendmentType: input.amendmentType,
            amountRefunded: input.amountRefunded,
            amount: input.amount,
            refundId: input.refundId,
            refundStatus: input.refundStatus,
            refundAmount: input.refundAmount,
            refundHistoryComplete: input.refundHistoryComplete,
            currency: input.currency,
            invoiceId: input.invoiceId,
            chargeId: input.chargeId,
            paymentIntentId: input.paymentIntentId,
            transactionId: input.transactionId,
            externalId: input.externalId,
            orderId: input.orderId,
            paymentId: input.paymentId,
            description: input.description,
          }) as Record<string, unknown>;
          const result = input.participantId
            ? await growsurf.refundTransactionByParticipantId(input.participantId, amendment)
            : await growsurf.refundTransactionByParticipantEmail(input.participantEmail!, amendment);
          return jsonToolResult(result);
        }
        case "growsurf_create_mobile_participant_token": {
          const growsurf = resolveCampaignClient(env, toolArgs);
          const input = createMobileParticipantTokenSchema.parse(request.params.arguments ?? {});
          if (input.metadata && Object.prototype.hasOwnProperty.call(input.metadata, "gdprAgreements")) {
            return {
              content: [
                {
                  type: "text",
                  text:
                    "Invalid metadata: 'gdprAgreements' is a restricted key. Pass GDPR agreements using the dedicated field (JS SDK) or remove it from metadata (REST).",
                },
              ],
              isError: true,
            };
          }
          const result = await growsurf.createMobileParticipantToken(
            omitUndefined(input) as Parameters<GrowSurfClient["createMobileParticipantToken"]>[0],
          );
          return jsonToolResult(result);
        }
        case "growsurf_participant_auth_hash": {
          const input = participantAuthHashSchema.parse(request.params.arguments ?? {});
          // Only the caller can supply the signing key; shared runtimes must not sign with ambient authority.
          const hash = computeParticipantAuthHash({
            email: input.email,
            participantAuthSecret: input.participantAuthSecret,
            affiliateJoin: input.affiliateJoin,
          });
          return { content: [{ type: "text", text: hash }], structuredContent: { hash } };
        }
        case "growsurf_webhook_normalize": {
          const input = webhookNormalizeSchema.parse(request.params.arguments ?? {});
          const normalized = normalizeWebhook(input.payload);
          return jsonToolResult(normalized);
        }
        case "growsurf_client_snippets": {
          const input = clientSnippetsSchema.parse(request.params.arguments ?? {});
          const text = renderClientSnippets(input, installKitEnv, formatToolReferences);
          return markdownToolResult(text);
        }
        case "growsurf_embeddable_element_snippet": {
          const input = embeddableElementSchema.parse(request.params.arguments ?? {});
          const text = renderEmbeddableElementSnippet(input);
          return markdownToolResult(text);
        }
        case "growsurf_grsf_config_snippet": {
          const input = grsfConfigSnippetSchema.parse(request.params.arguments ?? {});
          const text = renderGrsfConfigSnippet(input, installKitEnv);
          return markdownToolResult(text);
        }
        case "growsurf_get_integration_connect_link": {
          const input = integrationConnectLinkSchema.parse(request.params.arguments ?? {});
          const integration = getIntegration(input.integration);
          if (!integration) {
            return {
              content: [{ type: "text", text: `Unknown integration: ${input.integration}` }],
              isError: true,
            };
          }
          // The link used to be built here from the program id alone, so a mistyped id produced a
          // real-looking URL that 404s when the user opens it — and a non-production host still got
          // a production link. Reading the program's live integration list fixes both: the API
          // rejects an unknown program (404 CampaignNotFound) before we hand anything over, and it
          // returns the link for its own environment alongside the integration's current state.
          // Building the link needs only the program id, so this tool stays usable without
          // credentials, the way it worked before it gained a live check.
          const campaignId = input.campaignId ?? env.GROWSURF_CAMPAIGN_ID;
          if (!campaignId) {
            // Coded like any other rejected input, so the caller sees which field to add.
            throw createToolInputValidationError([{
              field: "campaignId",
              code: "required",
              message: "No program (campaign) id. Pass campaignId to this tool (for example the id returned by growsurf_create_campaign), or set GROWSURF_CAMPAIGN_ID.",
            }]);
          }
          // The live read is what verifies the program and reports current state, but it needs an
          // API key with `program:read` and a reachable API. Without either, the offline link is
          // still the right answer. A rejected program id is the exception: that link would open a
          // page that does not exist, so 400 and 404 still fail instead of falling back.
          let statuses: IntegrationListPayload["integrations"] | undefined;
          if (env.GROWSURF_API_KEY) {
            try {
              const growsurf = resolveCampaignClient(env, input);
              statuses = ((await growsurf.listIntegrations()) as IntegrationListPayload).integrations ?? [];
            } catch (error) {
              const status = (error as { status?: unknown } | null)?.status;
              if (status === 400 || status === 404) throw error;
              statuses = undefined;
            }
          }
          const status = statuses?.find((entry) => entry?.id === integration.key);
          if (statuses && !status) {
            return {
              content: [
                {
                  type: "text",
                  text: `${integration.label} is not available on this program${
                    integration.referralOnly
                      ? " because it applies to referral programs only"
                      : integration.affiliateOnly
                        ? " because it applies to affiliate programs only"
                        : ""
                  }. Call growsurf_list_integrations to see what this program can connect.`,
                },
              ],
              isError: true,
            };
          }
          const result = {
            integration: integration.key,
            label: integration.label,
            category: integration.category,
            referralOnly: integration.referralOnly ?? false,
            affiliateOnly: integration.affiliateOnly ?? false,
            programVerified: status !== undefined,
            ...(status
              ? {
                  connected: status.connected === true,
                  enabled: status.enabled === true,
                  autoDisabled: status.autoDisabled === true,
                }
              : {}),
            url: status?.connectUrl ?? buildIntegrationConnectUrl(campaignId, integration.key),
            note: status === undefined
              ? `Open this link and connect ${integration.label} from the Program Editor. This program's integration list could not be read, so the link points at the production dashboard and was not checked against the program. Connecting an integration happens in the GrowSurf dashboard, not through the API.`
              : status.autoDisabled === true
              ? `${integration.label} is connected but GrowSurf switched it off after repeated delivery failures. Open this link to reconnect it from the Program Editor.`
              : status.enabled === true
                ? `${integration.label} is already connected and switched on. Open this link to review or change its settings in the Program Editor.`
                : status.connected === true
                  ? `${integration.label} is connected but switched off. Open this link to switch it back on from the Program Editor.`
                  : `Open this link and connect ${integration.label} from the Program Editor. Connecting an integration happens in the GrowSurf dashboard, not through the API.`,
          };
          return jsonToolResult(result);
        }
        default:
          return { content: [{ type: "text", text: `Unknown tool: ${request.params.name}` }], isError: true };
      }
    } catch (err) {
      return { content: [{ type: "text", text: toToolErrorText(err, !summaryOnly) }], isError: true };
    }
  };
  return { getAvailableTools, callTool };
};
