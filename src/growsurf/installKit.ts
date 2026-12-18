import { z } from "zod";
import { htmlScriptString } from "./snippetLiterals.js";

/**
 * Minimal env shape the install-kit renderers need, decoupled from the MCP
 * server's `Env`. Other CommonJS consumers can render an install kit by importing
 * this module directly, so it must not depend on MCP internals.
 *
 * Fields are `string | undefined` (not bare `?: string`) so callers can pass
 * values straight from a parsed environment under `exactOptionalPropertyTypes`.
 */
export type InstallKitEnv = {
  campaignId?: string | undefined;
  /** @deprecated Ignored; webhook verification belongs on your backend. */
  webhookToken?: string | undefined;
  /** @deprecated Ignored; production signing belongs on your backend. */
  participantAuthSecret?: string | undefined;
};

/**
 * Options for {@link renderInstallKit}. `campaignId` is required and is baked
 * into the rendered markdown literally (never a placeholder).
 */
export type RenderInstallKitOptions = {
  /** The real, public campaign id. Baked into the output literally. */
  campaignId: string;
  /** Which program flows to document. Defaults to "both". */
  programType?: "referral" | "affiliate" | "both";
  /** Whether participant auto-auth guidance is included. Defaults to false. */
  participantAuthEnabled?: boolean;
  /** Referral trigger model. Defaults to "signup_plus_qualifying_action". */
  referralTrigger?: "signup" | "signup_plus_qualifying_action";
  /** Whether to add single-page-app reinit notes. Defaults to false. */
  singlePageApp?: boolean;
  /** @deprecated Ignored. Configure a webhook signing secret on your backend. */
  webhookToken?: string;
  /** @deprecated Ignored. Keep production signing secrets on your backend. */
  participantAuthSecret?: string;
};

/**
 * Guided, happy-path integration plan renderer.
 */
export const integrationGuideInputSchema = z.object({
  programType: z.enum(["referral", "affiliate", "both"]).default("both"),
  participantAuthEnabled: z.boolean().default(false),
  referralTrigger: z.enum(["signup", "signup_plus_qualifying_action"]).default("signup_plus_qualifying_action"),
  singlePageApp: z.boolean().default(false),
  // Legacy choices stay parseable but never weaken the generated verification guidance.
  webhookSecurity: z.enum(["signature", "token_in_url", "none"]).default("signature"),
});

