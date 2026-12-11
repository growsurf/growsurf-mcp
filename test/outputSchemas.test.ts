import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TOOL_OUTPUT_SCHEMAS } from "../src/growsurf/outputSchemas.js";
import { createGrowSurfMcpServer } from "../src/index.js";

const originalFetch = globalThis.fetch;

// Tools whose output is a markdown document rather than a REST response body. They still declare
// an output schema, so their results must carry the same document as `structuredContent.markdown`.
const MARKDOWN_TOOLS = [
  "growsurf_integration_guide",
  "growsurf_agent_program_creation_eval",
  "growsurf_mobile_sdk_guide",
  "growsurf_api_library_snippets",
  "growsurf_client_snippets",
  "growsurf_embeddable_element_snippet",
  "growsurf_grsf_config_snippet",
  "growsurf_program_design_advisor",
  "growsurf_troubleshoot_referral_tracking",
];

const MARKDOWN_TOOL_ARGS: Record<string, Record<string, unknown>> = {
  growsurf_embeddable_element_snippet: { element: "form" },
  growsurf_troubleshoot_referral_tracking: { symptom: "referral_not_credited" },
};

const connectClient = async (toolSurface: "full" | "compact" = "full") => {
  const server = createGrowSurfMcpServer({
    toolSurface,
    env: {
      GROWSURF_API_KEY: "api_key",
      GROWSURF_CAMPAIGN_ID: "abc123",
    },
  });
  const client = new Client({ name: "output-schema-test-client", version: "1.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return client;
};

describe("tool output schemas", () => {
  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("advertises provider-neutral participant payout actions", () => {
    const participant = TOOL_OUTPUT_SCHEMAS.growsurf_get_participant as {
      properties: {
        payoutSettings: {
          properties: {
            requiredActions: { items: { enum: string[] } };
          };
        };
      };
    };

    expect(participant.properties.payoutSettings.properties.requiredActions.items.enum).toEqual([
      "PAYOUT_DESTINATION",
      "TAX_INFO",
    ]);
  });

  it("advertises an output schema for every listed tool", async () => {
    const client = await connectClient();
    const compactClient = await connectClient("compact");
    const tools = [...new Map([
      ...(await client.listTools()).tools,
      ...(await compactClient.listTools()).tools,
    ].map(tool => [tool.name, tool])).values()];
    await compactClient.close();
    await client.close();

    for (const tool of tools) {
      expect(tool.outputSchema, `${tool.name} must advertise an outputSchema`).toMatchObject({ type: "object" });
    }
    // A new tool has to land in the schema map too, or this fails.
    for (const name of Object.keys(TOOL_OUTPUT_SCHEMAS)) {
      expect(
        tools.some((tool) => tool.name === name),
        `schema map entry ${name} is not a listed tool`,
      ).toBe(true);
    }
    expect(Object.keys(TOOL_OUTPUT_SCHEMAS).length).toBe(tools.length);
  });

  it("returns the markdown document as structuredContent for every guidance tool", async () => {
    const client = await connectClient();
    // Arms the SDK client's structured-output validation against each advertised schema.
    await client.listTools();

    for (const name of MARKDOWN_TOOLS) {
      const result = await client.callTool({ name, arguments: MARKDOWN_TOOL_ARGS[name] ?? {} });
      expect(result.isError, `${name} should succeed`).toBeFalsy();

      const text = Array.isArray(result.content) && result.content[0]?.type === "text" ? result.content[0].text : "";
      expect(text.length, `${name} should return a document`).toBeGreaterThan(0);
      // The text block stays raw markdown, and structuredContent repeats it for the schema.
      expect(result.structuredContent, `${name} should carry structuredContent`).toMatchObject({ markdown: text });
    }
  });

  it("returns the participant auth hash as structuredContent", async () => {
    const client = await connectClient();
    await client.listTools();

    const result = await client.callTool({
      name: "growsurf_participant_auth_hash",
      arguments: { email: "richard@piedpiper.com", participantAuthSecret: "shhh" },
    });

    expect(result.isError).toBeFalsy();
    const text = Array.isArray(result.content) && result.content[0]?.type === "text" ? result.content[0].text : "";
    expect(text).toMatch(/^[a-f0-9]{64}$/);
    expect(result.structuredContent).toEqual({ hash: text });
  });

  it("keeps every output schema drift-tolerant (no required lists, no closed objects)", () => {
    const walk = (node: unknown, path: string): void => {
      if (Array.isArray(node)) {
        node.forEach((entry, index) => walk(entry, `${path}[${index}]`));
        return;
      }
      if (!node || typeof node !== "object") return;
      const record = node as Record<string, unknown>;
      expect(record.required, `${path} must not declare required`).toBeUndefined();
      expect(record.additionalProperties, `${path} must not close the object`).not.toBe(false);
      for (const [key, value] of Object.entries(record)) walk(value, `${path}.${key}`);
    };
    for (const [name, schema] of Object.entries(TOOL_OUTPUT_SCHEMAS)) walk(schema, name);
  });

  it("advertises optional email analytics on campaign and participant responses", () => {
    const campaign = TOOL_OUTPUT_SCHEMAS.growsurf_get_campaign_analytics;
    const participant = TOOL_OUTPUT_SCHEMAS.growsurf_get_participant_analytics;

    expect(campaign.properties).toHaveProperty("email");
    expect(participant.properties).toHaveProperty("email");
    expect((campaign.properties?.series as { items?: { properties?: object } }).items?.properties).toHaveProperty(
      "email",
    );
    expect((participant.properties?.series as { items?: { properties?: object } }).items?.properties).toHaveProperty(
      "email",
    );
  });

  it("advertises unique affiliate commission referrals", () => {
    const campaign = TOOL_OUTPUT_SCHEMAS.growsurf_get_campaign_analytics;
    const analytics = campaign.properties?.analytics as {
      properties?: Record<string, { description?: string }>;
    };
    const campaignSeries = campaign.properties?.series as {
      items?: { properties?: Record<string, { description?: string }> };
    };
    const previousPeriod = campaign.properties?.previousPeriod as {
      properties?: { analytics?: { properties?: Record<string, { description?: string }> } };
    };
    const participant = TOOL_OUTPUT_SCHEMAS.growsurf_get_participant_analytics;
    const participantSeries = participant.properties?.series as {
      items?: { properties?: Record<string, { description?: string }> };
    };

    expect(analytics.properties).toHaveProperty("uniqueCommissionReferrals");
    expect(analytics.properties?.uniqueCommissionReferrals.description).toMatch(/unique referred participants/i);
    expect(campaignSeries.items?.properties).toHaveProperty("uniqueCommissionReferrals");
    expect(previousPeriod.properties?.analytics?.properties).toHaveProperty("uniqueCommissionReferrals");
    expect(participantSeries.items?.properties).toHaveProperty("uniqueCommissionReferrals");
  });

  it("advertises every campaign analytics total and status breakdown", () => {
    const campaign = TOOL_OUTPUT_SCHEMAS.growsurf_get_campaign_analytics;
    const analytics = campaign.properties?.analytics as {
      properties?: Record<string, { description?: string }>;
    };
    const statusCounts = campaign.properties?.statusCounts as {
      properties?: Record<string, { properties?: Record<string, unknown> }>;
    };

    expect(Object.keys(analytics.properties ?? {})).toEqual([
      "invites",
      "impressions",
      "uniqueImpressions",
      "participants",
      "referrals",
      "referralCreditPendings",
      "referralCreditExpireds",
      "emailShares",
      "facebookShares",
      "twitterShares",
      "threadsShares",
      "blueskyShares",
      "pinterestShares",
      "linkedInShares",
      "smsShares",
      "messengerShares",
      "whatsAppShares",
      "wechatShares",
      "telegramShares",
      "qrcodeShares",
      "redditShares",
      "tumblrShares",
      "copyRefLinkShares",
      "iosNativeShares",
      "androidNativeShares",
      "totalRevenue",
      "totalCommissions",
      "totalCommissionCount",
      "uniqueCommissionReferrals",
    ]);
    expect(Object.keys(statusCounts.properties ?? {})).toEqual([
      "currencyISO",
      "rewardStatus",
      "affiliateStatus",
      "commissionStatus",
      "payoutStatus",
    ]);
    expect(Object.keys(statusCounts.properties?.commissionStatus?.properties ?? {})).toEqual([
      "pending",
      "approved",
      "paid",
      "reversed",
    ]);
    expect(Object.keys(statusCounts.properties?.payoutStatus?.properties ?? {})).toEqual([
      "upcoming",
      "queued",
      "issued",
      "failed",
      "reversed",
      "attention",
    ]);
  });

  it("uses Campaign Reward terminology for earned rewards", () => {
    const advertised = JSON.stringify(TOOL_OUTPUT_SCHEMAS.growsurf_get_participant);

    expect(advertised).toContain("Campaign Reward");
    expect(advertised).not.toMatch(/program-level reward config|program reward/i);
    expect(advertised).not.toMatch(/anti-fraud matching/i);
  });

  it("advertises cancelled participant rewards", () => {
    const participant = TOOL_OUTPUT_SCHEMAS.growsurf_get_participant;
    const rewards = participant.properties?.rewards as {
      items?: { properties?: Record<string, unknown> };
    };
    const status = rewards.items?.properties?.status as { enum?: unknown[]; description?: string };

    expect(status.enum).toEqual(["PENDING", "FULFILLED", "CANCELLED"]);
    expect(status.description).toMatch(/unpaid.*Lead reward.*reversed/i);
  });

  it("advertises referral reward events on reward reads and writes", async () => {
    const rewardList = TOOL_OUTPUT_SCHEMAS.growsurf_list_campaign_rewards;
    const reward = (rewardList.properties?.rewards as { items?: { properties?: Record<string, unknown> } }).items;
    const event = reward?.properties?.event as { enum?: unknown[]; description?: string };

    expect(event.enum).toEqual(["LEAD", "CONVERSION"]);
    expect(event.description).toContain("referred signup");
    expect(event.description).toContain("qualifying action");

    const client = await connectClient();
    try {
      const { tools } = await client.listTools();
      for (const name of ["growsurf_create_campaign_reward", "growsurf_update_campaign_reward"]) {
        const tool = tools.find((candidate) => candidate.name === name);
        const inputEvent = tool?.inputSchema.properties?.event as { enum?: unknown[]; description?: string };
        expect(inputEvent.enum, name).toEqual(["LEAD", "CONVERSION"]);
        expect(inputEvent.description, name).toContain("referred signup");
        expect(inputEvent.description, name).toContain("qualifying action");
        expect(inputEvent.description, name).toContain("later custom conversion trigger");

        const commissionStructure = (tool?.inputSchema.properties as Record<string, unknown>)
          ?.commissionStructure as {
            allOf?: Array<Record<string, unknown>>;
            properties?: Record<string, { description?: string; minimum?: number }>;
          };
        expect(commissionStructure.properties?.event.description, `${name}.commissionStructure.event`).toMatch(
          /`LEAD`.*`FIXED`/,
        );
        expect(commissionStructure.properties?.amount.minimum, `${name}.commissionStructure.amount`).toBe(1);
        expect(commissionStructure.allOf, `${name}.commissionStructure`).toEqual([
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
        ]);
      }
    } finally {
      await client.close();
    }
  });

  it("rejects invalid Lead commission inputs before calling the API", async () => {
    globalThis.fetch = vi.fn(async () => new Response("{}", { status: 200 })) as typeof fetch;
    const client = await connectClient();

    try {
      const percentLead = await client.callTool({
        name: "growsurf_create_campaign_reward",
        arguments: {
          type: "AFFILIATE",
          commissionStructure: { event: "LEAD", type: "PERCENT", percent: 10 },
        },
      });
      const zeroAmountLead = await client.callTool({
        name: "growsurf_create_campaign_reward",
        arguments: {
          type: "AFFILIATE",
          commissionStructure: { event: "LEAD", type: "FIXED", amount: 0, amountISO: "USD" },
        },
      });
      const missingAmountLead = await client.callTool({
        name: "growsurf_create_campaign_reward",
        arguments: {
          type: "AFFILIATE",
          commissionStructure: { event: "LEAD", type: "FIXED", amountISO: "USD" },
        },
      });

      expect(percentLead.isError).toBe(true);
      expect(zeroAmountLead.isError).toBe(true);
      expect(missingAmountLead.isError).toBe(true);
      expect(globalThis.fetch).not.toHaveBeenCalled();
    } finally {
      await client.close();
    }
  });

  it("describes reward tax character without overriding Commission treatment", async () => {
    const rewardList = TOOL_OUTPUT_SCHEMAS.growsurf_list_campaign_rewards;
    const reward = (rewardList.properties?.rewards as { items?: { properties?: Record<string, unknown> } }).items;
    const value = reward?.properties?.value as {
      properties?: Record<string, { description?: string }>;
    };
    const outputDescription = value.properties?.taxCharacter.description ?? "";

    expect(outputDescription).toMatch(/reason the recipient earns the reward/i);
    expect(outputDescription).toMatch(/configurable non-commission rewards/i);
    expect(outputDescription).toMatch(/inherits the program's confirmed treatment/i);
    expect(outputDescription).toMatch(/Commission rewards always use `NONEMPLOYEE_SERVICES`/);
    expect(outputDescription).not.toMatch(/no override is configured/i);

    const client = await connectClient();
    try {
      const { tools } = await client.listTools();
      for (const name of ["growsurf_create_campaign_reward", "growsurf_update_campaign_reward"]) {
        const tool = tools.find((candidate) => candidate.name === name);
        const advertised = JSON.stringify(tool?.inputSchema);
        expect(advertised).toMatch(/reason the recipient earns the reward/i);
        expect(advertised).toMatch(/configurable non-commission rewards/i);
        expect(advertised).toMatch(/inherits the program's confirmed treatment/i);
        expect(advertised).toMatch(/Commission rewards always use `NONEMPLOYEE_SERVICES`/);
        expect(advertised).toMatch(/Commission rewards have no referred-friend side/i);
        expect(advertised).toMatch(/GrowSurf clears these settings/i);
        expect(advertised).not.toMatch(/clears the reward-level override/i);
      }
    } finally {
      await client.close();
    }
  });

  it("documents commission money inputs in minor currency units", async () => {
    const client = await connectClient();
    try {
      const { tools } = await client.listTools();
      for (const name of ["growsurf_create_campaign_reward", "growsurf_update_campaign_reward"]) {
        const tool = tools.find((candidate) => candidate.name === name);
        const commissionStructure = (tool?.inputSchema.properties as Record<string, unknown>)
          ?.commissionStructure as { properties?: Record<string, { description?: string }> };

        for (const field of ["amount", "maxAmount", "introAmount"]) {
          expect(commissionStructure.properties?.[field]?.description, `${name}.${field}`).toMatch(
            /minor currency units/i,
          );
          expect(commissionStructure.properties?.[field]?.description, `${name}.${field}`).toContain("10000");
        }
      }
    } finally {
      await client.close();
    }
  });

  it("documents origin authorization on installation tools", async () => {
    const installation = TOOL_OUTPUT_SCHEMAS.growsurf_get_campaign_installation;
    const properties = installation.properties as Record<string, { description?: string }>;

    expect(properties.shareUrl.description).toMatch(/set.*before.*allowedUrls/i);
    expect(properties.allowedUrls.description).toContain("http://localhost:3000");
    expect(properties.allowedUrls.description).toContain("403");

    const client = await connectClient();
    try {
      const { tools } = await client.listTools();
      const update = tools.find((candidate) => candidate.name === "growsurf_update_campaign_installation");
      expect(update?.description).toContain("shareUrl");
      expect(update?.description).toContain("allowedUrls");
      expect(update?.description).toContain("403");

      const fields = update?.inputSchema.properties?.fields as
        | {
            properties?: {
              shareUrl?: { description?: string };
              signup?: { properties?: { url?: { description?: string } } };
            };
          }
        | undefined;
      expect(fields?.properties?.shareUrl?.description).toMatch(/Share URL/i);
      expect(fields?.properties?.signup?.properties?.url?.description).toMatch(/custom signup form/i);
      expect(fields?.properties?.signup?.properties?.url?.description).toMatch(/not.*shareUrl/i);
    } finally {
      await client.close();
    }
  });

  it("distinguishes referral-credit and dashboard reward statuses", () => {
    const campaign = TOOL_OUTPUT_SCHEMAS.growsurf_get_campaign_analytics;
    const participant = TOOL_OUTPUT_SCHEMAS.growsurf_get_participant_analytics;
    const analytics = campaign.properties?.analytics as {
      properties?: Record<string, { description?: string }>;
    };
    const statusCounts = campaign.properties?.statusCounts as {
      properties?: {
        rewardStatus?: { properties?: Record<string, { description?: string }> };
      };
    };
    const rewardStatus = statusCounts.properties?.rewardStatus?.properties ?? {};
    const participantAnalytics = participant.properties?.analytics as {
      properties?: {
        rewardStatus?: { properties?: Record<string, { description?: string }> };
      };
    };
    const participantRewardStatus = participantAnalytics.properties?.rewardStatus?.properties ?? {};

    expect(analytics.properties?.referralCreditPendings.description).toMatch(/not yet been awarded/i);
    expect(Object.keys(rewardStatus)).toEqual(["unapproved", "unfulfilled", "completed"]);
    expect(Object.keys(participantRewardStatus)).toEqual(["unapproved", "unfulfilled", "completed"]);
  });

  it("advertises every participant sign-in field on the campaign Design response", () => {
    const design = TOOL_OUTPUT_SCHEMAS.growsurf_get_campaign_design;
    const login = design.properties?.login as { properties?: Record<string, unknown> };

    expect(Object.keys(login.properties ?? {})).toEqual([
      "heading",
      "description",
      "fieldLabel",
      "fieldPlaceholder",
      "buttonText",
      "successHeading",
      "successBody",
      "resendPrompt",
      "resend",
      "resent",
      "invalidEmail",
      "cooldown",
      "serverError",
      "invalidLink",
      "verificationHeading",
      "verificationDescription",
      "verificationSuccessBody",
    ]);
  });

  it("advertises the exact participant avatar style contract", () => {
    const design = TOOL_OUTPUT_SCHEMAS.growsurf_get_campaign_design;
    const participantAvatarStyle = design.properties?.participantAvatarStyle as {
      enum?: unknown[];
      description?: string;
    };

    expect(participantAvatarStyle.enum).toEqual(["CHARACTERS", "INITIALS", "ANIMALS", "GRADIENT"]);
    expect(participantAvatarStyle.description).toMatch(/missing or unknown.*`INITIALS`/i);
  });

  it("advertises the Claim Offer Popup design and email fields", () => {
    const design = TOOL_OUTPUT_SCHEMAS.growsurf_get_campaign_design;
    const referredExperience = design.properties?.referredExperience as {
      properties?: Record<string, { enum?: unknown[] }>;
    };
    const theme = design.properties?.theme as { properties?: Record<string, unknown> };
    const emails = TOOL_OUTPUT_SCHEMAS.growsurf_get_campaign_emails;

    expect(referredExperience.properties).toHaveProperty("isOfferPopupEnabled");
    expect(referredExperience.properties?.offerPopupPlacement.enum).toEqual([
      "CENTER",
      "BOTTOM",
      "BOTTOM_RIGHT",
      "BOTTOM_LEFT",
      "TOP",
    ]);
    expect(theme.properties).toHaveProperty("referredExperienceOfferPopup");
    expect(emails.properties).toHaveProperty("offerClaimed");
  });

  it("advertises payout-destination confirmation page copy on the campaign Design response", () => {
    const design = TOOL_OUTPUT_SCHEMAS.growsurf_get_campaign_design;
    const confirmation = design.properties?.payoutDestinationConfirmation as {
      properties?: Record<string, { type?: unknown; maxLength?: number; properties?: Record<string, unknown> }>;
    };

    expect(Object.keys(confirmation.properties ?? {})).toEqual([
      "headline",
      "description",
      "emailLabel",
      "emailPlaceholder",
      "emailAgainLabel",
      "emailAgainPlaceholder",
      "legalNameLabel",
      "legalNamePlaceholder",
      "legalTypeLabel",
      "legalTypeIndividual",
      "legalTypeBusiness",
      "button",
      "success",
      "claimPending",
      "errorMessages",
    ]);

    const expectedLengths = {
      headline: 255,
      description: 500,
      emailLabel: 255,
      emailPlaceholder: 255,
      emailAgainLabel: 255,
      emailAgainPlaceholder: 255,
      legalNameLabel: 255,
      legalNamePlaceholder: 255,
      legalTypeLabel: 255,
      legalTypeIndividual: 255,
      legalTypeBusiness: 255,
      button: 255,
      success: 500,
      claimPending: 500,
    };
    for (const [field, maxLength] of Object.entries(expectedLengths)) {
      expect(confirmation.properties?.[field]).toMatchObject({ type: ["string", "null"], maxLength });
    }

    const errors = confirmation.properties?.errorMessages.properties as Record<
      string,
      { type?: unknown; maxLength?: number; description?: string }
    >;
    expect(Object.keys(errors)).toEqual([
      "invalidEmail",
      "emailMismatch",
      "tokenExpired",
      "tokenUsed",
      "alreadyConfirmed",
      "generic",
    ]);
    for (const error of Object.values(errors)) {
      expect(error).toMatchObject({ type: ["string", "null"], maxLength: 255 });
    }
    expect(design.description).toMatch(/omitted when no confirmation fields are stored/i);
    expect(errors.generic.description).toMatch(/provider-neutral/i);
  });

  it("advertises every payout-readiness email on the campaign Emails response", () => {
    const emails = TOOL_OUTPUT_SCHEMAS.growsurf_get_campaign_emails;
    const templates = emails.properties as Record<string, { description?: string }>;

    // The payout destination confirmation gates whether a participant can be paid, so an agent
    // reading this response has to be told the template exists and which providers it covers.
    expect(templates).toHaveProperty("payoutDestinationConfirmation");
    expect(templates.payoutDestinationConfirmation.description).toMatch(/PayPal/);
    expect(templates.payoutDestinationConfirmation.description).toMatch(/Wise/);
    expect(templates.payoutDestinationConfirmation.description).toMatch(/\{\{payoutDestinationConfirmationLink\}\}/);
    expect(templates).toHaveProperty("payoutDestinationChanged");
    expect(templates.payoutDestinationChanged.description).toMatch(/\{\{payoutDestinationMaskedEmail\}\}/);
  });

  it("no longer advertises the retired PayPal email confirmation template", async () => {
    const emails = TOOL_OUTPUT_SCHEMAS.growsurf_get_campaign_emails;
    const templates = emails.properties as Record<string, unknown>;

    // The template is not customizable anymore. Payout confirmation copy lives on
    // `payoutDestinationConfirmation`, so nothing on this surface may point agents at the old key.
    expect(templates).not.toHaveProperty("paypalEmailConfirmation");
    expect(templates).toHaveProperty("payoutDestinationConfirmation");

    const client = await connectClient();
    try {
      const tools = await client.listTools();
      const advertised = JSON.stringify(tools.tools);
      expect(advertised).not.toMatch(/paypalEmailConfirmation/i);
      expect(advertised).not.toMatch(/PayPal confirm/i);
    } finally {
      await client.close();
    }
  });

  it("advertises editable affiliate invite and application-status emails", () => {
    const emails = TOOL_OUTPUT_SCHEMAS.growsurf_get_campaign_emails;
    const templates = emails.properties as Record<string, { description?: string }>;

    expect(templates).toHaveProperty("inviteAffiliate");
    expect(templates.inviteAffiliate.description).toMatch(/\{\{affiliateInviteLink\}\}/);
    expect(templates.inviteAffiliate.description).toMatch(/Promotional/);
    expect(templates.inviteAffiliate.description).toMatch(/toggle can be changed/);
    expect(templates.settings.description).toMatch(/unsubscribeAffiliateInvite/);
    expect(templates).toHaveProperty("affiliateApplicationStatusLink");
    expect(templates.affiliateApplicationStatusLink.description).toMatch(/\{\{applicationStatusLink\}\}/);
  });

  it("preserves API fields and delivers reward evidence to structured-only clients", async () => {
    const participant = {
      id: "part_1",
      email: "richard@piedpiper.com",
      firstName: "Richard",
      referralCount: 2,
      monthlyReferralCount: 1,
      rank: 5,
      monthlyRank: 2,
      shareUrl: "https://piedpiper.com?grsf=richard-part1",
      referralStatus: "CREDIT_AWARDED",
      rewards: [{ id: "prew_1", rewardId: "crew_1", status: "FULFILLED" }],
      metadata: { company: "Pied Piper" },
      payoutSettings: { requiredActions: [] },
    };
    globalThis.fetch = vi.fn(
      async () =>
        new Response(JSON.stringify(participant), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    ) as typeof fetch;

    const client = await connectClient();
    // Listing tools first arms the SDK client's built-in structured-output validation, so this
    // call also proves the result conforms to the advertised schema.
    await client.listTools();
    const result = await client.callTool({
      name: "growsurf_get_participant",
      arguments: { participantEmail: "richard@piedpiper.com" },
    });

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual({ ...participant, rewardEvidence: expect.objectContaining({ basis: "this_response_only", deliveryStatus: "unknown" }) });
    const text = Array.isArray(result.content) && result.content[0]?.type === "text" ? result.content[0].text : "";
    expect(text).toBe(JSON.stringify(participant));
    expect(JSON.parse(text)).toEqual(participant);
    const guidance = Array.isArray(result.content) && result.content[1]?.type === "text" ? result.content[1].text : "";
    expect(result.structuredContent?.rewardEvidence).toEqual(JSON.parse(guidance));
    expect(JSON.parse(guidance)).toMatchObject({ approvalPolicy: "unknown", automaticFulfillmentMarking: null });
  });

  it("returns structuredContent on both webhook_normalize outcomes", async () => {
    const client = await connectClient();
    await client.listTools();

    const valid = await client.callTool({
      name: "growsurf_webhook_normalize",
      arguments: { payload: { event: "NEW_PARTICIPANT_ADDED", createdAt: 1719792000000, data: { id: "part_1" } } },
    });
    expect(valid.isError).toBeFalsy();
    expect(valid.structuredContent).toMatchObject({ ok: true, envelope: { event: "NEW_PARTICIPANT_ADDED" } });

    const invalid = await client.callTool({
      name: "growsurf_webhook_normalize",
      arguments: { payload: { event: "NEW_PARTICIPANT_ADDED" } },
    });
    expect(invalid.isError).toBeFalsy();
    expect(invalid.structuredContent).toMatchObject({ ok: false });
  });
});

// Public contract: a successful MCP deletion retains the pending receipt through structured output.
it("returns pending analytics erasure from HTTP 202 through the MCP tool", async () => {
  const body = { summary: { total: 1, deletedCount: 1, notFoundCount: 0, duplicateCount: 0, errorCount: 0 },
    results: [{ index: 0, identifier: "participant", participantId: "participant", status: "DELETED", email: null }],
    analyticsErasure: { status: "pending", operationId: "receipt" } };
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(body), {
    status: 202, headers: { "content-type": "application/json" },
  }));
  globalThis.fetch = fetchMock as typeof fetch;
  const client = await connectClient();
  try {
    await client.listTools();
    const result = await client.callTool({ name: "growsurf_bulk_delete_participants",
      arguments: { participants: ["participant"] } });
    expect(result.structuredContent).toEqual(body);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  } finally {
    await client.close();
    globalThis.fetch = originalFetch;
  }
});