export const renderIntegrationGuide = (
  input: z.infer<typeof integrationGuideInputSchema>,
  env: InstallKitEnv = {},
  formatToolReferences: (text: string) => string = (text) => text,
  includeMcpTools = true,
) => {
  const campaignId = env.campaignId ?? "YOUR_CAMPAIGN_ID";

  const sections: string[] = [];

  sections.push(
    [
      "## GrowSurf integration guide (happy path)",
      "",
      `- **Campaign ID**: \`${campaignId}\``,
      "- **Universal Code**: install the program-specific snippet from GrowSurf (Program Editor → Installation).",
      "",
    ].join("\n"),
  );

  sections.push(
    [
      "### 1) Install GrowSurf Universal Code",
      "",
      "- Before patching configuration, fetch and review the starter Design, Emails, Options, Installation, and GrowSurf Window content. GrowSurf creates useful defaults for the program type, including Window copy, email templates, landing/referred-friend content, and share settings.",
      "- Preserve that starter content unless the user asks for a specific change. Patch only the fields that need to change for the user's program.",
      "- Paste the **GrowSurf Universal Code** into your site `<head>` (per GrowSurf docs).",
      "- Ensure your site origin matches the **Share URL / Signup URL** configured in GrowSurf.",
      "",
    ].join("\n"),
  );

  if (input.participantAuthEnabled) {
    sections.push(
      [
        "### 2) Participant authentication (optional but common)",
        "",
        "- Enable **Participant authentication/login** in GrowSurf and generate a **Participant Auth Secret**.",
        "- On your server, compute:",
        "  - `hash = HMAC_SHA256(participantAuthSecret, email).hex`",
        "- Then initialize GrowSurf on the client with `{ email, hash }`.",
        "",
        formatToolReferences("For testing, call `growsurf_participant_auth_hash` with an explicit test `participantAuthSecret`. For production, authenticate the user and sign on your backend; never send production secrets through MCP."),
        "",
      ].join("\n"),
    );
  }

  if (input.programType === "referral" || input.programType === "both") {
    sections.push(
      [
        "### 3) Referral program flow",
        "",
        "- **On signup**: add the participant.",
        "  - Client-side option: `growsurf.addReferredParticipant({ email, firstName, lastName, ...metadata })` for referral-only signup tracking, or `growsurf.addParticipant(...)` when every signup should join GrowSurf.",
        "  - Server-side option: call GrowSurf REST **Add Participant** and pass `referredBy` when you have it.",
        "",
        "- **If your referral trigger is “Sign up + Qualifying Action”**:",
        "  - When the user completes the qualifying action (purchase, activation, etc.), call **Trigger Referral**.",
        "",
        `- **Your configured trigger**: \`${input.referralTrigger}\``,
        "",
        "- **If the qualifying action is a purchase** and the stack uses Stripe, Chargebee, or Recurly, recommend connecting that billing integration so referred purchases are tracked automatically (see the \"Connect integrations\" section below).",
        "",
        includeMcpTools ? "MCP tools you’ll likely use:" : "",
        formatToolReferences("- `growsurf_add_participant`"),
        formatToolReferences("- `growsurf_trigger_referral` (only needed for `signup_plus_qualifying_action`)"),
        formatToolReferences(includeMcpTools
          ? "- `growsurf_get_campaign` (to inspect rewards/type quickly)"
          : "- `growsurf_list_campaign_rewards`"),
        "",
      ].join("\n"),
    );
  }

  if (input.programType === "affiliate" || input.programType === "both") {
    sections.push(
      [
        "### 4) Affiliate program flow",
        "",
        formatToolReferences("- **Before signup**: read `affiliateApplicationMode` with `growsurf_get_campaign_options` and review the configured GrowSurf Program Page and application copy."),
        "- **Public applicants**:",
        "  - `OPEN_ENROLLMENT`: use the participant-facing GrowSurf signup flow. For native direct signup with configured Terms, show the Terms and send `termsAccepted` only after consent.",
        "  - `MANUAL_REVIEW` or `AUTO_APPROVE`: send applicants through the configured GrowSurf Program Page. Do not call trusted REST Add Participant for a public application.",
        formatToolReferences("- **Trusted direct enrollment**: use `growsurf_add_participant` with `isAffiliate: true` only when the customer intentionally enrolls a known affiliate. Set `isAffiliate: false` when intentionally creating a non-affiliate participant."),
        "- **On sale/payment event** for a referred customer: record a transaction via GrowSurf REST.",
        "  - Use `invoiceId` / `chargeId` / `paymentIntentId` / etc. to ensure idempotency.",
        "  - Use webhooks to know when commissions are added.",
        "",
        "- **Automate sale tracking**: if they use Stripe, recommend connecting it so referred sales are recorded automatically instead of you calling record-sale (see the \"Connect integrations\" section below).",
        "- **Pay commissions**: recommend connecting PayPal or Wise based on the customer's payout workflow (see the \"Connect integrations\" section below).",
        "",
        includeMcpTools ? "MCP tools you’ll likely use:" : "",
        formatToolReferences("- `growsurf_get_campaign_options`"),
        formatToolReferences("- `growsurf_add_participant`"),
        formatToolReferences("- `growsurf_record_sale`"),
        formatToolReferences("- `growsurf_webhook_normalize`"),
        "",
      ].join("\n"),
    );
  }

  if (input.programType === "referral" || input.programType === "both") {
    sections.push(
      [
        "### Upfront discounts for referred friends",
        "",
        "- If your campaign has **referred reward upfront** enabled, referred visitors can receive a discount code before completing the qualifying action.",
        "- Works with Stripe, Chargebee, or Recurly — GrowSurf auto-creates a coupon/promotion code on the connected platform.",
        "- For custom integrations (no Stripe/Chargebee/Recurly), use the JS SDK:",
        "  - `growsurf.validateReferrer()` — returns `Promise<boolean>`, confirms the referrer is valid without exposing participant data.",
        "  - `growsurf.addReferredParticipant()` — validates the referrer and adds a participant only when the referral is valid.",
        "  - `growsurf.getUpfrontDiscount(integrationType?)` — returns `{ integration, promotionCode, couponId }` or `null`.",
        "",
        "MCP tools you'll likely use:",
        formatToolReferences("- `growsurf_client_snippets` (includes upfront discount code examples)"),
        "",
      ].join("\n"),
    );
  }

  // Recommend only integrations available on the current program type. Chargebee, Recurly, and
  // Tango Card are referral-only; Wise is affiliate-only. "both" keeps the general list with
  // explicit program-type qualifiers.
  const isAffiliateOnly = input.programType === "affiliate";
  const isReferralOnly = input.programType === "referral";
  const portalLabel = isAffiliateOnly
    ? "affiliate portal"
    : isReferralOnly
      ? "referral portal"
      : "referral or affiliate portal";

  const stackMoneyBullets = isAffiliateOnly
    ? [
        "- **Billing / payments**: if the code uses Stripe (SDK, webhooks, checkout), recommend connecting it so referred sales are recorded automatically instead of manual record-sale calls. Raise it at the sale-tracking step.",
        "- **Payouts**: recommend PayPal or Wise to pay affiliate commissions, based on the customer's payout workflow. Raise it once commissions start flowing.",
      ]
    : isReferralOnly
      ? [
          "- **Billing / payments**: if the code uses Stripe, Chargebee, or Recurly (SDK, webhooks, checkout), recommend connecting it. It tracks referred purchases automatically and auto-applies upfront-discount coupons for referred friends. Raise it at the qualifying-action step.",
          "- **Gift-card rewards**: if the program sends gift cards, recommend Tango Card. Raise it when setting up rewards.",
        ]
      : [
          "- **Billing / payments**: if the code uses Stripe (any program) or Chargebee / Recurly (referral programs only), recommend connecting it. It tracks referred purchases automatically and, on referral programs, auto-applies upfront-discount coupons. Raise it at the qualifying-action or sale-tracking step.",
          "- **Payouts & rewards**: recommend PayPal or Wise for affiliate commissions (Wise is affiliate-only). For referral programs that send gift-card rewards, recommend Tango Card. Raise it once rewards or commissions start flowing.",
        ];

  const stackKeyExamples = isAffiliateOnly
    ? "`stripe`, `paypal`, `wisecom`, `mailchimp`, `salesforce`, or `googleanalytics`"
    : isReferralOnly
      ? "`stripe`, `tangoCard`, `mailchimp`, `salesforce`, or `googleanalytics`"
      : "`stripe`, `paypal`, `wisecom`, `tangoCard`, `mailchimp`, `salesforce`, or `googleanalytics`";

  const connectSection = [
    "### Connect integrations (recommend based on the user's stack)",
    "",
    "Integrations are connected in the GrowSurf dashboard, not through the API. GrowSurf can't link a Stripe, PayPal, or other account for the user. Your job: read the user's codebase and stack, recommend the ones that clearly fit, and hand over the link that opens each. Recommend, don't just ask, and suggest the one to three that match rather than the whole catalog.",
    "",
    "How to read the stack and what to suggest:",
    "",
    ...stackMoneyBullets,
    "- **CRM (B2B signals)**: if it's B2B or you see Salesforce or HubSpot, suggest connecting it to sync participants and referral events into their pipeline.",
    `- **Email / ESP**: if you see Mailchimp, Klaviyo, ActiveCampaign, Kit (formerly ConvertKit), Customer.io, and the like, offer to pipe referral events into it. Good moment: right after the ${portalLabel} and signup flow work.`,
    "- **Analytics & ads**: if the app already loads Google Analytics, Segment, Mixpanel, Amplitude, or a Google/Meta/LinkedIn pixel, offer to send referral events there for attribution.",
    "- **No clear signal**: ask which of the above they want, or point them to Zapier, Make, or a raw webhook to connect anything else.",
    "",
    `Give the user the link that opens an integration's connect panel for program \`${campaignId}\`:`,
    "",
    `\`https://app.growsurf.com/editor/${campaignId}/options/integrations?integration=<key>\``,
    "",
    "`<key>` is the integration's id, for example " +
      stackKeyExamples +
      (formatToolReferences(". A few are camelCase (`constantContact`, `helpScout`). Or call the MCP tool `growsurf_get_integration_connect_link` with an integration key to get the exact link and label back; it also lists every supported key.") || "."),
    "",
  ];

  if (!isAffiliateOnly && !isReferralOnly) {
    connectSection.push(
      "Tango Card, Tremendous, Bask Health, CareValidate, MD Integrations, Lithos, and Telegra apply to referral programs only (they're hidden on affiliate programs).",
      "Wise applies to affiliate programs only.",
      "",
    );
  }

  sections.push(connectSection.join("\n"));

  sections.push(
    [
      "### 5) Webhooks (recommended)",
      "",
      "- Configure a webhook URL in GrowSurf (Program Editor → Options → Webhooks).",
      "- For `PARTICIPANT_REACHED_A_GOAL`, deliver only when `data.reward.approved` is `true`. `data.participant` is the recipient. Read `data.reward.metadata`: use `rewardAmount` when `data.reward.isReferrer` is `true`; for the friend, use `referredRewardAmount` when present, otherwise `rewardAmount`. A present but invalid friend amount requires review. Use `data.reward.currencyISO`, the currency saved with the earned reward; missing saved currency requires review. Do not use current program settings.",
      "- Claim `data.campaign.id` plus `data.reward.id` atomically before delivery. Pass that key to the provider when supported, save the successful result, and check the provider before retrying an uncertain delivery. Do not mark an unapproved event as delivered. The normalization key identifies event deliveries; it is not a reward-delivery key. `data.reward.rewardId` identifies the shared reward configuration, not an earned reward.",
      "",
      "#### Webhook security",
      "",
      "- Configure a write-only `secret` on the webhook in GrowSurf and store the same secret on your backend.",
      "- Verify `GrowSurf-Signature` before processing an event. Parse `ts` (Unix milliseconds) and `v` from the header.",
      "- Compute HMAC-SHA256 with your webhook secret over `ts + \".\" + raw request body`. Compare the result with `v` using a constant-time comparison.",
      "- Reject missing or invalid signatures and timestamps outside your allowed tolerance, including future timestamps. Do not parse and reserialize the body before verification.",
      "- Keep secrets out of webhook URLs. URLs can appear in logs and support captures.",
      "- After verification, validate the payload and deduplicate events before changing your data.",
      "",
      "Optional reference for the account owner: [GrowSurf webhook verification](https://docs.growsurf.com/developer-tools/webhooks/securing-your-webhooks) requires sign-in. The verification instructions above are complete; an agent does not need a docs session.",
      "",
      formatToolReferences("`growsurf_webhook_normalize` validates the payload shape and suggests an idempotency key. It does not verify signatures or authenticate requests."),
      "",
    ].join("\n"),
  );

  if (input.singlePageApp) {
    sections.push(
      [
        "### 6) Single Page Apps",
        "",
        "- If you’re an SPA and you re-render/auth changes without full reload, you may need to reinitialize GrowSurf using `growsurf.init()` when the user logs in/out.",
        "",
      ].join("\n"),
    );
  }

  if (includeMcpTools) sections.push(
    [
      "### 7) What this MCP server does / does not do",
      "",
      "- It **calls GrowSurf REST** for happy-path server-side actions (campaign, add participant, trigger referral, record sale).",
      "- It **guides implementation** for web, backend, native iOS/Android SDK 0.10.7, and React Native SDK 0.3.4 paths.",
      formatToolReferences("- It **advises on program design** with `growsurf_program_design_advisor` and **diagnoses tracking, reward, and email problems** symptom-first with `growsurf_troubleshoot_referral_tracking`."),
      formatToolReferences("- For native or React Native mobile apps, use `growsurf_mobile_sdk_guide` for Mobile SDK, attribution, `trackShare`, and native GrowSurf Window examples."),
      "- It **helps compute participant-auth hashes** and create participant-scoped mobile SDK tokens.",
      formatToolReferences("- For broader production REST API coverage, use `growsurf_api_library_snippets` and the official GrowSurf API Libraries: https://growsurf.com/developers/"),
      formatToolReferences("- It **links to the dashboard** to connect integrations (Stripe, PayPal, Mailchimp, and more) via `growsurf_get_integration_connect_link`; the connection itself is set up in the dashboard, not via API."),
      "- It **does not** embed the Universal Code for you (you copy that snippet from GrowSurf).",
      "- It **does not** host a webhook endpoint (you run that in your app), but it can normalize/validate payloads.",
      "",
    ].join("\n"),
  );

  return sections.join("\n");
};

export const clientSnippetsSchema = z.object({
  programType: z.enum(["referral", "affiliate", "both"]).default("both"),
  participantAuthEnabled: z.boolean().default(false),
  referralTrigger: z.enum(["signup", "signup_plus_qualifying_action"]).default("signup_plus_qualifying_action"),
  singlePageApp: z.boolean().default(false),
  includeEmbeddableElements: z.boolean().default(true),
  includeGrowSurfWindow: z.boolean().default(true),
  includeUnreadBadge: z.boolean().default(true),
  includeEventSubscriptions: z.boolean().default(false),
});

export const embeddableElementSchema = z.object({
  element: z.enum(["form", "invite", "rewards", "referral_status", "referral_summary", "affiliate_summary", "commissions", "payouts"]),
  withAuthAttributes: z.boolean().default(false),
  participant: z
    .object({
      email: z.string().min(3),
      firstName: z.string().min(1).optional(),
      lastName: z.string().min(1).optional(),
    })
    .optional(),
});

export const grsfConfigSnippetSchema = z
  .object({
    /**
     * If true, outputs campaignId as the literal string "REPLACE_WITH_CAMPAIGN_ID"
     * to match GrowSurf's docs snippet format.
     */
    useCampaignIdPlaceholder: z.boolean().default(true),
    /**
     * Only used when useCampaignIdPlaceholder is false.
     * If omitted, we'll default to GROWSURF_CAMPAIGN_ID from env.
     */
    campaignId: z.string().min(1).optional(),
    /**
     * If true, outputs window.grsfConfig as enabled (not commented) using email/hash.
     * If false, outputs the docs-style commented block with placeholder values.
     */
    enableParticipantAutoAuth: z.boolean().default(false),
    email: z.string().min(3).optional(),
    hash: z.string().min(32).optional(),
    affiliateJoin: z.boolean().default(false),
    /**
     * GrowSurf's docs snippet includes the comment header above the auto-auth block.
     */
    includeAutoAuthCommentHeader: z.boolean().default(true),
  })
  .refine((v) => !v.enableParticipantAutoAuth || Boolean(v.email), {
    path: ["email"],
    message: "Required when `enableParticipantAutoAuth` is true.",
  })
  .refine((v) => !v.enableParticipantAutoAuth || Boolean(v.hash), {
    path: ["hash"],
    message: "Required when `enableParticipantAutoAuth` is true. Get it from `growsurf_participant_auth_hash`.",
  });

export const renderClientSnippets = (
  input: z.infer<typeof clientSnippetsSchema>,
  env: InstallKitEnv = {},
  formatToolReferences: (text: string) => string = (text) => text,
) => {
  const lines: string[] = [];

  lines.push("## GrowSurf client-side snippets");
  lines.push("");
  lines.push("- Prereq: install your **GrowSurf Universal Code** on the page.");
  lines.push("- Always call `growsurf.*` APIs after GrowSurf has loaded (use the `grsfReady` event listener).");
  lines.push("- If you are adding or styling a GrowSurf Window launcher or embeddable element in the user's app, use a `frontend-design` skill or equivalent design workflow when available.");
  lines.push("");

  lines.push("### Referral tracking (JS SDK)");
  lines.push("");
  lines.push("```html");
  lines.push("<script>");
  lines.push("  document.addEventListener('grsfReady', async () => {");
  lines.push("    // 1) On signup/login, create or fetch the participant (generates shareUrl when eligible).");
  lines.push("    // await growsurf.addParticipant({ email: user.email, firstName: user.firstName, lastName: user.lastName });");
  lines.push("");
  lines.push("    // 2) Referral-only signup tracking: adds only when a valid referrer exists.");
  lines.push("    // const result = await growsurf.addReferredParticipant({ email: user.email, firstName: user.firstName, lastName: user.lastName });");
  lines.push("    // if (result.added) console.log(result.participant.shareUrl);");
  lines.push("");
  if (input.programType === "referral" || input.programType === "both") {
    lines.push("    // 3) Referral programs only: trigger referral credit when qualifying action occurs (if configured).");
    lines.push(
      input.referralTrigger === "signup_plus_qualifying_action"
        ? "    // await growsurf.triggerReferral({ email: user.email });"
        : "    // (Not needed if your trigger is 'Sign Up' because credit is awarded on signup.)",
    );
    lines.push("");
  }
  if (input.includeEventSubscriptions) {
    lines.push("    // 4) Optional: subscribe to GrowSurf client events");
    lines.push("    // growsurf.subscribe('referral', (data) => console.log('referral', data));");
    lines.push("    // growsurf.subscribe('share', (data) => console.log('share', data));");
    lines.push("    // growsurf.subscribe('invite', (data) => console.log('invite', data));");
    lines.push("");
  }
  lines.push("  });");
  lines.push("</script>");
  lines.push("```");
  lines.push("");

  if (input.programType === "referral" || input.programType === "both") {
    lines.push("### Upfront discounts for referred friends");
    lines.push("");
    lines.push("If upfront discounts are enabled, referred visitors can receive a discount code **before** completing the qualifying action.");
    lines.push("");
    lines.push("#### `growsurf.validateReferrer(participantId?)`");
    lines.push("");
    lines.push("Validates whether a referrer exists in the campaign. Does not require participant auth and does not expose participant data.");
    lines.push("If `participantId` is omitted, automatically resolves the referrer from the `grsf` URL parameter or browser cookie.");
    lines.push("Returns a `Promise<boolean>`.");
    lines.push("");
    lines.push("```html");
    lines.push("<script>");
    lines.push("  document.addEventListener('grsfReady', async () => {");
    lines.push("    const isValidReferral = await growsurf.validateReferrer();");
    lines.push("    if (isValidReferral) {");
    lines.push("      // Show upfront discount or apply coupon");
    lines.push("    }");
    lines.push("  });");
    lines.push("</script>");
    lines.push("```");
    lines.push("");
    lines.push("#### `growsurf.getUpfrontDiscount(integrationType?)`");
    lines.push("");
    lines.push("Returns the upfront discount promotion code for the current referred visitor. Returns `null` if the visitor was not referred or upfront discount is not enabled.");
    lines.push("`integrationType` is optional: `'stripe'`, `'chargebee'`, or `'recurly'`. If omitted, returns the first available upfront discount.");
    lines.push("");
    lines.push("Returns: `{ integration, promotionCode, couponId }` or `null`.");
    lines.push("");
    lines.push("```html");
    lines.push("<script>");
    lines.push("  document.addEventListener('grsfReady', async () => {");
    lines.push("    const discount = growsurf.getUpfrontDiscount(); // or getUpfrontDiscount('stripe')");
    lines.push("    if (discount) {");
    lines.push("      console.log(discount.integration);   // 'stripe', 'chargebee', or 'recurly'");
    lines.push("      console.log(discount.promotionCode); // e.g. 'GRSF_A1B2C3D4'");
    lines.push("      console.log(discount.couponId);      // the coupon ID on the integration platform");
    lines.push("    }");
    lines.push("  });");
    lines.push("</script>");
    lines.push("```");
    lines.push("");
    lines.push("**Common pattern** — validate the referrer, then apply the upfront discount:");
    lines.push("");
    lines.push("```html");
    lines.push("<script>");
    lines.push("  document.addEventListener('grsfReady', async () => {");
    lines.push("    const isValid = await growsurf.validateReferrer();");
    lines.push("    if (!isValid) return;");
    lines.push("    const discount = growsurf.getUpfrontDiscount('stripe');");
    lines.push("    if (discount) {");
    lines.push("      // Auto-apply discount.promotionCode to Stripe Checkout / Payment Link");
    lines.push("    }");
    lines.push("  });");
    lines.push("</script>");
    lines.push("```");
    lines.push("");
  }

  if (input.participantAuthEnabled) {
    lines.push("### Participant auto-auth (if authentication is enabled)");
    lines.push("");
    lines.push("- Compute `hash = HMAC_SHA256(participantAuthSecret, email).hex` on your server.");
    lines.push("- Then on the client you can reinitialize GrowSurf after login:");
    lines.push("");
    lines.push("```html");
    lines.push("<script>");
    lines.push("  document.addEventListener('grsfReady', async () => {");
    lines.push("    // await growsurf.init({ email: user.email, hash: user.growsurfHash });");
    lines.push("  });");
    lines.push("</script>");
    lines.push("```");
    lines.push("");
  }

  if (input.includeGrowSurfWindow) {
    lines.push("### GrowSurf Window (JS + CSS)");
    lines.push("");
    lines.push("**JS method:**");
    lines.push("");
    lines.push("```html");
    lines.push("<button id=\"refer\">Refer and Earn</button>");
    lines.push("<script>");
    lines.push("  document.addEventListener('grsfReady', () => {");
    lines.push("    document.getElementById('refer')?.addEventListener('click', () => growsurf.open());");
    lines.push("  });");
    lines.push("</script>");
    lines.push("```");
    lines.push("");
    lines.push("**CSS class alternative:**");
    lines.push("");
    lines.push("```html");
    lines.push("<a class=\"growsurf-open-window\">Refer and Earn</a>");
    lines.push("```");
    lines.push("");
  }

  if (input.includeUnreadBadge) {
    lines.push("### Unread notifications badge (optional)");
    lines.push("");
    lines.push("**JS method:**");
    lines.push("");
    lines.push("```html");
    lines.push("<a class=\"my-button\">Refer and Earn</a>");
    lines.push("<script>");
    lines.push("  document.addEventListener('grsfReady', () => {");
    lines.push("    growsurf.initUnreadNotificationsBadge('.my-button');");
    lines.push("  });");
    lines.push("</script>");
    lines.push("```");
    lines.push("");
    lines.push("**CSS class alternative:**");
    lines.push("");
    lines.push("```html");
    lines.push("<a class=\"my-button growsurf-unread-notifications-badge\">Refer and Earn</a>");
    lines.push("```");
    lines.push("");
  }

  if (input.includeEmbeddableElements) {
    lines.push("### Embeddable elements");
    lines.push("");
    lines.push("- Add one-line HTML blocks like:");
    lines.push("```html");
    lines.push("<div data-grsf-block-form></div>");
    lines.push("<div data-grsf-block-invite></div>");
    lines.push("<div data-grsf-block-rewards></div>");
    lines.push("```");
    lines.push("");
    lines.push("- If you dynamically change `data-grsf-*` attributes and rendering doesn’t update, you can force re-render:");
    lines.push("```html");
    lines.push("<script>");
    lines.push("  document.addEventListener('grsfReady', () => {");
    lines.push("    // growsurf.initElements();");
    if (input.singlePageApp) {
      lines.push("    // For some SPAs you may need: growsurf.init();");
    }
    lines.push("  });");
    lines.push("</script>");
    lines.push("```");
    lines.push("");
    lines.push(formatToolReferences("Use MCP tool `growsurf_embeddable_element_snippet` to generate the exact HTML block for a specific element."));
    lines.push("");
  }

  return lines.join("\n");
};

export const renderGrsfConfigSnippet = (input: z.infer<typeof grsfConfigSnippetSchema>, env: InstallKitEnv = {}) => {
  const campaignId = input.useCampaignIdPlaceholder
    ? "REPLACE_WITH_CAMPAIGN_ID"
    : (input.campaignId ?? env.campaignId ?? "REPLACE_WITH_CAMPAIGN_ID");
  const lines: string[] = [];
  lines.push("## GrowSurf Universal Code wrapper (docs-style)");
  lines.push("");
  lines.push("- Put this in your page `<head>`.");
  lines.push("- Make sure `campaignId` matches your GrowSurf program/campaign.");
  lines.push("");
  lines.push("```html");
  lines.push("<script type=\"text/javascript\">");
  if (input.includeAutoAuthCommentHeader) {
    lines.push(
      "  /* To enable Participant Auto Authentication for your logged-in users, uncomment this code below. Optional account-owner reference (sign-in required): https://docs.growsurf.com/getting-started/participant-auto-authentication */",
    );
  }
  if (input.enableParticipantAutoAuth) {
    // grsfConfigSnippetSchema requires both values when auto-auth is enabled.
    lines.push("  window.grsfConfig = {");
    lines.push(`    email: ${htmlScriptString(input.email!)},// Replace this with the participant's email address`);
    lines.push(`    hash: ${htmlScriptString(input.hash!)}${input.affiliateJoin ? "," : ""} // Replace this with the SHA-256 HMAC value`);
    if (input.affiliateJoin) {
      lines.push("    affiliateJoin: true");
    }
    lines.push("  };");
  } else {
    lines.push("  /*");
    lines.push("  window.grsfConfig = {");
    lines.push("    email: \"participant@email.com\",// Replace this with the participant's email address");
    lines.push("    hash: \"HASH_VALUE\" // Replace this with the SHA-256 HMAC value");
    lines.push("  };");
    lines.push("  */");
  }
  lines.push(
    `  (function(g,r,s,f){g.grsfSettings={campaignId:${htmlScriptString(campaignId)},version:"2.0.0"};s=r.getElementsByTagName("head")[0];f=r.createElement("script");f.async=1;f.referrerPolicy="no-referrer";f.src="https://app.growsurf.com/growsurf.js"+"?v="+g.grsfSettings.version;f.setAttribute("grsf-campaign", g.grsfSettings.campaignId);!g.grsfInit?s.appendChild(f):"";})(window,document);`,
  );
  lines.push("</script>");
  lines.push("```");
  return lines.join("\n");
};

export const renderEmbeddableElementSnippet = (input: z.infer<typeof embeddableElementSchema>) => {
  const attrFor = (k: string, v: string) => ` ${k}="${v.replaceAll('"', "&quot;")}"`;
  const participant = input.participant;
  const shouldIncludeAuth = input.withAuthAttributes && participant;

  const emailAttr = shouldIncludeAuth ? attrFor("data-grsf-email", participant.email) : "";
  const firstNameAttr = shouldIncludeAuth && participant.firstName ? attrFor("data-grsf-first-name", participant.firstName) : "";
  const lastNameAttr = shouldIncludeAuth && participant.lastName ? attrFor("data-grsf-last-name", participant.lastName) : "";

  const blocks: Record<(typeof input)["element"], { title: string; attr: string; note: string }> = {
    form: { title: "Embedded Form", attr: "data-grsf-block-form", note: "Shows signup form for non-participants; share link + social buttons for participants." },
    invite: { title: "Embedded Invite", attr: "data-grsf-block-invite", note: "Lets signed-in participants send bulk email invites." },
    rewards: { title: "Embedded Rewards", attr: "data-grsf-block-rewards", note: "Shows participant rewards (signed-in participants)." },
    referral_status: { title: "Embedded Referral Status", attr: "data-grsf-block-referral-status", note: "Shows referral status (signed-in participants)." },
    referral_summary: { title: "Embedded Referral Summary", attr: "data-grsf-block-referral-summary", note: "Shows referral summary stats (referral programs; signed-in participants; enabled in the Program Editor)." },
    affiliate_summary: { title: "Embedded Affiliate Summary", attr: "data-grsf-block-affiliate-summary", note: "Shows affiliate summary stats (affiliate programs; signed-in participants)." },
    commissions: { title: "Embedded Commissions", attr: "data-grsf-block-commissions", note: "Shows commission list (affiliate programs; signed-in participants)." },
    payouts: { title: "Embedded Payouts", attr: "data-grsf-block-payouts", note: "Shows payout list (affiliate programs; signed-in participants)." },
  };

  const block = blocks[input.element];
  const html = `<div ${block.attr}${emailAttr}${firstNameAttr}${lastNameAttr}></div>`;

  return [
    `## ${block.title}`,
    "",
    "- Prereq: ensure the GrowSurf Universal Code is installed on this page.",
    `- Note: ${block.note}`,
    "",
    "```html",
    html,
    "```",
  ].join("\n");
};

/**
 * Compose the full `GROWSURF_INSTALL.md` body for one real campaign.
 *
 * Stitches the individual install-kit renderers together under a single set of
 * headings, bakes the real `campaignId` in literally (never a placeholder), and
 * appends a "How to verify your install" checklist. Dependency-free (zod only).
 */
export const renderInstallKit = (options: RenderInstallKitOptions): string => {
  const campaignId = options.campaignId;
  const programType = options.programType ?? "both";
  const participantAuthEnabled = options.participantAuthEnabled ?? false;
  const referralTrigger = options.referralTrigger ?? "signup_plus_qualifying_action";
  const singlePageApp = options.singlePageApp ?? false;
  const webhookToken = options.webhookToken;
  const participantAuthSecret = options.participantAuthSecret;

  const installKitEnv: InstallKitEnv = { campaignId, webhookToken, participantAuthSecret };

  // Universal Code with the real campaign id baked in (no placeholder).
  const universalCode = renderGrsfConfigSnippet(
    grsfConfigSnippetSchema.parse({
      useCampaignIdPlaceholder: false,
      campaignId,
      includeAutoAuthCommentHeader: true,
    }),
    installKitEnv,
  );

  const integrationGuide = renderIntegrationGuide(
    integrationGuideInputSchema.parse({
      programType,
      participantAuthEnabled,
      referralTrigger,
      singlePageApp,
      webhookSecurity: "signature",
    }),
    installKitEnv,
  );

  const embeddedForm = renderEmbeddableElementSnippet(embeddableElementSchema.parse({ element: "form" }));

  const clientSnippets = renderClientSnippets(
    clientSnippetsSchema.parse({
      programType,
      participantAuthEnabled,
      referralTrigger,
      singlePageApp,
    }),
    installKitEnv,
  );

  const sections: string[] = [];

  sections.push(
    [
      "# GrowSurf install kit",
      "",
      `This kit wires GrowSurf into your site for campaign \`${campaignId}\`. Copy each section below in order — every snippet is pre-filled with your real campaign ID (\`${campaignId}\`), so there are no placeholders to replace.`,
    ].join("\n"),
  );

  sections.push(universalCode);
  sections.push(integrationGuide);

  sections.push(
    [
      "## Embed options",
      "",
      "GrowSurf renders its UI from one-line HTML blocks. The most common is the embedded signup/share form:",
    ].join("\n"),
  );
  sections.push(embeddedForm);
  sections.push(
    [
      "Other blocks you can drop in the same way (for signed-in participants): \`data-grsf-block-invite\`, \`data-grsf-block-rewards\`, \`data-grsf-block-referral-status\`, \`data-grsf-block-referral-summary\`, \`data-grsf-block-affiliate-summary\`, \`data-grsf-block-commissions\`, and \`data-grsf-block-payouts\`.",
      "",
      "To open the GrowSurf refer-a-friend window from your own button, call \`growsurf.open()\` on click (or add the \`growsurf-open-window\` CSS class to a link).",
    ].join("\n"),
  );

  sections.push(clientSnippets);

  sections.push(
    [
      "## Origin & Share URL",
      "",
      "Referrals are attributed automatically through the GrowSurf cookie and the \`?grsf=\` share-URL parameter that GrowSurf appends to each participant's share link. When a referred visitor lands on your site with \`?grsf=...\` (or returns with the GrowSurf cookie already set), GrowSurf links them to the referrer.",
      "",
      "Set the program's `shareUrl` first. If GrowSurf also runs on another origin, preserve the full `allowedUrls` array and add that origin, including development URLs such as `http://localhost:3000`. A browser origin missing from both settings can return `403`. When switching programs, check again because each program keeps its own Share URL and allowed origins.",
    ].join("\n"),
  );

  sections.push(
    [
      "## How to verify your install",
      "",
      "- [ ] The GrowSurf Universal Code snippet loads on **every** page (it lives in your \`<head>\`, on all routes).",
      "- [ ] \`window.growsurf\` is defined in the browser console once the page has loaded.",
      "- [ ] The referrer GrowSurf Window opens from the real UI and shows normal share options.",
      "- [ ] The referred-friend page shows the sticky banner and inline heading; the browser tab title is configured even though it may not be visible in a screenshot.",
      "- [ ] A test signup appears as a new participant in your GrowSurf dashboard.",
      "- [ ] After sharing, the generated share URL contains the \`?grsf=\` referral parameter.",
    ].join("\n"),
  );

  return sections.join("\n\n");
};
