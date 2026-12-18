// Output schemas (JSON Schema) for the MCP tools that return structured JSON, mirrored from the
// public GrowSurf REST API response contract. They are lean by design: top-level fields, enums,
// and short descriptions, with deep configuration blobs kept as `type: "object"` plus a one-line
// description. Each response shape is documented in full exactly once, on its canonical read
// tool; tools that return the same shape advertise a compact schema whose description points at
// that tool (see `sameShapeAs`), which keeps the tools/list payload small. They are also
// drift-tolerant by design: no `required` lists and no `additionalProperties: false`, so an
// additive change to an API response never fails a client that validates structured tool results
// against these schemas. Keep them in sync with the public GrowSurf REST API documentation
// whenever a response shape changes.

import { PROGRAM_LANGUAGE_CODES_TEXT } from "./programLanguages.js";

export type ToolOutputSchema = { type: "object"; [key: string]: unknown };

// A permissive stand-in for tools that return a shape another tool already documents in full.
// Each response shape is described once in the tool list (on its canonical read tool) instead of
// being duplicated on every tool that returns it; the description says where the full shape lives.
const sameShapeAs = (description: string): ToolOutputSchema => ({ type: "object", description });

/** Adds interpretation guidance without changing the API fields in a read result. */
const withRewardEvidence = (schema: ToolOutputSchema): ToolOutputSchema => ({
  ...schema,
  properties: {
    ...(schema.properties as Record<string, unknown>),
    rewardEvidence: {
      type: "object",
      description: "What this response establishes about rewards. Combine with other reads; unknown here does not override evidence elsewhere.",
      properties: {
        basis: { type: "string", enum: ["this_response_only"] },
        conclusion: { type: "string" },
        deliveryStatus: { type: "string", enum: ["unknown"] },
        integrationConnection: { type: "string", enum: ["not_established"] },
        programReferralTrigger: { type: "string", enum: ["not_established"] },
        approvalPolicy: { type: "string", enum: ["manual", "automatic", "unknown"], description: "Referral reward approval policy from requireManualRewardApproval, not affiliate commission approval or an individual reward state." },
        automaticFulfillmentMarking: { type: ["boolean", "null"], description: "The autoFulfillRewards setting, when returned by an options read. Null means unknown; this controls marking, not delivery." },
        nextStep: { type: "string" },
      },
    },
  },
});

/** Starter icon keys accepted by a Campaign Reward's `imageIconKey`. */
export const REWARD_IMAGE_ICON_KEYS = [
  "GIFT_1", "GIFT_2", "GIFT_3", "GIFT_4", "GIFT_5", "GIFT_6", "GIFT_CARD", "CASH", "COIN", "CARD", "STAR_1",
  "STAR_2", "STAR_3", "TROPHY", "CROWN", "SEAL", "HEART_1", "HEART_2", "TAG", "DIAMOND", "CONFETTI", "ROCKET",
] as const;

const MONEY_MINOR_UNITS = "in minor currency units (e.g. cents)";

const METADATA = {
  type: "object",
  description: "Custom key/value metadata (single level).",
  additionalProperties: true,
} as const;

const PARTICIPANT_REWARD = {
  type: "object",
  description:
    "A reward earned by the participant (`ParticipantReward`), distinct from a Campaign Reward configuration (`CampaignReward`).",
  properties: {
    id: { type: "string", description: "The participant reward id." },
    rewardId: { type: "string", description: "ID of the Campaign Reward (`CampaignReward`) that was earned." },
    groupId: {
      type: ["string", "null"],
      description:
        "The group whose reward this is (`grp_…`), saved when it was earned. `null` for Default and for rewards earned before groups existed.",
    },
    status: {
      type: "string",
      enum: ["PENDING", "FULFILLED", "CANCELLED"],
      description:
        "Fulfillment marking of the earned reward. `FULFILLED` records that it was marked fulfilled, not proof of delivery. `CANCELLED` means an unpaid Lead reward was reversed before fulfillment.",
    },
    unread: { type: "boolean", description: "`true` until the participant sees the reward in a GrowSurf window." },
    approved: { type: "boolean", description: "`true` once the reward is approved." },
    approvedAt: {
      type: ["integer", "null"],
      description: "When the reward was approved, as a Unix timestamp in milliseconds. `null` until approved.",
    },
    fulfilledAt: {
      type: ["integer", "null"],
      description: "When the reward was marked fulfilled, as a Unix timestamp in milliseconds. `null` until marked fulfilled; this is not a delivery receipt.",
    },
    isReferrer: {
      type: "boolean",
      description: "`true` if earned as the referrer, `false` if earned as the referred friend (double-sided rewards).",
    },
    isAvailable: { type: "boolean", description: "`true` if the reward is available for the participant to claim or redeem." },
    isFulfilled: { type: "boolean", description: "`true` once the reward is marked fulfilled. Confirm actual delivery through fulfillment records." },
    referredId: { type: "string", description: "Id of the friend that was referred." },
    referrerId: { type: "string", description: "Id of the participant that made the referral." },
    amount: {
      type: ["number", "null"],
      description:
        "What this reward is worth, in major units of `currencyISO`: the coupon, account credit, payout, or gift card the provider confirmed, or else the amount saved on the reward when it was earned. Later Campaign Reward or integration changes do not change it. `null` for a percent-off coupon (see `percentOff`) or when no amount is available.",
    },
    currencyISO: {
      type: ["string", "null"],
      description: "The ISO 4217 currency code for `amount`. `null` whenever `amount` is `null`.",
    },
    percentOff: {
      type: ["number", "null"],
      description: "Discount of a percent-off coupon (`20` = 20% off). `null` for every other reward. Never add it to money amounts.",
    },
    amountSource: {
      type: ["string", "null"],
      enum: ["STRIPE", "CHARGEBEE", "RECURLY", "CHARGIFY", "PAYPAL", "VENMO", "TANGO_CARD", "TREMENDOUS", "XTRM", "METADATA", null],
      description:
        "Where `amount` or `percentOff` comes from. `METADATA` means the amount saved on the reward when it was earned; any other value names the provider. `null` when both are `null`.",
    },
    commissionStructure: {
      type: ["object", "null"],
      description: "Commission configuration attached to this reward. Present only for affiliate programs.",
    },
  },
} as const;

const PARTICIPANT: ToolOutputSchema = {
  type: "object",
  description: "A program participant.",
  properties: {
    id: { type: "string", description: "The participant's unique id." },
    firstName: { type: ["string", "null"], description: "The participant's first name." },
    lastName: { type: ["string", "null"], description: "The participant's last name." },
    email: { type: "string", description: "The participant's email address." },
    isAffiliate: {
      type: "boolean",
      description:
        "Affiliate programs only. Whether this participant is an enrolled affiliate. A referred customer who has not joined the program is `false`.",
    },
    affiliateStatus: {
      type: ["string", "null"],
      description:
        "Affiliate programs only. The enrolled affiliate's status (`APPROVED`, `SUSPENDED`, or `BANNED`). `null` for participants who are not affiliates.",
    },
    affiliateEnrollmentSource: {
      type: ["string", "null"],
      description:
        "Affiliate programs only. How the affiliate enrolled (`OPEN_ENROLLMENT`, `APPLICATION`, `PARTICIPANT_AUTH`, `INVITE`, `REST_API`, `CSV`, or `DASHBOARD`). `null` when not recorded.",
    },
    paypalEmailAddress: {
      type: "string",
      description: "PayPal email address on file, used for affiliate or PayPal reward payouts.",
    },
    referralCount: { type: "integer", description: "All-time referrals credited to the participant." },
    monthlyReferralCount: { type: "integer", description: "Referrals credited this month (resets monthly)." },
    prevMonthlyReferralCount: { type: "integer", description: "Referrals credited the previous month." },
    leadCount: { type: "integer", description: "Pending referrals that have not converted yet." },
    rank: { type: "integer", description: "All-time leaderboard rank." },
    monthlyRank: { type: "integer", description: "Current-month leaderboard rank (resets monthly)." },
    prevMonthlyRank: { type: "integer", description: "Previous-month leaderboard rank." },
    shareUrl: {
      type: "string",
      description:
        "The participant's unique referral link. Omitted for affiliate program participants who are not approved affiliates.",
    },
    createdAt: { type: "integer", description: "When the participant joined, as a Unix timestamp in milliseconds." },
    referralSource: {
      type: "string",
      enum: ["DIRECT", "PARTICIPANT", "DELETED_PARTICIPANT", "IMPORT", "MANUAL"],
      description:
        "How the participant joined the program. `DIRECT` means without a referrer, `PARTICIPANT` means through a participant referral, `IMPORT` means through a CSV import, `MANUAL` means through the dashboard, and `DELETED_PARTICIPANT` means the original referrer was later deleted.",
    },
    referralStatus: {
      type: "string",
      enum: ["CREDIT_PENDING", "CREDIT_AWARDED", "CREDIT_EXPIRED", "INVITE_SENT"],
      description: "The referrer's credit status for this participant. Present only when the participant was referred.",
    },
    referredBy: { type: "string", description: "Id of the referrer. Present only when the participant was referred." },
    referralLeadQualifiedAt: {
      type: ["integer", "null"],
      description:
        "When this referred signup counted as a lead for the referrer, in Unix milliseconds. Set only when the program's `referralTrigger` is `CUSTOM`. Lead-event Campaign Rewards and commissions use it.",
    },
    fraudRiskLevel: {
      type: "string",
      enum: ["LOW", "MEDIUM", "HIGH"],
      description: "The participant's fraud risk level.",
    },
    fraudReasonCode: {
      type: "string",
      description: "Reason code behind `fraudRiskLevel` (e.g. `UNIQUE_IDENTITY`, `DUPLICATE_EMAIL`, `MANUAL_UPDATE`).",
    },
    groupId: {
      type: ["string", "null"],
      description: "The participant's group (`grp_…`), or `null` for Default. Their new referrals earn this group's rewards.",
    },
    groupSource: {
      type: ["string", "null"],
      enum: ["MANUAL", "LINK", "EMAIL", "DOMAIN", null],
      description:
        "How the participant got into their group: `MANUAL` (a move, including a move to Default), `LINK` (the group's signup link), `EMAIL`, or `DOMAIN` (a group rule). `null` when no group placement was ever made.",
    },
    isWinner: { type: "boolean", description: "`true` once the participant has earned at least one reward." },
    shareCount: {
      type: "object",
      additionalProperties: { type: "integer" },
      description: "Share counts keyed by channel (e.g. `email`, `facebook`, `twitter`, `copyRefLink`, `iosNativeShare`).",
    },
    impressionCount: { type: "integer", description: "Total views of the participant's referral link." },
    uniqueImpressionCount: { type: "integer", description: "Unique views of the participant's referral link." },
    inviteCount: { type: "integer", description: "Invites sent by the participant." },
    referrals: {
      type: "array",
      items: { type: "string" },
      description: "Ids of participants they successfully referred (100 most recent).",
    },
    monthlyReferrals: {
      type: "array",
      items: { type: "string" },
      description: "Ids of participants they successfully referred this month (100 most recent).",
    },
    referrer: {
      type: ["object", "null"],
      description:
        "The participant's referrer. It has the same fields as a participant, and its own `referrer` is always `null`. Present only when the participant was referred.",
    },
    ipAddress: { type: ["string", "null"], description: "IP address recorded for the participant, or `null`." },
    fingerprint: { type: ["string", "null"], description: "Browser identifier recorded for the participant, or `null`." },
    mobileInstanceId: {
      type: ["string", "null"],
      description: "App-install scoped identifier supplied by a native app, or `null`.",
    },
    metadata: METADATA,
    notes: { type: ["string", "null"], description: "Internal notes. Never shown to participants." },
    unsubscribed: { type: "boolean", description: "`true` if the participant unsubscribed from program emails." },
    language: {
      type: "string",
      description:
        "The language code of the participant's portal and program emails, such as `es`. The program's base language unless the participant (or you) picked another of the program's languages.",
    },
    rewards: {
      type: "array",
      items: PARTICIPANT_REWARD,
      description: "Rewards the participant has earned.",
    },
    vanityKeys: { type: "array", items: { type: "string" }, description: "The participant's vanity keys." },
    unreadCommissionsCount: {
      type: "integer",
      description: "Commissions the participant has not yet viewed. Affiliate programs only.",
    },
    unreadPayoutsCount: {
      type: "integer",
      description: "Payouts the participant has not yet viewed. Affiliate programs only.",
    },
    isNew: {
      type: "boolean",
      description: "`true` when the request created the participant. Returned by participant creation calls.",
    },
    allMatchingFraudsters: {
      type: "array",
      items: { type: "object" },
      description: "Other participants flagged as matching this participant during anti-fraud checks.",
    },
    payoutSettings: {
      type: "object",
      description: "Actions the participant must complete before a payout can be released. Always present.",
      properties: {
        requiredActions: {
          type: "array",
          items: { type: "string", enum: ["PAYOUT_DESTINATION", "TAX_INFO"] },
          description: "Actions required before payouts can be sent. Empty when no action is required.",
        },
      },
    },
  },
};

const TAX_VALUATION = {
  type: ["object", "null"],
  description: "Tax valuation used by tax documentation and 1099 reporting. `null` when no valuation is set.",
  properties: {
    fairMarketValueUSD: {
      type: ["number", "null"],
      description: "Manual fair-market value in USD (major units). `null` when no manual value is set.",
    },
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
      description:
        "The reason the recipient earns the reward. For configurable non-commission rewards, `null` inherits the program's confirmed treatment. Commission rewards always use `NONEMPLOYEE_SERVICES`.",
    },
  },
} as const;

const REWARD: ToolOutputSchema = {
  type: "object",
  description:
    "A campaign reward config (`CampaignReward`), distinct from a `ParticipantReward` earned by a participant.",
  properties: {
    id: { type: "string", description: "The campaign reward id." },
    type: {
      type: "string",
      enum: ["SINGLE_SIDED", "DOUBLE_SIDED", "MILESTONE", "LEADERBOARD", "AFFILIATE"],
      description: "The reward type.",
    },
    title: { type: ["string", "null"], description: "The reward title (internal only, never shown to participants)." },
    isVisible: {
      type: "boolean",
      description: "Whether the reward is enabled. When `false` it is no longer awarded and is hidden from participants.",
    },
    description: { type: ["string", "null"], description: "What the referrer gets, shown to the referrer. A `DOUBLE_SIDED` reward describes the friend's side in `referralDescription`." },
    event: {
      type: "string",
      enum: ["LEAD", "CONVERSION"],
      description:
        "The referral event that earns this Campaign Reward. `LEAD` means a referred signup; `CONVERSION` means a qualifying action. Present for `SINGLE_SIDED`, `DOUBLE_SIDED`, and `MILESTONE` rewards.",
    },
    referralDescription: {
      type: ["string", "null"],
      description: "What the referred friend gets, shown to the referred friend (`DOUBLE_SIDED` rewards only).",
    },
    referredRewardUpfront: {
      type: "boolean",
      description: "Double-sided rewards only. When `true`, the referred friend's reward is delivered upfront as a discount.",
    },
    isUnlimited: { type: "boolean", description: "`true` if a participant can earn this reward an unlimited number of times." },
    limit: {
      type: ["integer", "null"],
      description: "How many times a participant can earn this reward. `-1` represents unlimited in REST responses.",
    },
    conversionsRequired: {
      type: ["integer", "null"],
      description: "Referrals required to earn this reward.",
    },
    numberOfWinners: {
      type: ["integer", "null"],
      description: "Maximum number of winners. `LEADERBOARD` rewards only.",
    },
    limitDuration: {
      type: ["string", "null"],
      enum: ["IN_TOTAL", "PER_MONTH", "PER_YEAR", null],
      description: "The window over which `limit` applies.",
    },
    imageUrl: { type: ["string", "null"], description: "The reward image URL." },
    imageIconKey: {
      type: ["string", "null"],
      enum: [...REWARD_IMAGE_ICON_KEYS, null],
      description: "The starter icon shown for the reward, or `null` when `imageUrl` is your own image.",
    },
    groupId: {
      type: ["string", "null"],
      description: "The group this reward belongs to (`grp_…`), or `null` for Default. A participant earns only their own group's rewards.",
    },
    couponCode: {
      type: ["string", "null"],
      description:
        "Legacy static coupon code shown to the referrer in the reward-won email and webhook. Display text only; superseded by a connected billing integration's issued coupon.",
    },
    referralCouponCode: {
      type: ["string", "null"],
      description:
        "Legacy static coupon code shown to the referred friend (double-sided rewards). Display text only; superseded by a connected billing integration's issued coupon.",
    },
    order: { type: ["integer", "null"], description: "Display order when there are multiple rewards." },
    nextMilestonePrefix: {
      type: ["string", "null"],
      description: "Text shown before the referral count in milestone progress copy. `MILESTONE` rewards only.",
    },
    nextMilestoneSuffix: {
      type: ["string", "null"],
      description: "Text shown after the referral count in milestone progress copy. `MILESTONE` rewards only.",
    },
    metadata: METADATA,
    commissionStructure: {
      type: ["object", "null"],
      description:
        "Affiliate commission configuration: `type` (`PERCENT` or `FIXED`), `percent` or `amount` + `amountISO` " +
        `(${MONEY_MINOR_UNITS}), \`event\`, \`minPaidReferrals\`, \`holdDuration\` (days), \`duration\` and ` +
        "`durationInMonths`, `approvalRequired`, plus optional cap (`maxAmount`) and intro rate (`intro*`) fields. " +
        "Present only for affiliate programs.",
    },
    value: TAX_VALUATION,
    referredValue: TAX_VALUATION,
  },
};

const CAMPAIGN: ToolOutputSchema = {
  type: "object",
  description: "A GrowSurf program (campaign).",
  properties: {
    id: { type: "string", description: "The program's unique id." },
    name: { type: "string", description: "The program name (internal only, never shown to participants)." },
    type: { type: "string", enum: ["REFERRAL", "AFFILIATE"], description: "The program type." },
    referralCount: { type: "integer", description: "Total referrals." },
    participantCount: { type: "integer", description: "Total participants." },
    impressionCount: { type: "integer", description: "Total referral-link views across participants." },
    inviteCount: { type: "integer", description: "Total invites sent by participants." },
    winnerCount: { type: "integer", description: "Participants with at least one approved reward." },
    currencyISO: { type: ["string", "null"], description: "The program currency as an ISO 4217 code (e.g. `USD`)." },
    status: {
      type: "string",
      enum: ["DRAFT", "PENDING", "IN_PROGRESS", "COMPLETE", "CANCELLED", "DELETED"],
      description: "The program status.",
    },
    rewards: {
      type: "array",
      items: { type: "object" },
      description:
        "The program's reward configs (`CampaignReward`). Item shape is documented on the `growsurf_list_campaign_rewards` tool.",
    },
  },
};

const CAMPAIGN_LIST_RESPONSE: ToolOutputSchema = {
  type: "object",
  properties: {
    campaigns: {
      type: "array",
      items: {
        type: "object",
        description: "A program. Shape is documented on the `growsurf_get_campaign` tool.",
      },
      description: "Programs available to the API key's bound team.",
    },
  },
};

const CAMPAIGN_REWARD_LIST_RESPONSE: ToolOutputSchema = {
  type: "object",
  properties: {
    rewards: { type: "array", items: REWARD, description: "The program's configured Campaign Rewards, including switched-off rewards. Deleted rewards are excluded." },
  },
};

const DELETE_REWARD_RESPONSE: ToolOutputSchema = {
  type: "object",
  properties: {
    id: { type: "string", description: "The deleted campaign reward id." },
    success: { type: "boolean", description: "Whether the campaign reward was deleted." },
  },
};

const CAMPAIGN_GROUP: ToolOutputSchema = {
  type: "object",
  description: "A group of participants who earn their own rewards: the Campaign Rewards whose `groupId` is this group's `id`.",
  properties: {
    id: { type: "string", description: "The group ID (`grp_…`)." },
    name: { type: "string", description: "The group name (internal only, never shown to participants)." },
    order: { type: "integer", description: "The group's position in the program's group list." },
    rules: {
      type: "array",
      description: "The rules that place participants in this group.",
      items: {
        type: "object",
        properties: {
          type: { type: "string", enum: ["PARTICIPANT", "EMAIL", "DOMAIN"], description: "The kind of rule." },
          value: { type: "string", description: "The participant ID, email address, or domain." },
        },
      },
    },
    signupCode: {
      type: "string",
      description: "The code for this group's signup link. The link alone does not reveal private rewards. A participant who signs up with the link and verifies their identity joins the group.",
    },
    createdAt: { type: "integer", description: "When the group was created, in Unix milliseconds." },
    updatedAt: { type: "integer", description: "When the group was last changed, in Unix milliseconds." },
  },
};

const CAMPAIGN_GROUP_LIST_RESPONSE: ToolOutputSchema = {
  type: "object",
  properties: {
    groups: { type: "array", items: CAMPAIGN_GROUP, description: "The program's groups in display order. Default is not listed." },
  },
};

const DELETE_CAMPAIGN_GROUP_RESPONSE: ToolOutputSchema = {
  type: "object",
  properties: {
    id: { type: "string", description: "The deleted group ID." },
    success: { type: "boolean", description: "Whether the group was deleted." },
    movedToDefault: { type: "integer", description: "The number of members moved to Default." },
  },
};

const PROGRAM_RESOURCE: ToolOutputSchema = {
  type: "object",
  description: "One ordered participant resource. Private file delivery fields are not returned.",
  properties: {
    id: { type: "string", description: "The stable public resource id." },
    type: { type: "string", enum: ["FILE", "LINK", "TEXT"], description: "The resource type." },
    title: { type: "string", description: "The title shown to participants." },
    description: { type: ["string", "null"], description: "Optional supporting text shown to participants." },
    category: { type: ["string", "null"], description: "Optional category heading." },
    url: { type: ["string", "null"], description: "The HTTPS destination for a `LINK`; otherwise `null`." },
    text: { type: ["string", "null"], description: "Plain copyable content for `TEXT`; otherwise `null`." },
    file: {
      type: ["object", "null"],
      description: "Safe file metadata for `FILE`; otherwise `null`.",
      properties: {
        fileName: { type: "string", description: "The displayed download file name." },
        mimeType: { type: "string", description: "The detected MIME type." },
        bytes: { type: "integer", description: "The file size in bytes." },
        format: { type: "string", description: "The detected file format." },
        moderationStatus: {
          type: "string",
          enum: ["PENDING", "APPROVED", "REJECTED"],
          description:
            "The latest security review status for the file. `PENDING` and `APPROVED` files can be published and downloaded; a `REJECTED` file is blocked everywhere, including one that was already published.",
        },
      },
    },
    isPublished: { type: "boolean", description: "Whether eligible participants can receive the resource." },
    position: { type: "integer", description: "The zero-based display position." },
    createdAt: { type: "integer", description: "The creation time as a Unix timestamp in milliseconds." },
    updatedAt: { type: "integer", description: "The latest update time as a Unix timestamp in milliseconds." },
  },
};

const PROGRAM_RESOURCE_LIST_RESPONSE: ToolOutputSchema = {
  type: "object",
  properties: {
    resources: {
      type: "array",
      items: PROGRAM_RESOURCE,
      description: "The program's resources in participant display order, including drafts.",
    },
  },
};

const PREPARED_PROGRAM_RESOURCE_FILE: ToolOutputSchema = {
  type: "object",
  description: "One-time signed confirmation for a FILE resource create or replacement.",
  properties: {
    uploadTicket: {
      type: "string",
      description: "The one-time GrowSurf ticket. Pass it unchanged to create/update.",
    },
    uploadResult: {
      type: "object",
      description: "The minimal signed upload confirmation. Pass it unchanged to create/update.",
      properties: {
        public_id: { type: "string" },
        version: { type: "integer" },
        signature: { type: "string" },
        resource_type: { type: "string", enum: ["image", "raw"] },
        type: { type: "string", enum: ["authenticated"] },
        bytes: { type: "integer", minimum: 1, maximum: 10 * 1024 * 1024 },
        secure_url: { type: "string", description: "The provider-signed HTTPS result URL." },
      },
    },
  },
};

const DELETE_PROGRAM_RESOURCE_RESPONSE: ToolOutputSchema = {
  type: "object",
  properties: {
    id: { type: "string", description: "The deleted resource id." },
    success: { type: "boolean", description: "Whether the resource was deleted." },
  },
};

export const CLAIM_OFFER_FIELDS = {
  type: "array",
  minItems: 1,
  maxItems: 53,
  description: "Fields on the popup and hosted Claim Offer page in display order. Include one required email, optional firstName and lastName, and up to 50 custom fields. Use text for email and names. Set the email hint with offerPopupEmailPlaceholder.",
  items: {
    type: "object",
    properties: {
      key: { type: "string", minLength: 1, maxLength: 40, pattern: "^[^_\\s]+$", not: { enum: ["gdprAgreements", "prototype", "constructor"] }, description: "Unique contact field or camelCase metadata key." },
      type: { type: "string", enum: ["text", "textarea", "number", "dropdown", "radio", "checkbox"] },
      label: { type: "string", description: "Up to 255 characters for new labels. Older labels can be longer when you send the original list back unchanged." },
      isRequired: { type: "boolean", description: "Always true for email." },
      title: { type: "string", minLength: 1, pattern: "\\S", maxLength: 255, description: "Custom field name. Its camelCase key must match key." },
      placeholder: { type: "string", maxLength: 255, description: "Hint for names and custom text, textarea, number or dropdown fields." },
      options: { type: "array", minItems: 1, uniqueItems: true, items: { type: "string", minLength: 1, pattern: "\\S", maxLength: 255 }, description: "Required for dropdown and radio fields only." },
    },
  },
};

const CAMPAIGN_DESIGN: ToolOutputSchema = {
  type: "object",
  description:
    "A program's design configuration, organized by section. The sections available depend on the program type. `GET` returns configured fields; `payoutDestinationConfirmation` is omitted when no confirmation fields are stored. Stored `null` fields are returned as `null`; omitted and `null` fields use localized defaults. `PATCH` back only the sections or fields you want to change. Summary tiles support `stats.<tile>.icon` (`type`: `DEFAULT`, `IMAGE`, or `NONE`; starter `key`; `imageUrl`). Rewards, Referral Status, Leaderboard, Resources, and affiliate Commissions/Payouts support `emptyStateGraphic` with the same fields; its starter keys are `SOFT_DISC`, `DASHED_RING`, `GHOST_ROWS`, `CARD_STACK`, `DOT_FIELD`, and `HALO`.",
  properties: {
    participantAvatarStyle: {
      type: "string",
      enum: ["CHARACTERS", "INITIALS", "ANIMALS", "GRADIENT"],
      description:
        "How participant avatars appear in the GrowSurf Window. New programs start with `INITIALS`. Programs with a missing or unknown stored value return `INITIALS` for backward compatibility.",
    },
    visualStyle: {
      type: "string",
      enum: ["GLOW", "CLEAN", "FLAT", "ROUND", "TINT", "GLASS"],
      description:
        "The program Style. It sets corners, shadows, button shape and background on program pages and the GrowSurf Window. New referral programs start with `GLOW`, and new affiliate programs start with `CLEAN`. Omitted when the program has no saved Style; those programs keep their original look.",
    },
    window: { type: "object", description: "Layout of the GrowSurf window (`navigationMode`: `TABS` or `LIST`)." },
    header: {
      type: "object",
      description:
        "Header content for participants (`postText`) and non-participants (`preText`), and the progress labels beside a participant's numbers: `referralsMadeText` (up to 100 characters, shown for single-sided, double-sided, and milestone rewards) and `yourRankText` (up to 100 characters, shown for leaderboard rewards). Both labels are required.",
    },
    stats: { type: "object", description: "The participant's referral-progress stats panel. Only `title` is editable." },
    share: { type: "object", description: "Share channels, invite settings, and share-button styling." },
    signup: {
      type: "object",
      description:
        "Signup form fields, GDPR consent, button and login text, and `messages.stateBlocked`, the message shown to people in a blocked US state.",
    },
    resources: {
      type: "object",
      description:
        "Participant Resources presentation settings: visibility, title, link and copy labels, the message shown when nothing is published, the section icon, and `emptyStateGraphic` (`type`: `DEFAULT`, `IMAGE`, or `NONE`; starter `key`; `imageUrl`). Resource items use the program Resource tools.",
    },
    login: {
      type: "object",
      description: "The returning-participant sign-in form plus its success, resend, validation, and error text.",
      properties: {
        heading: { type: "string", description: "Heading shown at the top of the sign-in form." },
        description: { type: "string", description: "Instructions shown below the sign-in heading." },
        fieldLabel: { type: "string", description: "Label for the participant email field." },
        fieldPlaceholder: { type: "string", description: "Placeholder for the participant email field." },
        buttonText: { type: "string", description: "Text on the button that requests a sign-in link." },
        successHeading: { type: "string", description: "Heading shown after a sign-in link is requested." },
        successBody: { type: "string", description: "Message shown after a sign-in link is requested." },
        resendPrompt: { type: "string", description: "Prompt shown beside the resend action." },
        resend: { type: "string", description: "Text for the resend action." },
        resent: { type: "string", description: "Confirmation shown after another link is requested." },
        invalidEmail: { type: "string", description: "Validation message shown for an invalid email address." },
        cooldown: { type: "string", description: "Message shown when another link cannot be requested yet." },
        serverError: { type: "string", description: "Message shown when GrowSurf cannot request a sign-in link." },
        invalidLink: { type: "string", description: "Message shown when a sign-in link is invalid or expired." },
        verificationHeading: {
          type: "string",
          description: "Heading shown when an identified participant verifies their email without entering an address.",
        },
        verificationDescription: {
          type: "string",
          description: "Explains that the sign-in link goes to the email address on the participant's account.",
        },
        verificationSuccessBody: {
          type: "string",
          description: "Instructions shown after an identified participant requests a sign-in link.",
        },
      },
    },
    payoutDestinationConfirmation: {
      type: "object",
      description:
        "Customizable text for the payout-destination confirmation page opened from payout integration cards. One shared set applies to every enabled payout provider. Provider-aware text may use `{{payoutProvider}}`; omitted and `null` fields use localized defaults.",
      properties: {
        headline: { type: ["string", "null"], maxLength: 255, description: "Page heading above the confirmation form." },
        description: { type: ["string", "null"], maxLength: 500, description: "Instructions below the page heading." },
        emailLabel: { type: ["string", "null"], maxLength: 255, description: "Label for the participant's payout email field." },
        emailPlaceholder: { type: ["string", "null"], maxLength: 255, description: "Placeholder inside the payout email field." },
        emailAgainLabel: { type: ["string", "null"], maxLength: 255, description: "Label for confirming the payout email." },
        emailAgainPlaceholder: { type: ["string", "null"], maxLength: 255, description: "Placeholder inside the payout-email confirmation field." },
        legalNameLabel: { type: ["string", "null"], maxLength: 255, description: "Label for the payout recipient's legal name." },
        legalNamePlaceholder: { type: ["string", "null"], maxLength: 255, description: "Placeholder inside the legal-name field." },
        legalTypeLabel: { type: ["string", "null"], maxLength: 255, description: "Label for choosing the payout recipient type." },
        legalTypeIndividual: { type: ["string", "null"], maxLength: 255, description: "Option text for an individual payout recipient." },
        legalTypeBusiness: { type: ["string", "null"], maxLength: 255, description: "Option text for a business payout recipient." },
        button: { type: ["string", "null"], maxLength: 255, description: "Text on the confirmation form's submit button." },
        success: { type: ["string", "null"], maxLength: 500, description: "Message shown after payout details are confirmed." },
        claimPending: { type: ["string", "null"], maxLength: 500, description: "Message shown while GrowSurf finishes confirming the payout destination." },
        errorMessages: {
          type: "object",
          description: "Custom validation and confirmation-link status messages.",
          properties: {
            invalidEmail: { type: ["string", "null"], maxLength: 255, description: "Message shown for an invalid email address." },
            emailMismatch: { type: ["string", "null"], maxLength: 255, description: "Message shown when the email entries do not match." },
            tokenExpired: { type: ["string", "null"], maxLength: 255, description: "Message shown when the confirmation link expired." },
            tokenUsed: { type: ["string", "null"], maxLength: 255, description: "Message shown when the confirmation link was already used." },
            alreadyConfirmed: { type: ["string", "null"], maxLength: 255, description: "Message shown when the destination is no longer awaiting confirmation." },
            generic: { type: ["string", "null"], maxLength: 255, description: "Provider-neutral fallback message for another unusable-link state." },
          },
        },
      },
    },
    countryLabels: {
      type: "object",
      description:
        "Participant-facing country-name overrides keyed by ISO 3166-1 alpha-2 code (for example `GB`). Each label replaces the default country name wherever participants pick a country, such as payout and tax forms. Overrides merge per code on `PATCH`; `null` (or the default name) restores a code's default. Only overridden codes are returned.",
      additionalProperties: { type: ["string", "null"], maxLength: 500 },
    },
    referralStatus: {
      type: "object",
      description:
        "The section listing who a participant invited and each invite's progress. `revealInviteEmails` lets a signed-in participant see original invitation addresses when disclosure permission was recorded. Private invites and full email masking keep addresses hidden. Other referral addresses stay masked. `revealInviteEmailText` supplies the sign-in prompt; `loadErrorMessage` is shown when the list cannot load; `followUp` supplies the invitation follow-up labels and messages. `statusTooltip` sets the tooltip text for each referral status. `sortFilter` controls the sort and filter menu: `isEnabled` shows or hides it, and the other fields set its labels and options.",
    },
    leaderboard: { type: "object", description: "The leaderboard section: labels, selectors, and name masking." },
    referredExperience: {
      type: "object",
      description:
        "The banner, headline, and Claim Offer Popup shown to a visitor who arrives through a referral link. The popup is available for referral and affiliate programs.",
      properties: {
        isOfferPopupEnabled: { type: "boolean", description: "Whether referred visitors see the Claim Offer Popup." },
        offerPopupTitle: { type: ["string", "null"], maxLength: 255, description: "Popup heading." },
        offerPopupDescription: { type: ["string", "null"], maxLength: 255, description: "Text below the popup heading." },
        offerPopupButtonText: { type: ["string", "null"], maxLength: 100, description: "Offer-save button text." },
        offerPopupImageUrl: { type: ["string", "null"], maxLength: 500, description: "Optional popup image." },
        isOfferPopupReferrerImageShown: { type: "boolean", description: "Whether to show the referrer's profile image." },
        offerPopupPlacement: {
          type: "string",
          enum: ["CENTER", "BOTTOM", "BOTTOM_RIGHT", "BOTTOM_LEFT", "TOP"],
          description: "Where the popup appears.",
        },
        offerPopupDelaySeconds: { type: "integer", enum: [0, 3, 5, 10], description: "Delay before the popup appears." },
        offerPopupThankYouText: { type: ["string", "null"], maxLength: 255, description: "Message shown after the offer is saved." },
        offerPopupThankYouButtonText: { type: ["string", "null"], maxLength: 100, description: "Post-claim signup button text." },
        isOfferPopupConfettiEnabled: { type: "boolean", description: "Whether to show confetti after a claim." },
        isOfferPopupShownOnAllPages: { type: "boolean", description: "Whether the popup can appear on every installed page." },
        offerPopupSecondaryLinkText: { type: ["string", "null"], maxLength: 100, description: "Optional post-claim link text." },
        offerPopupSecondaryLinkUrl: { type: ["string", "null"], maxLength: 255, description: "Optional post-claim link destination. When saving, use `http://` or `https://`. Send `null` or an empty string to clear it." },
        isOfferPopupOverlayDimmed: { type: "boolean", description: "Whether a centered popup dims the page behind it." },
        offerPopupFields: CLAIM_OFFER_FIELDS,
        offerPopupEmailPlaceholder: {
          type: ["string", "null"],
          maxLength: 100,
          description: "Hint inside the Claim Offer email field. Leave it empty to use the email label.",
        },
        offerPopupPromoCodeCopyLabel: {
          type: ["string", "null"],
          maxLength: 100,
          description: "Text on the copy action beside the promo code, shown after the offer is claimed when an upfront-discount coupon is enabled.",
        },
        offerPopupSubmitError: {
          type: ["string", "null"],
          maxLength: 255,
          description: "Message shown inside the popup when the offer cannot be saved.",
        },
        offerPageDescription: { type: "string", maxLength: 150000, description: "HTML shown beside the popup on its GrowSurf page." },
        offerPageSteps: {
          type: "array",
          maxItems: 5,
          description: "How it works steps shown beside the popup on its GrowSurf page.",
          items: {
            type: "object",
            properties: {
              text: { type: "string", maxLength: 255, description: "Step text." },
              iconKey: { type: "string", maxLength: 100, description: "Step icon key, such as `SIGNUP`, `APPROVED`, or `REWARD`." },
            },
          },
        },
        offerPageLinks: {
          type: "array",
          maxItems: 3,
          description: "Links shown beside the popup on its GrowSurf page.",
          items: {
            type: "object",
            properties: {
              text: { type: "string", maxLength: 100, description: "Link text." },
              url: { type: "string", maxLength: 500, description: "Link destination. An empty string links to the Share URL." },
            },
          },
        },
        isBannerEnabled: {
          type: "boolean",
          description: "Whether referred visitors see the welcome banner, a sticky banner that follows them as they scroll your Share URL.",
        },
        bannerText: {
          type: ["string", "null"],
          maxLength: 255,
          description: "Welcome banner copy. Accepts HTML and the same dynamic-text variables as the dashboard editor.",
        },
        bannerPlacement: { type: "string", enum: ["TOP", "BOTTOM"], description: "Where the welcome banner sits on the page." },
        isBannerClickableToSignupUrl: {
          type: "boolean",
          description: "Whether clicking the welcome banner opens the program's signup URL. It has no effect until a signup URL is configured.",
        },
        isHeadingEnabled: {
          type: "boolean",
          description: "Whether referred visitors see the inline welcome message added to the main heading on your Share URL.",
        },
        headingText: {
          type: ["string", "null"],
          maxLength: 255,
          description: "Inline welcome message copy. Accepts HTML and the same dynamic-text variables as the dashboard editor.",
        },
        headingTarget: {
          type: "string",
          enum: ["H1", "H2", "H3", "H4", "H5"],
          description: "Which heading element the inline welcome message attaches to. GrowSurf uses the first match.",
        },
        headingPlacement: {
          type: "string",
          enum: ["PREPEND", "APPEND", "REPLACE"],
          description: "Whether the inline welcome message goes before the target heading, after it, or replaces it.",
        },
        isHeadingStyled: {
          type: "boolean",
          description: "Whether the inline welcome message keeps its own styling. When `false` it renders as plain text.",
        },
        isHeadingClickableToSignupUrl: {
          type: "boolean",
          description: "Whether clicking the inline welcome message opens the program's signup URL. It has no effect until a signup URL is configured.",
        },
        isPageTitleReplacementActive: {
          type: "boolean",
          description:
            "Whether referred visitors see `pageTitleReplacement` as the browser tab title. New referral programs start with `true` and new affiliate programs with `false`. Older programs without this setting read back `false`.",
        },
        pageTitleReplacement: {
          type: ["string", "null"],
          maxLength: 255,
          description: "Browser tab title shown to referred visitors on your Share URL, in place of the page's own title.",
        },
        referrerNameFormat: {
          type: "string",
          enum: ["NONE", "FIRST", "FIRST_LAST_INITIAL", "FIRST_LAST"],
          description:
            "How the referrer's name appears in referred-visitor copy: `NONE` uses the fallback name; `FIRST` shows `Gavin`, `FIRST_LAST_INITIAL` shows `Gavin B`, and `FIRST_LAST` shows `Gavin Belson`.",
        },
        referrerNameFallback: {
          type: ["string", "null"],
          maxLength: 100,
          description: "Name used in referred-visitor copy when the referrer has no name on file or `referrerNameFormat` is `NONE`.",
        },
      },
    },
    widget: {
      type: "object",
      description:
        "The website widget — the invite that sits in a corner of the customer's own site. It renders as a button or as a card, and its card folds back into the button when a visitor closes it. Both audience switches start off, so a program shows nothing until one is turned on.",
      properties: {
        isShownToNewVisitors: { type: "boolean", description: "Whether people who have not joined the program see the widget." },
        isShownToParticipants: { type: "boolean", description: "Whether people who have already joined see the widget." },
        appearance: {
          type: "string",
          enum: ["BUTTON", "CARD"],
          description: "`BUTTON` is a single button in the corner. `CARD` is a small card with a heading, a line of text, and a button, which a visitor can close.",
        },
        isArtShown: { type: "boolean", description: "Whether the card shows a picture above its text. Ignored by the button." },
        artImageUrl: { type: ["string", "null"], maxLength: 500, description: "The picture shown at the top of the card." },
        newVisitorText: { type: ["string", "null"], maxLength: 100, description: "What people who have not joined read. It is the button's label, and the card's heading." },
        participantText: { type: ["string", "null"], maxLength: 100, description: "What people who have already joined read. It is the button's label, and the card's heading." },
        newVisitorDescription: { type: ["string", "null"], maxLength: 255, description: "The line under the heading for people who have not joined. Card only." },
        participantDescription: { type: ["string", "null"], maxLength: 255, description: "The line under the heading for people who have already joined. Card only." },
        buttonText: { type: ["string", "null"], maxLength: 100, description: "The label on the card's button, which opens the program." },
        markKey: {
          type: ["string", "null"],
          enum: ["GIFT", "TICKET", "DISCOUNT", "CASH", "PERK", "SHARE", "LINK", "INVITE", "FRIENDS", "THANKS", null],
          description: "The small drawing on the widget. It takes the colour chosen for the widget, so it matches on any background. `null` for no drawing.",
        },
        icon: {
          type: "string",
          enum: ["CUSTOM", "NONE", "DEFAULT"],
          description: "An uploaded image instead of a `markKey` drawing. `CUSTOM` uses `iconImageUrl`; `NONE` shows no image. `DEFAULT` is the old GrowSurf image: a program already set to it keeps it and can read it back, but it cannot be set.",
        },
        iconImageUrl: { type: ["string", "null"], maxLength: 500, description: "The uploaded image, used when `icon` is `CUSTOM`." },
        placement: {
          type: "string",
          enum: ["TOP_LEFT", "TOP_CENTER", "TOP_RIGHT", "BOTTOM_LEFT", "BOTTOM_CENTER", "BOTTOM_RIGHT"],
          description: "Which corner or edge of the page the widget sits against.",
        },
        offsetSide: { type: "integer", minimum: 0, maximum: 400, description: "How far in from the left or right edge, in pixels, following `placement`. For a centered placement it becomes an even gap on both sides." },
        offsetEdge: { type: "integer", minimum: 0, maximum: 400, description: "How far in from the top or bottom edge, in pixels, following `placement`. Raise it to clear a chat button that already sits in that corner." },
        reveal: {
          type: "string",
          enum: ["IMMEDIATE", "DELAY", "SCROLL"],
          description: "What the element waits for before it appears: the page loading (`IMMEDIATE`) or the visitor scrolling halfway down the page (`SCROLL`). `revealDelaySeconds` then counts from that moment. `DELAY` is accepted for older programs and behaves as `IMMEDIATE`.",
        },
        revealDelaySeconds: { type: "integer", minimum: 0, maximum: 120, description: "Seconds to wait after the `reveal` trigger before showing the element. `0` shows it the moment the trigger fires." },
        returnAfterDays: { type: "integer", minimum: 0, maximum: 365, description: "Days before the card is offered again to someone who closed it. Until then they keep the button, so they can still open the program. `0` never offers it again." },
        isHiddenOnMobile: { type: "boolean", description: "Whether to leave phones alone. On small screens the card fills the bottom of the page." },
        clickAction: {
          type: "string",
          enum: ["WINDOW", "PROGRAM_PAGE"],
          description: "What opens when someone clicks the card's button or the bubble: the GrowSurf Window on top of the page (`WINDOW`), or the Program Page in a new tab (`PROGRAM_PAGE`).",
        },
        pageRules: {
          type: "object",
          description: "Which pages the widget appears on. This controls the widget only — referral tracking, embedded elements, and opening the window from the site's own code keep working on every page where GrowSurf is installed.",
          properties: {
            mode: {
              type: "string",
              enum: ["ALL", "ONLY", "EXCEPT"],
              description: "`ALL` shows it everywhere. `ONLY` shows it just on the listed pages. `EXCEPT` shows it everywhere but the listed pages. With no pages listed, `ONLY` and `EXCEPT` behave as `ALL`.",
            },
            patterns: {
              type: "array",
              maxItems: 20,
              items: { type: "string", maxLength: 500 },
              description: "The pages to match. Use `*` to stand in for anything, as in `/portal/*`. A path on its own, such as `/pricing`, matches that path on every installed domain.",
            },
          },
        },
      },
    },
    trafficInsights: {
      type: "object",
      description:
        "The Traffic report participants can open from the GrowSurf window: visits to their share link over time and where those visits came from. It starts on for new affiliate programs and hidden for referral programs. Every setting is returned, with the default copy for anything not changed. Labels cannot be blank.",
      properties: {
        isPublicDisplayed: { type: "boolean", description: "Whether participants can open the Traffic report." },
        title: { type: "string", description: "The report heading." },
        trafficForLabel: { type: "string", description: "The label in front of the share link picker." },
        allLinksLabel: { type: "string", description: "The share link picker option that combines all of the participant's links." },
        visitsOverTimeTitle: { type: "string", description: "The heading above the visits chart." },
        breakdownsTitle: { type: "string", description: "The heading above the breakdown table." },
        viewTrafficInsightsLinkText: { type: "string", description: "The text of the row or tab that opens the report." },
        backLinkText: { type: "string", description: "The text of the link back from the report." },
        emptyState: { type: "string", description: "The message shown before the participant's link has any visits. Can be empty." },
        notSetLabel: { type: "string", description: "The row name for visits that have no value for the chosen breakdown." },
        messages: {
          type: "object",
          description:
            "Messages shown when the report cannot show everything: `error`, `unavailable`, `partial`, `partialFrom` (`{{date}}` is replaced with the first available date), `breakdownPartial`, and `breakdownEmpty`.",
        },
        dateRangeLabels: {
          type: "object",
          description: "The date range picker labels, keyed by `LAST_7_DAYS`, `LAST_30_DAYS`, `LAST_90_DAYS`, and `ALL_TIME`.",
        },
        defaultDateRange: {
          type: "string",
          enum: ["LAST_7_DAYS", "LAST_30_DAYS", "LAST_90_DAYS", "ALL_TIME"],
          description: "The date range the report opens with.",
        },
        metrics: {
          type: "object",
          description: "The two visit counts at the top of the report, `visits` and `uniqueVisitors`, each with `isVisible`, `label`, and `helperText`.",
        },
        breakdowns: {
          type: "object",
          description:
            "The tables that show where visits came from: `utm`, `referrer`, `destination`, `geo`, `technology`, and `trigger`. Each has `isVisible` and `label`; some also name their levels under `levels` or their fixed rows under `values`.",
        },
      },
    },
    referralSummary: {
      type: "object",
      description: "Referral programs only. The participant's row of summary tiles (clicks, leads, referrals, rewards). `stats.rewardsEarned.displayMode` selects `COUNT` (approved reward count) or `AMOUNT` (total of the approved rewards’ saved recipient amounts, using `referredRewardAmount` for a friend when present and otherwise `rewardAmount`, with saved currency matching the program currency). Telehealth programs default to `AMOUNT`; other referral programs default to `COUNT`. An explicit choice overrides the default. If any approved reward lacks a valid saved amount or matching currency, the participant sees the reward count. Changing a Campaign Reward's amount affects future rewards only.",
    },
    affiliateSummary: {
      type: "object",
      description: "Affiliate programs only. The affiliate's row of summary tiles (clicks, revenue, payouts).",
    },
    commissions: { type: "object", description: "Affiliate programs only. The Commissions section of the participant portal." },
    payouts: { type: "object", description: "Affiliate programs only. The Payouts section of the participant portal." },
    rewards: { type: "object", description: "Heading, icon, and empty-state text of the rewards panel." },
    participantSettings: {
      type: "object",
      description:
        "The participant's account settings area (logout, language picker, PayPal and Wise payout confirmation/status messages, tax details). `languageSectionTitle` (up to 100 characters) and `languageSectionInstructionsText` (up to 255 characters) are the title and help text of the language row, shown when the program has more than one language. `taxSection.instructionsText` and `taxSection.residencyLabel` show when tax forms are required; `taxSection.vatOnlyInstructionsText` and `taxSection.vatOnlyResidencyLabel` show instead when an affiliate program collects VAT numbers without requiring tax forms.",
    },
    landingPages: {
      type: "object",
      description: "Portal and landing pages: company info, `content`, `styles`, third-party script ids, and SEO meta tags. The field names below sit inside `landingPages`; send each one nested under it, such as `landingPages.content.terms`. `content.terms` is the HTML of the Terms page, `content.termsTitle` is the title at the top of that page, and `content.termsLinkText` is the Terms link text in the footer. `content.faq`, `content.faqTitle`, and `content.faqLinkText` do the same for the FAQ page. `content.howItWorksTitle` is the plain-text heading above the How it works steps (up to 255 characters). The Program Page shows it, and the GrowSurf window shows it while `content.howItWorks` is still the starter heading `<h5>How It Works</h5>`. Programs that never set it read back `How it works`; send `null` or blank text to show `How it works` again. `content.howItWorksSteps` replaces the full ordered step array. Each step supports `text`, an optional bold `title`, `imageUrl`, and `iconKey`; `NUMBER` shows the current step number, while keys such as `SHARE` and `REWARD` show starter icons. `isProgramPageEnabled` turns on the Program Page for a referral program. After you turn it on, you cannot turn it off. `programPage` holds the Program Page content: `hero` (including `headlineAccent`, a phrase in the headline to highlight; `headlineAccentStyle`, `SOLID` or `GRADIENT`; and `headlineAccentColor`, a six-digit hex color used by `SOLID`), `blocks`, `sectionOrder`, `sectionVisibility` (`false` hides a section), `headerLinks` (referral programs only, up to 3), `howItWorks` (referral programs only), `applicationForm.fields` (affiliate programs only, 1 to 30 fields), `requirements`, and `messages`. `howItWorks` sets the style of the How it works card. `layout` is `scrim` (photo across the top of the card, title on the photo), `titleAbove` (title above the card, no photo), `none` (title inside the card, no photo), or `imageAbove` (title above the card, photo across the top of the card). `imageUrl` is an `https` photo URL or `null`; without a photo, `scrim` and `imageAbove` show as `titleAbove`. `scrimColor` is the fade color behind the title: `brand`, `brandDeeper`, or `brandDeepest` (shades of `theme.buttons.backgroundColor` that follow later color changes), `black`, or a `#RRGGBB` hex color. `null` saves `brand`. `scrimStrength` (`30` to `100`, default `100`) sets how far up the photo the fade reaches; the fade right behind the title stays strong. A program with no card has no `howItWorks` object, and its first `howItWorks` update must include `layout`. Updates get the same checks as a dashboard save. An array replaces the stored array. Blank `messages` text reads back as the default text.",
    },
    theme: {
      type: "object",
      description: "Visual theme styling (colors, shadows, and similar).",
      properties: {
        referredExperienceOfferPopup: {
          type: "object",
          description: "Color settings for the Claim Offer Popup.",
          properties: {
            color: { type: ["string", "null"], maxLength: 255, description: "Popup text color." },
            backgroundColor: { type: ["string", "null"], maxLength: 255, description: "Popup background color." },
          },
        },
        widget: {
          type: "object",
          description: "Color settings for the website widget.",
          properties: {
            color: { type: ["string", "null"], maxLength: 255, description: "Text and drawing color on the button, and on the card's own button." },
            backgroundColor: { type: ["string", "null"], maxLength: 255, description: "Fill color of the button, and of the card's own button." },
            borderRadius: { type: ["string", "null"], maxLength: 255, description: "Corner rounding, as a CSS length such as `12px`." },
          },
        },
      },
    },
  },
};

const CAMPAIGN_EMAILS: ToolOutputSchema = {
  type: "object",
  description:
    "A program's email configuration. Each template property is an object with `subject`, `preheader`, `body` (HTML), and `isEnabled` (plus `useCompanyReplyTo` on the invite email). The templates available depend on the program type. `GET` includes read-only fields; `PATCH` only the writable fields you want to change. The `invite` and transactional email `isEnabled` toggles cannot be changed here.",
  properties: {
    welcomeNonReferred: {
      type: "object",
      description: "Welcome email for a participant who joins without being referred. Referral and affiliate programs.",
    },
    welcomeReferred: {
      type: "object",
      description: "Welcome email for someone who signs up through a referral link. Referral programs only.",
    },
    offerClaimed: {
      type: "object",
      description:
        "Sent when a referred visitor saves an offer through the Claim Offer Popup. Referral and affiliate programs. Promotional; its toggle can be changed.",
    },
    followUpReminder: {
      type: "object",
      description:
        "Optional reminder to the referrer about directly invited contacts who have not signed up after `delayDays` (integer 2–30, default 3). Existing reminder dates stay unchanged. Disabled by default. Only new invitations created while this email is enabled qualify automatically. A later offer claim preserves invitation eligibility; popup-only claims never qualify. Each contact is included once. Referral and affiliate programs.",
    },
    referralLinkViewedFirstTime: {
      type: "object",
      description: "Sent the first time a participant's referral link is viewed. Referral and affiliate programs.",
    },
    referralLinkUsed: {
      type: "object",
      description: "Sent to a referrer when they earn referral credit. Referral programs only.",
    },
    referredSignup: {
      type: "object",
      description: "Sent to a referrer each time someone signs up using their link. Referral and affiliate programs.",
    },
    goalAchieved: { type: "object", description: "Sent when a participant unlocks a reward. Referral programs only." },
    campaignEndedWinners: {
      type: "object",
      description: "Sent to reward winners when the program ends. Referral programs only.",
    },
    campaignEndedNonWinners: {
      type: "object",
      description: "Sent to non-winners when the program ends. Referral programs only.",
    },
    progressUpdateMonthly: {
      type: "object",
      description: "Month-end progress recap for participants. Referral and affiliate programs.",
    },
    commissionGenerated: {
      type: "object",
      description: "Sent to an affiliate when they earn a new commission. Affiliate programs only.",
    },
    commissionAdjusted: {
      type: "object",
      description: "Sent when a commission is adjusted after a refund or chargeback. Affiliate programs only.",
    },
    payoutPending: { type: "object", description: "Sent when a payout is on the way. Affiliate programs only." },
    payoutSentSuccess: { type: "object", description: "Sent when a payout completes. Affiliate programs only." },
    invite: {
      type: "object",
      description: "The invitation email a participant sends to friends. `useCompanyReplyTo` sets who receives replies.",
    },
    loginLink: {
      type: "object",
      description: "One-time sign-in link for returning participants. Transactional; its toggle cannot be changed.",
    },
    payoutDestinationConfirmation: {
      type: "object",
      description:
        "Asks a participant to confirm the payout destination where they will receive payouts, such as a PayPal or Wise email address. Its body may use `{{payoutProvider}}` and must keep `{{payoutDestinationConfirmationLink}}`. Referral and affiliate programs. Transactional; its toggle cannot be changed.",
    },
    payoutDestinationChanged: {
      type: "object",
      description:
        "Tells a participant their payout destination changed. Its body must keep `{{payoutDestinationMaskedEmail}}`. Referral and affiliate programs. Transactional; its toggle cannot be changed.",
    },
    taxInfoMissing: {
      type: "object",
      description: "Asks a participant to submit required tax information. Transactional; its toggle cannot be changed.",
    },
    taxInfoReceived: {
      type: "object",
      description: "Confirms submitted tax information was received. Transactional; its toggle cannot be changed.",
    },
    taxInfoApproved: {
      type: "object",
      description: "Tells a participant their tax form is complete and approved. Transactional; its toggle cannot be changed.",
    },
    taxInfoRejected: {
      type: "object",
      description: "Tells a participant their tax information needs to be resubmitted. Transactional; its toggle cannot be changed.",
    },
    affiliateApplicationReceived: {
      type: "object",
      description:
        "Confirms an affiliate application was received and is under review. Affiliate programs only. Transactional; its toggle cannot be changed.",
    },
    affiliateApplicationApproved: {
      type: "object",
      description:
        "Tells an applicant their affiliate application was approved. Affiliate programs only. Transactional; its toggle cannot be changed.",
    },
    affiliateApplicationDenied: {
      type: "object",
      description:
        "Tells an applicant their affiliate application was not approved. Affiliate programs only. Transactional; its toggle cannot be changed.",
    },
    inviteAffiliate: {
      type: "object",
      description:
        "Invites a prospective affiliate to join the program. Its body must keep `{{affiliateInviteLink}}`. Affiliate programs only. Promotional; its toggle can be changed.",
    },
    affiliateApplicationStatusLink: {
      type: "object",
      description:
        "Sends an applicant a secure link to view their application status. Its body must keep `{{applicationStatusLink}}`. Affiliate programs only. Transactional; its toggle cannot be changed.",
    },
    affiliateApplicationEmailCorrection: {
      type: "object",
      description:
        "Asks an applicant to confirm a corrected email address. Its body must contain `{{identityVerificationLink}}`. Affiliate programs only. Transactional; its toggle cannot be changed.",
    },
    affiliateEmailChangeVerification: {
      type: "object",
      description:
        "Asks an affiliate to confirm a new account email address. Its body must contain `{{identityVerificationLink}}`. Affiliate programs only. Transactional; its toggle cannot be changed.",
    },
    settings: {
      type: "object",
      description:
        "Sender (`sender`), physical contact address (`contact`), and shared design (`design`) settings. The design object includes `unsubscribeAffiliateInvite` for direct affiliate invitation emails. Its read-only `layoutMode` is `INLINE` for new programs: bodies require `{{emailFooter}}` and may include `{{emailHeader}}`. Older programs omit `layoutMode` and keep their existing layout.",
      properties: {
        design: {
          type: "object",
          properties: {
            layoutMode: { type: "string", enum: ["INLINE"], readOnly: true,
              description: "Read-only email layout. `INLINE` requires `{{emailFooter}}` in each body; `{{emailHeader}}` is optional." },
            header: { type: ["string", "null"], maxLength: 150000, description: "Email header HTML." },
            footer: { type: ["string", "null"], maxLength: 150000, description: "Email footer HTML." },
            unsubscribePromotional: { type: "string", maxLength: 150000,
              description: "Unsubscribe footer for promotional emails. Must contain the tokens `{{unsubscribeLink}}`, `{{companyName}}`, and `{{address}}`." },
            unsubscribeInvite: { type: "string", maxLength: 150000,
              description: "Unsubscribe footer for invite emails. Must contain the tokens `{{unsubscribeLink}}`, `{{companyName}}`, and `{{address}}`." },
            unsubscribeAffiliateInvite: { type: "string", maxLength: 150000,
              description: "Unsubscribe footer for direct affiliate invitation emails. Must contain the tokens `{{unsubscribeLink}}`, `{{companyName}}`, and `{{address}}`." },
            unsubscribeTransactional: { type: "string", maxLength: 150000,
              description: "Footer for transactional emails. Must contain the tokens `{{companyName}}` and `{{address}}`." },
          },
        },
        contact: {
          type: "object",
          description:
            "The physical mailing address shown in your email footers (required by anti-spam laws such as the US CAN-SPAM Act).",
          properties: {
            // Null until the program sets its company name, address, and city; the API returns null for unset values.
            companyName: { type: ["string", "null"], maxLength: 255, description: "Company name. Required." },
            addressLine1: { type: ["string", "null"], maxLength: 255, description: "First address line. Required." },
            addressLine2: { type: ["string", "null"], maxLength: 255, description: "Second address line shown in email footers." },
            city: { type: ["string", "null"], maxLength: 255, description: "City. Required." },
            state: { type: ["string", "null"], maxLength: 255, description: "State, province, or region shown in email footers." },
            postalCode: { type: ["string", "null"], maxLength: 100, description: "Postal or ZIP code shown in email footers." },
            country: { type: ["string", "null"], maxLength: 100, description: "Free-text country (not validated as an ISO code)." },
          },
        },
        sender: {
          type: "object",
          properties: {
            // Null until the program sets a sender name; the API returns null for unset values.
            fromName: { type: ["string", "null"], maxLength: 100, description: "Sender name. When updating, omit to keep the current value or supply a non-empty name that is not an email address. `null` is not accepted on update." },
            replyToEmail: { type: "string", maxLength: 100, description: "Email address that receives replies. When updating, omit to keep the current value or supply a valid email address. `null` is not accepted on update." },
            fromEmail: {
              type: "string",
              readOnly: true,
              description: "Read-only sender email address. Change it in the dashboard after domain verification; omit it from an email configuration update.",
            },
          },
        },
      },
    },
  },
};

const CAMPAIGN_OPTIONS: ToolOutputSchema = {
  type: "object",
  description:
    "A program's options. Some fields are program-type specific. `GET` returns the full object; `PATCH` back only the fields you want to change.",
  properties: {
    requireManualRewardApproval: {
      type: "boolean",
      description: "Referral programs only. Hold each earned reward for manual approval before it unlocks.",
    },
    autoFulfillRewards: {
      type: "boolean",
      description: "Referral programs only. Automatically mark earned rewards as fulfilled. `false` permits manual fulfillment and does not establish a delivery failure.",
    },
    requireManualFraudApproval: {
      type: "boolean",
      description: "Flag suspected fraud for review instead of blocking signups automatically.",
    },
    autoBlockFraud: { type: "boolean", description: "Automatically block signups flagged as high fraud risk." },
    requireParticipantAuth: {
      type: "boolean",
      description: "Require returning participants to authenticate. Affiliate programs require `true`.",
    },
    enforceGdprCompliance: {
      type: "boolean",
      description: "Store only the minimum participant data (no IP addresses, fingerprints, or mobile instance ids).",
    },
    blockPaidAdsTraffic: {
      type: "boolean",
      description: "Do not attribute referrals from visitors who arrived through paid ads.",
    },
    attributionModel: {
      type: "string",
      enum: ["LAST_CLICK", "FIRST_CLICK"],
      description:
        "Selects which server-verified visit receives conversion credit within `referralCookieWindowDays`. `LAST_CLICK` is used when this field is missing, including for programs created before attribution models were configurable.",
    },
    referralCookieWindowDays: {
      type: "integer",
      enum: [1, 3, 7, 14, 30, 60, 90, 180, 365, 400],
      description: "How long a referral-link click is remembered in the visitor's browser, in days.",
    },
    referralCreditWindowDays: {
      type: ["integer", "null"],
      enum: [1, 3, 7, 14, 30, 60, 90, 180, 365, null],
      description:
        "How long a referred friend has to complete the qualifying action, in days. `null` means the credit never expires.",
    },
    affiliateApplicationMode: {
      type: "string",
      enum: ["OPEN_ENROLLMENT", "MANUAL_REVIEW", "AUTO_APPROVE"],
      description:
        "Affiliate programs only. How public signups join the program. `OPEN_ENROLLMENT` enrolls them directly; `MANUAL_REVIEW` collects an application you approve or deny; `AUTO_APPROVE` collects the application and approves it immediately. Switching to a reviewed mode requires a saved Program Page. Enrollment through the API, CSV import, dashboard, or invites is never blocked by this setting.",
    },
    affiliateReapplicationPolicy: {
      type: "string",
      enum: ["AFTER_COOLDOWN", "DISABLED"],
      description:
        "Affiliate programs only. Whether a denied applicant may apply again. `AFTER_COOLDOWN` (the default) allows a new application once `affiliateReapplicationCooldownDays` has passed; `DISABLED` never allows one.",
    },
    affiliateReapplicationCooldownDays: {
      type: "integer",
      description:
        "Affiliate programs only. How many days a denied applicant waits before they can apply again (1-365, default 30). Only used when `affiliateReapplicationPolicy` is `AFTER_COOLDOWN`.",
    },
    affiliateApplicationReviewEstimateBusinessDays: {
      type: ["integer", "null"],
      description:
        "Affiliate programs only. Optional review-time expectation shown to pending applicants, in business days (1-60). `null` clears it.",
    },
    payoutThreshold: {
      type: ["integer", "null"],
      description: `Affiliate programs only. Minimum payout ${MONEY_MINOR_UNITS}. \`0\` or \`null\` means no minimum.`,
    },
    compliance: {
      type: "object",
      description: "US state restrictions: `blockedUsStates`, the two-letter codes of the states the program is not available in.",
    },
    fraud: {
      type: "object",
      description:
        "Anti-fraud settings: `blockedEmails`/`blockedIps`/`blockedCountries` and matching allow lists, `blockBurnerEmails`, `blockDataCenterIps`, `blockHighRiskReferrers`, `autoBlockHighRiskIps`, per-IP signup rate limits, and `recaptcha`.",
    },
    taxDocumentation: {
      type: "object",
      description:
        "Affiliate programs only. Company billing details (name, address, VAT number) used on affiliate payout invoices and for VAT handling.",
    },
    notificationEmails: {
      type: "object",
      description: "Owner notification settings: `recipients` plus per-event `events` toggles.",
    },
    languages: {
      type: "object",
      description:
        "The languages the program runs in. Participants see the portal and program emails in their language. Translations are managed in the dashboard.",
      properties: {
        baseLanguage: {
          type: "string",
          description: `The language the program is written in (default \`en\`). Participants see it when their language is not one of the program's languages, and for untranslated text. ${PROGRAM_LANGUAGE_CODES_TEXT}`,
        },
        additionalLanguages: {
          type: "array",
          items: { type: "string" },
          description: "Other languages participants can see, besides `baseLanguage`, using the same codes. `PATCH` replaces the whole list; `[]` turns them off. The base language is dropped from the list and duplicates collapse. Removing a language keeps its translations.",
        },
        showFlags: {
          type: "boolean",
          description: "Shows a flag next to each language name in the language picker participants use. New programs start with `false`.",
        },
        flagCountries: {
          type: "object",
          additionalProperties: { type: ["string", "null"] },
          description: "The flag shown next to each language name when `showFlags` is on, keyed by language code (for example `{ en: 'GB' }`). Only languages with more than one flag to choose from are listed. Values are ISO 3166 country codes; `ES-CT` is Catalonia. Send `null` for a language to go back to its default flag.",
        },
        baseLanguageTranslation: {
          type: ["object", "null"],
          description: "Read-only. When `baseLanguage` is not `en`, how much of the program's text in the Program Editor is not in the base language yet. GrowSurf translates its own default text. Text the customer wrote stays as written until the customer translates it from Options > Languages in the dashboard. `null` when `baseLanguage` is `en`, or when the account does not include additional languages. It is ignored in updates.",
          properties: {
            untranslated: {
              type: "integer",
              description: "How many texts have no current translation in the base language. This includes default text GrowSurf is still translating, so it can stay high for a few minutes after `baseLanguage` changes.",
            },
            total: {
              type: "integer",
              description: "How many texts the Program Editor holds for this program.",
            },
          },
        },
      },
    },
  },
};

const CAMPAIGN_INSTALLATION: ToolOutputSchema = {
  type: "object",
  description:
    "A program's installation configuration. `referralTrigger` is only present for referral programs. `GET` returns the full object; `PATCH` back only the fields you want to change.",
  properties: {
    referralTrigger: {
      type: "string",
      enum: ["CUSTOM", "ON_SIGNUP"],
      description:
        "Referral programs only. `ON_SIGNUP` counts a referral as soon as the friend signs up; `CUSTOM` also requires a qualifying action. `CUSTOM` is available for programs installed on a website or a GrowSurf landing page.",
    },
    signupEvent: {
      type: "string",
      enum: ["FORM_DETECTION", "PROGRAMMATIC"],
      description:
        "The signup tracking method: automatic form detection, or participants added via the SDKs and REST API.",
    },
    shareUrl: {
      type: "string",
      description:
        "The landing page referred friends reach from a referral link. Set this before adding other origins to `allowedUrls`.",
    },
    useGrowSurfHostedLinks: {
      type: "boolean",
      description: "Use GrowSurf-hosted referral links that route clicks by the visitor's device. Mainly for mobile apps.",
    },
    offerPageRedirectSeconds: {
      type: ["integer", "null"],
      enum: [5, 10, 15, null],
      description:
        "Seconds a GrowSurf page with the Claim Offer Popup waits before redirecting a referred friend. Needs `useGrowSurfHostedLinks`. `null` means the page is off.",
    },
    allowedUrls: {
      type: "array",
      items: { type: "string" },
      description:
        "Every additional browser origin where the GrowSurf Window or SDK may run, including development origins such as `http://localhost:3000`. Preserve the full array when patching it. An origin absent from both `shareUrl` and this list can return `403`. Known shared-platform root domains, such as `github.io`, do not grant access. Add your site's hostname, such as `https://piedpiper.github.io`, or a domain you own. Path-based shared hosts, such as `unbouncepages.com`, require a domain you own. Each new entry must be a full URL that includes its scheme, such as `https://`.",
    },
    signup: {
      type: "object",
      description: "Custom signup-form settings (used with `FORM_DETECTION`).",
      properties: {
        isCustomForm: { type: "boolean", description: "Whether signups come from your own form." },
        url: { type: ["string", "null"], description: "The custom signup form URL." },
        redirectAfterSignup: { type: "boolean", description: "Whether the form redirects after submission." },
        redirectUrl: { type: ["string", "null"], description: "URL the signup form redirects to." },
        trackInputFields: { type: "boolean", description: "Whether signup form fields are watched for referral attribution." },
        additionalSignupUrls: {
          type: "array",
          items: { type: "string", maxLength: 500 },
          description:
            "Extra pages where GrowSurf watches signup form fields when `trackInputFields` is on. Each URL must include an `http(s)://` scheme and contain no `#!` or `??`. Duplicates are removed. Sending this array replaces the entire list.",
        },
        forms: {
          type: "array",
          maxItems: 500,
          description:
            "Forms GrowSurf listens to when `signupEvent` is `FORM_DETECTION`, as found by the dashboard form scan. A form counts only when `isSelected` is `true`; a selected form must have exactly one field whose `key` is `email`. A form sent back unchanged is not checked again. Sending this array replaces the entire list.",
          items: {
            type: "object",
            properties: {
              selector: { type: "string", maxLength: 500, description: "CSS selector for the form on the signup page." },
              isSelected: { type: "boolean", description: "Whether GrowSurf adds participants when this form is submitted." },
              id: { type: ["string", "null"], maxLength: 500, description: "The form's `id` attribute, if any." },
              name: { type: ["string", "null"], maxLength: 500, description: "The form's `name` attribute, if any." },
              className: { type: ["string", "null"], maxLength: 500, description: "The form's `class` attribute, if any." },
              fields: {
                type: "array",
                maxItems: 500,
                description: "The form's input fields and the participant value each one fills.",
                items: {
                  type: "object",
                  properties: {
                    selector: { type: "string", maxLength: 500, description: "CSS selector for the input inside the form." },
                    key: {
                      type: "string",
                      maxLength: 100,
                      description:
                        "The participant value this input fills: `email`, `firstName`, `lastName`, `ignore`, or a metadata key. An empty string means no value is chosen yet.",
                    },
                    include: { type: "boolean", description: "Whether GrowSurf reads this input when the form is submitted." },
                    id: { type: ["string", "null"], maxLength: 500, description: "The input's `id` attribute, if any." },
                    name: { type: ["string", "null"], maxLength: 500, description: "The input's `name` attribute, if any." },
                    className: { type: ["string", "null"], maxLength: 500, description: "The input's `class` attribute, if any." },
                    type: { type: ["string", "null"], maxLength: 500, description: "The input's `type` attribute, if any." },
                  },
                },
              },
            },
          },
        },
      },
    },
    mobile: {
      type: "object",
      description: "GrowSurf iOS and Android SDK settings.",
      properties: {
        isEnabled: { type: "boolean", description: "Whether the mobile SDK is enabled for the program." },
        publicKey: { type: "string", description: "The publishable mobile SDK key. Read-only." },
        iosAttributionUrl: { type: ["string", "null"], description: "iOS attribution URL for mobile referral links." },
        iosAppStoreUrl: { type: ["string", "null"], description: "iOS App Store URL for mobile referral links." },
        androidPackageName: { type: ["string", "null"], description: "Android package name (e.g. `com.example.app`)." },
        androidAppStoreUrl: { type: ["string", "null"], description: "Google Play Store URL for mobile referral links." },
      },
    },
    instructionSelections: {
      type: "object",
      description: "Saved choices shown in the Program Editor installation guide.",
      properties: {
        webTracking: { type: "string", enum: ["hosted", "website"], description: "Web referral tracking guide shown in step 1. Referral programs only; does not change the referral setup." },
        platform: { type: "string", enum: ["web", "ios", "android"], description: "Platform shown in step 1." },
        mobileAttributionProvider: {
          type: "string",
          enum: ["branch", "appsflyer", "adjust", "singular", "other"],
          description: "Mobile attribution provider selected for the guide.",
        },
        stepProviders: {
          type: "object",
          description: "Selected method for each installation step; affiliate and referral choices depend on program type.",
          properties: {
            step2Signup: { type: "string", enum: ["restApi", "javascript"], description: "Signup method shown in step 2." },
            step2Affiliate: { type: "string", enum: ["stripe", "chargebee", "recurly", "restApi"], description: "Affiliate step 2 method." },
            step2Referral: {
              type: "string",
              enum: ["restApi", "zapier", "stripe", "chargebee", "recurly", "paypal", "hubspot", "highlevel", "salesforce", "klaviyo", "customerio", "baskHealth", "telegra", "mdIntegrations", "lithos", "carevalidate"],
              description:
                "Referral step 2 method. `baskHealth`, `telegra`, `mdIntegrations`, `lithos`, and `carevalidate` are available only for programs with the `TELEHEALTH` goal.",
            },
            step3Affiliate: { type: "string", enum: ["paypal", "wise"], description: "Affiliate payout method shown in step 3." },
            step3Referral: {
              type: "string",
              enum: ["webhooks", "zapier", "paypal", "tangocard", "tremendous", "stripe", "chargebee", "recurly", "baskHealth"],
              description: "Referral reward method shown in step 3. `baskHealth` is available only for programs with the `TELEHEALTH` goal.",
            },
          },
        },
      },
    },
  },
};

const TEAM: ToolOutputSchema = {
  type: "object",
  description: "The team bound to the API key or OAuth connection.",
  properties: {
    name: { type: "string", description: "The team's display name." },
    verificationStatus: {
      type: "string",
      enum: ["NOT_REQUESTED", "REQUESTED", "VERIFIED"],
      description: "Team verification state. `VERIFIED` is required before a program can send participant emails.",
    },
    verificationRequestedAt: {
      type: ["integer", "null"],
      description: "When verification was last requested, as a Unix timestamp in milliseconds.",
    },
  },
};

const VERIFICATION_EMAIL_RESPONSE: ToolOutputSchema = {
  type: "object",
  properties: {
    success: { type: "boolean", description: "Whether the verification email request was accepted." },
    status: { type: "string", enum: ["SENT"], description: "Status of the verification email request." },
  },
};

const CAMPAIGN_ANALYTICS_TOTALS = {
  type: "object",
  description:
    "Analytics totals: `invites`, `impressions`, `uniqueImpressions`, `participants`, `referrals`, `referralCreditPendings`, `referralCreditExpireds`, per-channel share counts (`emailShares`, `twitterShares`, `copyRefLinkShares`, ...), and for affiliate programs `totalRevenue` and `totalCommissions` " +
    `(${MONEY_MINOR_UNITS}) plus \`totalCommissionCount\` and \`uniqueCommissionReferrals\`.`,
  properties: {
    invites: { type: "integer", description: "Invites sent by participants." },
    impressions: { type: "integer", description: "Total referral-link views." },
    uniqueImpressions: { type: "integer", description: "Unique referral-link views." },
    participants: { type: "integer", description: "Participants added." },
    referrals: { type: "integer", description: "Referrals whose credit has been awarded." },
    referralCreditPendings: {
      type: "integer",
      description: "Referred friends whose referral credit has not yet been awarded.",
    },
    referralCreditExpireds: {
      type: "integer",
      description: "Referred friends whose referral-credit window expired before credit was awarded.",
    },
    emailShares: { type: "integer", description: "Shares through email." },
    facebookShares: { type: "integer", description: "Shares through Facebook." },
    twitterShares: { type: "integer", description: "Shares through Twitter/X." },
    threadsShares: { type: "integer", description: "Shares through Threads." },
    blueskyShares: { type: "integer", description: "Shares through Bluesky." },
    pinterestShares: { type: "integer", description: "Shares through Pinterest." },
    linkedInShares: { type: "integer", description: "Shares through LinkedIn." },
    smsShares: { type: "integer", description: "Shares through SMS." },
    messengerShares: { type: "integer", description: "Shares through Messenger." },
    whatsAppShares: { type: "integer", description: "Shares through WhatsApp." },
    wechatShares: { type: "integer", description: "Shares through WeChat." },
    telegramShares: { type: "integer", description: "Shares through Telegram." },
    qrcodeShares: { type: "integer", description: "Shares through QR code." },
    redditShares: { type: "integer", description: "Shares through Reddit." },
    tumblrShares: { type: "integer", description: "Shares through Tumblr." },
    copyRefLinkShares: { type: "integer", description: "Times participants copied their referral link." },
    iosNativeShares: { type: "integer", description: "Shares through iOS native sharing." },
    androidNativeShares: { type: "integer", description: "Shares through Android native sharing." },
    totalRevenue: {
      type: "integer",
      description: `Affiliate programs only. Revenue ${MONEY_MINOR_UNITS}.`,
    },
    totalCommissions: {
      type: "integer",
      description: `Affiliate programs only. Commissions ${MONEY_MINOR_UNITS}.`,
    },
    totalCommissionCount: {
      type: "integer",
      description: "Affiliate programs only. Number of commission records.",
    },
    uniqueCommissionReferrals: {
      type: "integer",
      description:
        "Affiliate programs only. Number of unique referred participants represented by commissions in the requested timeframe.",
    },
  },
  additionalProperties: { type: "integer" },
} as const;

const REWARD_STATUS_COUNT_PROPERTIES = {
  unapproved: { type: "integer", description: "Rewards awaiting customer review." },
  unfulfilled: { type: "integer", description: "Customer-approved rewards that have not been fulfilled." },
  completed: { type: "integer", description: "Rewards that have been fulfilled." },
} as const;

const COMMISSION_STATUS_METRIC = {
  type: "object",
  properties: {
    count: { type: "integer", description: "Commissions in this status." },
    totalAmount: { type: "integer", description: `Total commission amount ${MONEY_MINOR_UNITS}.` },
    totalRevenue: { type: "integer", description: `Total attributed revenue ${MONEY_MINOR_UNITS}.` },
  },
} as const;

const PAYOUT_STATUS_METRIC = {
  type: "object",
  properties: {
    count: { type: "integer", description: "Payouts in this status." },
    totalAmount: { type: "integer", description: `Total payout amount ${MONEY_MINOR_UNITS}.` },
  },
} as const;

const EMAIL_ANALYTICS_COUNT_PROPERTIES = {
  sent: { type: "integer", description: "Emails accepted for delivery." },
  delivered: { type: "integer", description: "Emails delivered or subsequently opened or clicked." },
  opened: { type: "integer", description: "Emails opened at least once." },
  clicked: { type: "integer", description: "Emails with at least one tracked link click." },
  bounced: { type: "integer", description: "Emails that bounced." },
  spamComplaints: { type: "integer", description: "Emails reported as spam." },
} as const;

const EMAIL_ANALYTICS_METRIC_PROPERTIES = {
  ...EMAIL_ANALYTICS_COUNT_PROPERTIES,
  deliveryRate: { type: "number", description: "Delivered divided by sent, from 0 to 1." },
  openRate: { type: "number", description: "Opened divided by delivered emails with open tracking enabled, from 0 to 1; zero when none qualify." },
  clickRate: { type: "number", description: "Clicked divided by delivered emails with click tracking enabled, from 0 to 1; zero when none qualify." },
  bounceRate: { type: "number", description: "Bounced divided by sent, from 0 to 1." },
} as const;

const EMAIL_ANALYTICS_RESPONSE = {
  type: "object",
  description: "Sent, delivered, opened, clicked, bounced, and spam complaint metrics for program emails in the requested window.",
  properties: {
    ...EMAIL_ANALYTICS_METRIC_PROPERTIES,
    byType: {
      type: "array",
      description: "Metrics grouped by configured email type, ordered by `emailType`.",
      items: {
        type: "object",
        properties: {
          emailType: { type: "string", description: "Configured program email type or step." },
          ...EMAIL_ANALYTICS_METRIC_PROPERTIES,
        },
      },
    },
    coverageStartDate: {
      type: ["integer", "null"],
      description: "Earliest expected complete coverage date (Unix ms), or `null` when unavailable.",
    },
    isPartial: {
      type: "boolean",
      description: "Whether the requested window starts before `coverageStartDate` or some emails lack open, click, or spam complaint tracking. Totals can be incomplete.",
    },
  },
} as const;

const ANALYTICS_AVAILABILITY = {
  type: "string",
  enum: ["AVAILABLE", "PARTIAL", "UNAVAILABLE"],
  description: "Whether the value is complete, partial, or unavailable for the requested bounds.",
} as const;

const ANALYTICS_UNAVAILABLE_REASON = {
  type: ["string", "null"],
  enum: [
    "COVERAGE_UNAVAILABLE",
    "PRE_COVERAGE",
    "PARTIAL_COVERAGE",
    "INSUFFICIENT_COVERAGE",
    "EMPTY_DENOMINATOR",
    "QUERY_LIMIT_EXCEEDED",
    "PARTICIPANT_NOT_ELIGIBLE",
    null,
  ],
  description: "Why a value is partial or unavailable, or `null` when it is available.",
} as const;

const ENGAGEMENT_METRIC = {
  type: "object",
  description: "One engagement value with explicit availability.",
  properties: {
    state: ANALYTICS_AVAILABILITY,
    value: { type: ["number", "null"], description: "Measured value, or `null` when unavailable." },
    reason: ANALYTICS_UNAVAILABLE_REASON,
    delta: { type: "number", description: "Optional current-minus-previous difference on comparison metrics." },
  },
} as const;

const ENGAGEMENT_TOTALS = {
  type: "object",
  description: "Unique participant metrics and action totals for one activity period.",
  properties: {
    activeParticipants: { ...ENGAGEMENT_METRIC, description: "Eligible participants with a signed-in portal view." },
    sharingParticipants: { ...ENGAGEMENT_METRIC, description: "Eligible participants with an accepted share action." },
    sharingRate: { ...ENGAGEMENT_METRIC, description: "Sharing participants divided by active participants." },
    repeatActiveParticipants: {
      ...ENGAGEMENT_METRIC,
      description: "Eligible participants active on at least two distinct program-local days.",
    },
    repeatSharingParticipants: {
      ...ENGAGEMENT_METRIC,
      description: "Eligible participants who shared on at least two distinct program-local days.",
    },
    retainedActiveParticipants: {
      ...ENGAGEMENT_METRIC,
      description: "Eligible participants active in both the current and previous equal periods.",
    },
    portalViews: { ...ENGAGEMENT_METRIC, description: "Total accepted signed-in portal-view actions." },
    shareActions: { ...ENGAGEMENT_METRIC, description: "Total accepted referral-link share actions." },
  },
} as const;

const ENGAGEMENT_COMPARISON_METRICS = {
  type: "object",
  properties: {
    activeParticipants: { ...ENGAGEMENT_METRIC, description: "Change in unique active participants." },
    sharingParticipants: { ...ENGAGEMENT_METRIC, description: "Change in unique sharing participants." },
    repeatActiveParticipants: { ...ENGAGEMENT_METRIC, description: "Change in repeat active participants." },
    repeatSharingParticipants: { ...ENGAGEMENT_METRIC, description: "Change in repeat sharing participants." },
    portalViews: { ...ENGAGEMENT_METRIC, description: "Change in total signed-in portal views." },
    shareActions: { ...ENGAGEMENT_METRIC, description: "Change in total accepted share actions." },
  },
} as const;

const CAMPAIGN_ENGAGEMENT_ANALYTICS = {
  type: "object",
  description: "Opt-in participant engagement grouped by when activity occurred.",
  properties: {
    coverageStartAt: {
      type: ["integer", "null"],
      description: "Earliest expected complete capture time (Unix ms), or `null` until coverage begins.",
    },
    metricContractVersion: { type: "integer", description: "Shared activation and engagement metric version." },
    programType: { type: "string", enum: ["REFERRAL", "AFFILIATE"], description: "Program eligibility model." },
    timezone: { type: "string", description: "IANA timezone used for interval and distinct-day calculations." },
    interval: { type: "string", enum: ["day", "week", "month"], description: "Bucket size used for `series`." },
    platform: {
      type: "object",
      description: "Requested and applied client-platform filter.",
      properties: {
        requested: { type: "string", enum: ["ALL", "WEB", "IOS", "ANDROID"] },
        applied: { type: "string", enum: ["ALL", "WEB", "IOS", "ANDROID"] },
        state: ANALYTICS_AVAILABILITY,
      },
    },
    period: {
      type: "object",
      description: "Exact half-open current and previous activity bounds.",
      properties: {
        from: { type: "integer", description: "Inclusive requested activity start (Unix ms)." },
        to: { type: "integer", description: "Exclusive requested activity end (Unix ms)." },
        effectiveFrom: { type: ["integer", "null"], description: "Measured start after coverage, or `null`." },
        previousFrom: { type: "integer", description: "Inclusive previous-period start (Unix ms)." },
        previousTo: { type: "integer", description: "Exclusive previous-period end (Unix ms)." },
      },
    },
    state: ANALYTICS_AVAILABILITY,
    reason: ANALYTICS_UNAVAILABLE_REASON,
    totals: ENGAGEMENT_TOTALS,
    previousPeriod: {
      type: "object",
      description: "Engagement totals for the immediately previous equal activity period.",
      properties: {
        state: ANALYTICS_AVAILABILITY,
        reason: ANALYTICS_UNAVAILABLE_REASON,
        totals: { ...ENGAGEMENT_TOTALS, type: ["object", "null"] },
      },
    },
    comparison: {
      type: "object",
      description: "Current-versus-previous engagement changes.",
      properties: {
        state: ANALYTICS_AVAILABILITY,
        reason: ANALYTICS_UNAVAILABLE_REASON,
        metrics: { ...ENGAGEMENT_COMPARISON_METRICS, type: ["object", "null"] },
      },
    },
    series: {
      type: "array",
      description: "Continuous half-open activity intervals in ascending order.",
      items: {
        type: "object",
        properties: {
          from: { type: "integer", description: "Inclusive interval start (Unix ms)." },
          to: { type: "integer", description: "Exclusive interval end (Unix ms)." },
          activeParticipants: { type: "integer", description: "Unique active participants." },
          sharingParticipants: { type: "integer", description: "Unique sharing participants." },
          portalViews: { type: "integer", description: "Total signed-in portal views." },
          shareActions: { type: "integer", description: "Total accepted share actions." },
        },
      },
    },
    breakdowns: {
      type: "object",
      description: "Engagement grouped by platform, portal source, and share channel.",
      properties: {
        platforms: {
          type: "array",
          items: {
            type: "object",
            properties: {
              key: { type: "string", enum: ["WEB", "IOS", "ANDROID"] },
              activeParticipants: { type: "integer" },
              sharingParticipants: { type: "integer" },
              portalViews: { type: "integer" },
              shareActions: { type: "integer" },
            },
          },
        },
        portalViewSources: {
          type: "array",
          items: {
            type: "object",
            properties: {
              key: {
                type: "string",
                enum: ["DEFAULT_LAUNCHER", "SDK_OPEN", "CSS_CLASS", "EMBEDDABLE_ELEMENT", "HOSTED_PORTAL", "NATIVE_WINDOW", "UNKNOWN"],
              },
              activeParticipants: { type: "integer" },
              portalViews: { type: "integer" },
            },
          },
        },
        shareChannels: {
          type: "array",
          items: {
            type: "object",
            properties: {
              key: { type: "string", description: "Stable share-channel key." },
              sharingParticipants: { type: "integer" },
              shareActions: { type: "integer" },
            },
          },
        },
        firstShareChannels: {
          type: "array",
          items: {
            type: "object",
            properties: {
              key: { type: "string", description: "Stable first-share channel key." },
              sharingParticipants: { type: "integer" },
            },
          },
        },
      },
    },
  },
} as const;

const CAMPAIGN_ANALYTICS_RESPONSE: ToolOutputSchema = {
  type: "object",
  properties: {
    analytics: CAMPAIGN_ANALYTICS_TOTALS,
    startDate: { type: "integer", description: "Start of the analytics timeframe, as a Unix timestamp in milliseconds." },
    endDate: { type: "integer", description: "End of the analytics timeframe, as a Unix timestamp in milliseconds." },
    series: {
      type: "array",
      items: {
        type: "object",
        description: "Per-period analytics totals plus `periodStart` (Unix ms, UTC).",
        properties: {
          periodStart: { type: "integer", description: "Start of the period (Unix ms, UTC)." },
          ...CAMPAIGN_ANALYTICS_TOTALS.properties,
          email: {
            type: "object",
            description: "Per-period email counts. Present only when `include` contains `email`.",
            properties: EMAIL_ANALYTICS_COUNT_PROPERTIES,
          },
        },
      },
      description: "Per-period totals in ascending order. Present only when `interval` is `day`, `week`, or `month`.",
    },
    email: EMAIL_ANALYTICS_RESPONSE,
    engagement: CAMPAIGN_ENGAGEMENT_ANALYTICS,
    previousPeriod: {
      type: "object",
      description:
        "Totals for the equal-length window immediately before the requested one (`analytics`, `startDate`, `endDate`). Present only when `include` contains `previousPeriod`.",
      properties: {
        analytics: {
          ...CAMPAIGN_ANALYTICS_TOTALS,
          description: "Campaign analytics totals for the previous comparison timeframe.",
        },
        startDate: { type: "integer", description: "Start of the previous comparison timeframe (Unix ms)." },
        endDate: { type: "integer", description: "End of the previous comparison timeframe (Unix ms)." },
        email: {
          ...EMAIL_ANALYTICS_RESPONSE,
          description: "Previous-window email metrics when `include` contains both `previousPeriod` and `email`.",
        },
      },
    },
    statusCounts: {
      type: "object",
      description:
        "Status-count breakdowns: dashboard-aligned reward counts, and for affiliate programs `affiliateStatus`, `commissionStatus`, and `payoutStatus` " +
        `(counts and amounts ${MONEY_MINOR_UNITS}). Present only when \`include\` contains \`statusCounts\`.`,
      properties: {
        currencyISO: {
          type: "string",
          description: "Program currency for money amounts in the status breakdown.",
        },
        rewardStatus: {
          type: "object",
          description: "Reward counts. These are separate from referral-credit status.",
          properties: REWARD_STATUS_COUNT_PROPERTIES,
        },
        affiliateStatus: {
          type: "object",
          description: "Affiliate programs only. Participant counts keyed by affiliate status.",
          additionalProperties: { type: "integer" },
        },
        commissionStatus: {
          type: "object",
          description: "Affiliate programs only. Commission counts and amounts by status.",
          properties: {
            pending: { ...COMMISSION_STATUS_METRIC, description: "Pending commissions." },
            approved: { ...COMMISSION_STATUS_METRIC, description: "Approved commissions." },
            paid: { ...COMMISSION_STATUS_METRIC, description: "Paid commissions." },
            reversed: { ...COMMISSION_STATUS_METRIC, description: "Reversed commissions." },
          },
        },
        payoutStatus: {
          type: "object",
          description: "Affiliate programs only. Payout counts and amounts by status.",
          properties: {
            upcoming: { ...PAYOUT_STATUS_METRIC, description: "Upcoming payouts." },
            queued: { ...PAYOUT_STATUS_METRIC, description: "Queued payouts." },
            issued: { ...PAYOUT_STATUS_METRIC, description: "Issued payouts." },
            failed: { ...PAYOUT_STATUS_METRIC, description: "Failed payouts." },
            reversed: { ...PAYOUT_STATUS_METRIC, description: "Reversed payouts." },
            attention: {
              ...PAYOUT_STATUS_METRIC,
              description: "Queued or issued Wise payouts that are paused until a refund is confirmed.",
            },
          },
        },
      },
    },
    rates: {
      type: "object",
      description: "Referral rates can exceed 1. A rate is 0 when its denominator is 0. Present only when `include` contains `rates`.",
      properties: {
        referralConversionRate: { type: "number", description: "`referrals` divided by `uniqueImpressions`." },
        participationRate: { type: "number", description: "`participants` divided by `uniqueImpressions`." },
        sharesPerParticipant: { type: "number", description: "Total shares across channels divided by `participants`." },
      },
    },
  },
};

const ACTIVATION_STAGE_KEYS = [
  "ELIGIBLE",
  "PORTAL_VIEWED",
  "SHARE_ACTION",
  "UNIQUE_REFERRAL_VISIT",
  "LEAD",
  "CREDITED_REFERRAL",
] as const;

const ACTIVATION_STALLED_SEGMENT_KEYS = [
  "ELIGIBLE_NO_PORTAL_VIEW",
  "PORTAL_VIEWED_NO_SHARE_ACTION",
  "SHARED_NO_UNIQUE_REFERRAL_VISIT",
  "UNIQUE_VISIT_NO_LEAD",
  "LEAD_NO_CREDITED_REFERRAL",
] as const;

const ACTIVATION_COHORT_BOUNDS = {
  type: "object",
  description: "Exact half-open eligibility cohort and observation maturity dates.",
  properties: {
    from: { type: "integer", description: "Inclusive selected cohort start (Unix ms)." },
    to: { type: "integer", description: "Exclusive selected cohort end (Unix ms)." },
    effectiveFrom: { type: ["integer", "null"], description: "Measured cohort start after coverage, or `null`." },
    maturedAt: { type: "integer", description: "Earliest time the cohort has its complete observation window." },
    asOf: { type: "integer", description: "Server time used to determine cohort maturity." },
    anchorField: {
      type: "string",
      enum: ["enrolledAsAdvocateAt", "approvedAsAffiliateAt"],
      description: "Eligibility milestone used to place participants in the cohort.",
    },
  },
} as const;

const ACTIVATION_COHORT_RESULT = {
  type: "object",
  description: "Strict activation metrics for one exact enrollment cohort.",
  properties: {
    state: ANALYTICS_AVAILABILITY,
    reason: ANALYTICS_UNAVAILABLE_REASON,
    cohort: ACTIVATION_COHORT_BOUNDS,
    strictStages: {
      type: ["array", "null"],
      description: "Ordered monotonic stages, or `null` when the cohort is unavailable.",
      items: {
        type: "object",
        properties: {
          key: { type: "string", enum: ACTIVATION_STAGE_KEYS, description: "Stable strict-stage key." },
          count: { type: "integer", description: "Participants who reached this and every prior stage." },
          conversionRateFromPrior: { type: ["number", "null"], description: "Count divided by prior-stage count." },
          conversionRateFromEligible: { type: ["number", "null"], description: "Count divided by eligible participants." },
          dropOffCount: { type: ["integer", "null"], description: "Prior-stage count minus this count." },
          dropOffRate: { type: ["number", "null"], description: "Drop-off count divided by prior-stage count." },
          medianTimeToStageMs: { type: ["number", "null"], description: "Median elapsed time from eligibility." },
          stalledSegmentKey: {
            type: ["string", "null"],
            enum: [...ACTIVATION_STALLED_SEGMENT_KEYS, null],
            description: "Gap before this stage, or `null` for `ELIGIBLE`.",
          },
        },
      },
    },
    rawStageCounts: {
      type: ["object", "null"],
      description: "Raw counts before strict stage-order enforcement, or `null` when unavailable.",
      properties: Object.fromEntries(
        ACTIVATION_STAGE_KEYS.map((key) => [key, { type: "integer", description: `Raw ${key} participant count.` }]),
      ),
    },
    stalledSegments: {
      type: ["array", "null"],
      description: "Exact gaps between consecutive strict stages, or `null` when unavailable.",
      items: {
        type: "object",
        properties: {
          key: { type: "string", enum: ACTIVATION_STALLED_SEGMENT_KEYS },
          fromStage: { type: "string", enum: ACTIVATION_STAGE_KEYS.slice(0, -1) },
          toStage: { type: "string", enum: ACTIVATION_STAGE_KEYS.slice(1) },
          count: { type: "integer", description: "Participants in this stage gap." },
        },
      },
    },
    outcomes: {
      type: ["object", "null"],
      description: "Program-specific outcomes outside the strict funnel, or `null` when unavailable.",
      properties: {
        FIRST_REWARD: {
          type: "object",
          description: "Referral programs only. Participants who received a first referrer-side reward.",
          properties: { count: { type: "integer" } },
        },
        FIRST_COMMISSION: {
          type: "object",
          description: "Affiliate programs only. Participants who received a first commission.",
          properties: { count: { type: "integer" } },
        },
        PAYOUT_SETUP_COMPLETED: {
          type: "object",
          description: "Participants who completed payout setup.",
          properties: { count: { type: "integer" } },
        },
      },
    },
    largestDrop: {
      type: ["object", "null"],
      description: "Highest percentage loss between consecutive stages, or `null` without a valid denominator.",
      properties: {
        fromStage: { type: "string", description: "Strict stage before the largest drop." },
        toStage: { type: "string", description: "Strict stage after the largest drop." },
        count: { type: "integer", description: "Participants lost between the stages." },
        rate: { type: "number", description: "Lost participants divided by the prior-stage count." },
        stalledSegmentKey: { type: "string", enum: ACTIVATION_STALLED_SEGMENT_KEYS },
        improvementAreaKey: {
          type: "string",
          enum: [
            "PORTAL_ACCESS",
            "SHARING_EXPERIENCE",
            "SHARE_EFFECTIVENESS",
            "VISITOR_SIGNUP",
            "ATTRIBUTION_AND_QUALIFICATION",
          ],
        },
        improvementArea: { type: "string", description: "Participant experience related to the drop." },
      },
    },
  },
} as const;

const CAMPAIGN_ACTIVATION_ANALYTICS_RESPONSE: ToolOutputSchema = {
  type: "object",
  description: "Activation grouped by eligibility cohort, with a fixed observation window per participant.",
  properties: {
    coverageStartAt: {
      type: ["integer", "null"],
      description: "Earliest expected complete activation capture time (Unix ms), or `null` until coverage begins.",
    },
    metricContractVersion: { type: "integer", description: "Shared activation and engagement metric version." },
    programType: { type: "string", enum: ["REFERRAL", "AFFILIATE"], description: "Program eligibility model." },
    timezone: { type: "string", description: "IANA timezone used to advance cohort boundaries." },
    cohortInterval: { type: "string", enum: ["day", "week", "month"], description: "Bucket size for `cohorts`." },
    observationWindowDays: { type: "integer", enum: [7, 30], description: "Days after eligibility in which stages count." },
    portalViewedLabel: {
      type: "string",
      enum: ["Referral portal viewed", "Affiliate portal viewed"],
      description: "Program-specific display label for the stable `PORTAL_VIEWED` stage.",
    },
    portalViewedHelperText: { type: "string", description: "Display definition for a qualifying signed-in portal view." },
    aggregate: ACTIVATION_COHORT_RESULT,
    cohorts: {
      type: "array",
      description: "Selected range split into exact half-open eligibility-cohort buckets.",
      items: ACTIVATION_COHORT_RESULT,
    },
  },
};

const PARTICIPANT_ACTIVATION_ANALYTICS = {
  type: "object",
  description: "Opt-in covered eligibility and first-milestone analytics for one participant.",
  properties: {
    coverageStartAt: {
      type: ["integer", "null"],
      description: "Earliest expected complete participant activation capture time (Unix ms).",
    },
    metricContractVersion: { type: "integer", description: "Shared activation and engagement metric version." },
    programType: { type: "string", enum: ["REFERRAL", "AFFILIATE"], description: "Program eligibility model." },
    state: ANALYTICS_AVAILABILITY,
    reason: ANALYTICS_UNAVAILABLE_REASON,
    cohort: {
      type: "object",
      description: "Program-specific eligibility anchor and covered value.",
      properties: {
        anchorField: { type: "string", enum: ["enrolledAsAdvocateAt", "approvedAsAffiliateAt"] },
        anchorAt: {
          type: ["integer", "null"],
          description: "Covered anchor time (Unix ms). `null` is unknown and does not mean enrollment never occurred.",
        },
      },
    },
    enrolledAsAdvocateAt: {
      type: ["integer", "null"],
      description: "Referral only. Covered advocate enrollment (Unix ms); `null` does not mean enrollment never occurred.",
    },
    milestones: {
      type: "object",
      description: "Covered first milestones. A `null` value is unknown and does not mean the action never happened.",
      properties: {
        firstPortalViewedAt: { type: ["integer", "null"], description: "First covered signed-in portal view (Unix ms)." },
        firstReferralLinkCopiedAt: { type: ["integer", "null"], description: "First covered referral-link copy (Unix ms)." },
        firstShareAt: { type: ["integer", "null"], description: "First covered accepted share action (Unix ms)." },
        firstShareChannel: {
          type: ["string", "null"],
          enum: [
            "email",
            "facebook",
            "twitter",
            "linkedin",
            "pinterest",
            "threads",
            "bluesky",
            "sms",
            "messenger",
            "whatsapp",
            "wechat",
            "telegram",
            "reddit",
            "tumblr",
            "qrcode",
            "copyRefLink",
            "iosNativeShare",
            "androidNativeShare",
            null,
          ],
          description: "Channel for `firstShareAt`, or `null` when the first covered share is unavailable.",
        },
        firstUniqueClickAt: { type: ["integer", "null"], description: "First covered unique referral visit (Unix ms)." },
        firstLeadAt: { type: ["integer", "null"], description: "First covered referred lead (Unix ms)." },
        firstReferralAt: { type: ["integer", "null"], description: "First covered credited referral (Unix ms)." },
        firstRewardAt: { type: ["integer", "null"], description: "Referral only. First covered participant reward (Unix ms)." },
        firstCommissionAt: { type: ["integer", "null"], description: "Affiliate only. First covered commission (Unix ms)." },
        payoutSetupCompletedAt: { type: ["integer", "null"], description: "First covered payout-setup completion (Unix ms)." },
      },
    },
  },
} as const;

const PARTICIPANT_ANALYTICS_RESPONSE: ToolOutputSchema = {
  type: "object",
  properties: {
    analytics: {
      type: "object",
      description: "All-time participant analytics totals. Date-window parameters do not filter these fields.",
      properties: {
        referrals: { type: "integer", description: "All-time referrals credited to this participant." },
        monthlyReferrals: { type: "integer", description: "Referrals credited in the current month." },
        leads: { type: "integer", description: "Current pending referral credits." },
        expiredReferrals: { type: "integer", description: "Expired referral credits." },
        impressions: { type: "integer", description: "Total referral-link views." },
        uniqueImpressions: { type: "integer", description: "Unique referral-link views." },
        invitesSent: { type: "integer", description: "Invites sent by this participant." },
        rewardStatus: {
          type: "object",
          description: "This participant's reward counts, separate from referral-credit status.",
          properties: REWARD_STATUS_COUNT_PROPERTIES,
        },
        referralRevenue: {
          type: "integer",
          description: `Affiliate only. Revenue attributed to this participant's referrals, ${MONEY_MINOR_UNITS}.`,
        },
        totalCommissions: { type: "integer", description: `Affiliate only. Total commissions earned, ${MONEY_MINOR_UNITS}.` },
        totalPaidOut: { type: "integer", description: `Affiliate only. Total paid out, ${MONEY_MINOR_UNITS}.` },
        upcomingPayout: {
          type: "integer",
          description: `Affiliate only. Approved commissions ready to pay, ${MONEY_MINOR_UNITS}.`,
        },
        currencyISO: { type: "string", description: "Program currency for the money metrics." },
      },
    },
    ranks: {
      type: "object",
      description: "Leaderboard ranks for this participant.",
      properties: {
        rank: { type: ["integer", "null"], description: "All-time rank (1-indexed), or `null` when unranked." },
        monthlyRank: { type: ["integer", "null"], description: "Current-month rank, or `null` when unranked." },
        prevMonthlyRank: { type: ["integer", "null"], description: "Previous-month rank, or `null` when unranked." },
      },
    },
    shareCount: {
      type: "object",
      additionalProperties: { type: "integer" },
      description: "Per-channel share counts (e.g. `email`, `facebook`, `twitter`).",
    },
    activation: PARTICIPANT_ACTIVATION_ANALYTICS,
    series: {
      type: "array",
      items: {
        type: "object",
        description: "Per-period activity totals plus `periodStart` (Unix ms, UTC).",
        properties: {
          periodStart: { type: "integer", description: "Start of the period (Unix ms, UTC)." },
          ...CAMPAIGN_ANALYTICS_TOTALS.properties,
          email: {
            type: "object",
            description: "Per-period email counts when both optional values are requested.",
            properties: EMAIL_ANALYTICS_COUNT_PROPERTIES,
          },
          portalViews: {
            type: ["integer", "null"],
            description: "Covered signed-in portal views, or `null` outside known coverage.",
          },
          shareActions: {
            type: ["integer", "null"],
            description: "Covered accepted share actions, or `null` outside known coverage.",
          },
        },
      },
      description: "This participant's per-period activity. Present when `include` contains `series`.",
    },
    email: EMAIL_ANALYTICS_RESPONSE,
    startDate: { type: "integer", description: "Window start (Unix ms). Present with `series` or `email`." },
    endDate: { type: "integer", description: "Window end (Unix ms). Present with `series` or `email`." },
  },
};

const PARTICIPANT_LIST_RESPONSE: ToolOutputSchema = {
  type: "object",
  properties: {
    participants: {
      type: "array",
      items: {
        type: "object",
        description: "A participant. Shape is documented on the `growsurf_get_participant` tool.",
      },
      description: "Participants returned for this page.",
    },
    limit: { type: "integer", description: "Maximum number of participants requested for this page." },
    nextId: {
      type: ["string", "null"],
      description: "Participant id to pass as `nextId` for the next page, or `null` when there are no more results.",
    },
  },
};

const BULK_DELETE_PARTICIPANTS_RESPONSE: ToolOutputSchema = {
  type: "object",
  description:
    "Bulk delete outcome. A `202` response includes `analyticsErasure` when analytics erasure is pending. Both `200` and `202` responses can include `NOT_FOUND` or `ERROR` rows, so check the summary.",
  properties: {
    analyticsErasure: {
      type: "object",
      description: "Analytics erasure is pending. Reports can retain removed participants until erasure completes. Do not repeat successful deletions.",
      properties: {
        status: { type: "string", enum: ["pending"], description: "Erasure has been accepted but is not confirmed complete." },
        operationId: { type: "string", description: "Opaque reference for support inquiries about this analytics erasure." },
      },
    },
    summary: {
      type: "object",
      description: "Counts across all submitted entries.",
      properties: {
        total: { type: "integer", description: "Entries submitted in this request." },
        deletedCount: { type: "integer", description: "Entries that resolved to a participant and were deleted." },
        notFoundCount: { type: "integer", description: "Entries that did not match any participant." },
        duplicateCount: { type: "integer", description: "Entries that resolved to the same participant as an earlier entry." },
        errorCount: { type: "integer", description: "Entries that failed to look up or delete." },
      },
    },
    results: {
      type: "array",
      description: "One entry per submitted identifier, in request order.",
      items: {
        type: "object",
        properties: {
          index: { type: "integer", description: "Zero-based position of this entry in the submitted list." },
          identifier: { type: "string", description: "The submitted participant id or email, echoed back." },
          status: {
            type: "string",
            enum: ["DELETED", "NOT_FOUND", "DUPLICATE", "ERROR"],
            description: "Per-row outcome.",
          },
          participantId: { type: "string", description: "The resolved participant id. Present when the entry resolved." },
          email: { type: ["string", "null"], description: "The resolved participant's email on `DELETED` rows, or null when no email is stored." },
          message: { type: "string", description: "Detail for `NOT_FOUND`, `DUPLICATE`, and `ERROR` rows." },
        },
      },
    },
  },
};

const BULK_MOVE_PARTICIPANTS_RESPONSE: ToolOutputSchema = {
  type: "object",
  description: "Bulk move outcome. A `200` can include `NOT_FOUND`, `DUPLICATE`, or `ERROR` rows, so check the summary.",
  properties: {
    summary: {
      type: "object",
      description: "Counts across all submitted entries.",
      properties: {
        total: { type: "integer", description: "Entries submitted in this request." },
        groupId: { type: ["string", "null"], description: "The target group, or `null` for Default." },
        movedCount: { type: "integer", description: "Entries that resolved to a participant and were moved." },
        notFoundCount: { type: "integer", description: "Entries that did not match any participant." },
        duplicateCount: { type: "integer", description: "Entries that resolved to the same participant as an earlier entry." },
        errorCount: { type: "integer", description: "Entries that failed to look up." },
      },
    },
    results: {
      type: "array",
      description: "One entry per submitted identifier, in request order.",
      items: {
        type: "object",
        properties: {
          index: { type: "integer", description: "Zero-based position of this entry in the submitted list." },
          identifier: { type: "string", description: "The submitted participant id or email, echoed back." },
          status: { type: "string", enum: ["MOVED", "NOT_FOUND", "DUPLICATE", "ERROR"], description: "Per-row outcome." },
          participantId: { type: "string", description: "The resolved participant id. Present when the entry resolved." },
          email: { type: ["string", "null"], description: "The resolved participant's email. Present on `MOVED` rows." },
          message: { type: "string", description: "Detail for `NOT_FOUND`, `DUPLICATE`, and `ERROR` rows." },
        },
      },
    },
  },
};

const EMAIL_PARTICIPANT_RESPONSE: ToolOutputSchema = {
  type: "object",
  properties: {
    success: { type: "boolean", description: "Whether the email request was accepted." },
    status: { type: "string", enum: ["queued"], description: "The email was accepted for delivery." },
  },
};

const PARTICIPANT_ACTIVITY_LOGS_RESPONSE: ToolOutputSchema = {
  type: "object",
  properties: {
    activityLogs: {
      type: "array",
      description: "Activity log entries for the participant.",
      items: {
        type: "object",
        properties: {
          type: { type: "string", description: "The activity family (e.g. `REFERRAL`, `SHARE`, `REWARD`, `EMAIL`, `COMMON`)." },
          text: { type: "string", description: "A human-readable description of the activity." },
          createdAt: { type: "integer", description: "When the activity occurred, as a Unix timestamp in milliseconds." },
        },
      },
    },
    offset: { type: ["integer", "null"], description: "Offset for the next page, or `null` when there are no more logs." },
    limit: { type: "integer", description: "Number of activity logs returned per page." },
  },
};

const REFERRAL_TRIGGER_RESPONSE: ToolOutputSchema = {
  type: "object",
  properties: {
    success: { type: "boolean", description: "Whether referral credit was awarded, scheduled, or cancelled." },
    message: {
      type: "string",
      description: "Human-readable result message. Present when credit was not awarded immediately.",
    },
  },
};

const RECORD_TRANSACTION_RESPONSE: ToolOutputSchema = {
  type: "object",
  description:
    "Result of recording a sale. A new sale returns `success: true` with `firstSale`; a sale matching an existing transaction returns `success: false` with `duplicate: true` and the matching details.",
  properties: {
    success: { type: "boolean", description: "`true` when the sale was recorded; `false` when it matched an existing transaction." },
    firstSale: { type: "boolean", description: "Whether this was the referred customer's first recorded sale." },
    duplicate: { type: "boolean", description: "`true` when the sale matched an existing transaction." },
    commissionsCreated: { type: "integer", description: "Commissions created by this duplicate request." },
    duplicateFields: {
      type: "array",
      items: { type: "string" },
      description: "Identifier fields that matched an existing transaction.",
    },
    matchingCommissionIds: {
      type: "array",
      items: { type: "string" },
      description: "Commission ids that matched the submitted identifiers.",
    },
    message: { type: "string", description: "Human-readable result message." },
  },
};

const REFUND_TRANSACTION_RESPONSE: ToolOutputSchema = {
  type: "object",
  properties: {
    success: {
      type: "boolean",
      description: "`true` when the amendment was processed; `false` when no matching transaction was found.",
    },
    notFound: { type: "boolean", description: "Present and `true` when no commission matched the provided identifiers." },
    amendmentType: {
      type: "string",
      enum: ["REFUND", "CHARGEBACK"],
      description: "Amendment type that was processed.",
    },
    matched: { type: "integer", description: "Commissions found for the provided identifiers." },
    reversed: { type: "integer", description: "Commissions reversed (set to zero amount)." },
    adjusted: { type: "integer", description: "Commissions partially adjusted." },
    deleted: { type: "integer", description: "Pending commissions deleted by the amendment." },
    matchingCommissionIds: {
      type: "array",
      items: { type: "string" },
      description: "Commission ids that matched the submitted identifiers.",
    },
    message: { type: "string", description: "Human-readable result message." },
  },
};

const MOBILE_PARTICIPANT_TOKEN_RESPONSE: ToolOutputSchema = {
  type: "object",
  properties: {
    participantToken: {
      type: "string",
      description: "Participant-scoped bearer token for GrowSurf mobile SDK participant endpoints.",
    },
    expiresIn: { type: "integer", description: "Token lifetime in seconds." },
    participant: {
      type: "object",
      description: "The participant record (same shape as the `growsurf_get_participant` result).",
    },
    isNew: { type: "boolean", description: "Whether this request created a new participant." },
  },
};

const INTEGRATION: ToolOutputSchema = {
  type: "object",
  description: "One integration a program can connect, with its current state.",
  properties: {
    id: {
      type: "string",
      description:
        "Stable integration key, the same value `growsurf_get_integration_connect_link` takes as its `integration` argument.",
    },
    name: { type: "string", description: "Display name, matching what the GrowSurf dashboard calls this integration." },
    connected: { type: "boolean", description: "Whether the program has stored credentials for this integration." },
    enabled: { type: "boolean", description: "Whether the integration is switched on and currently working." },
    autoDisabled: {
      type: "boolean",
      description:
        "Whether GrowSurf switched the integration off after repeated delivery failures. Its credentials are still stored, but it delivers nothing until the user reconnects it in the dashboard.",
    },
    connectUrl: {
      type: "string",
      description:
        "Dashboard link that opens this integration's connect panel in the GrowSurf Program Editor. Hand it to the user — connecting an account is a step they complete in the dashboard, and you cannot do it for them.",
    },
  },
};

const INTEGRATION_LIST_RESPONSE: ToolOutputSchema = {
  type: "object",
  properties: {
    integrations: {
      type: "array",
      items: INTEGRATION,
      description: "Every integration this program can connect, in the order the GrowSurf dashboard lists them.",
    },
  },
};

const WEBHOOK: ToolOutputSchema = {
  type: "object",
  description: "A program webhook's configuration plus read-only delivery-health fields.",
  properties: {
    id: { type: "string", description: "The webhook id (`primary` for the program's primary webhook)." },
    payloadUrl: { type: ["string", "null"], description: "The URL that receives webhook deliveries." },
    events: {
      type: "array",
      items: {
        type: "string",
        enum: [
          "PARTICIPANT_REACHED_A_GOAL",
          "NEW_PARTICIPANT_ADDED",
          "CAMPAIGN_ENDED",
          "PARTICIPANT_FRAUD_STATUS_UPDATED",
          "NEW_COMMISSION_ADDED",
          "COMMISSION_ADJUSTED",
          "NEW_PAYOUT_ISSUED",
        ],
      },
      description: "Webhook events this endpoint is subscribed to.",
    },
    isEnabled: { type: "boolean", description: "Whether deliveries to this webhook are enabled." },
    autoDisabledDueToFailures: {
      type: "boolean",
      description: "Read-only. Whether the webhook was auto-disabled after repeated delivery failures.",
    },
    failureCount: { type: "integer", description: "Read-only. Consecutive delivery failures." },
    lastFailureAt: {
      type: ["integer", "null"],
      description: "Read-only. When the last delivery failure occurred, as a Unix timestamp in milliseconds.",
    },
  },
};

const WEBHOOK_LIST_RESPONSE: ToolOutputSchema = {
  type: "object",
  properties: {
    webhooks: { type: "array", items: WEBHOOK, description: "Webhooks configured for the program." },
  },
};

const DELETE_WEBHOOK_RESPONSE: ToolOutputSchema = {
  type: "object",
  properties: {
    id: { type: "string", description: "Id of the webhook that was deleted." },
    success: { type: "boolean", description: "Whether the webhook was deleted." },
  },
};

const CAMPAIGN_CUSTOM_DOMAIN: ToolOutputSchema = {
  type: "object",
  description: "The custom domain that serves the program's landing pages.",
  properties: {
    domain: { type: ["string", "null"], description: "The custom domain, such as `https://refer.example.com`, or `null` when none is set." },
    isVerified: {
      type: "boolean",
      description: "Whether the domain's `CNAME` record pointed to `dnsRecord.value` at the last check. Landing pages load on the domain only when this is `true`.",
    },
    verifiedAt: { type: ["integer", "null"], description: "When the DNS check passed, in epoch milliseconds. `null` while unverified." },
    dnsRecord: {
      type: ["object", "null"],
      description: "The DNS record to add at the DNS provider. `null` when no domain is set.",
      properties: {
        type: { type: "string", enum: ["CNAME"], description: "The record type. Always `CNAME`." },
        name: { type: "string", description: "The hostname the record is for." },
        value: { type: "string", description: "The record's target." },
      },
    },
    createdAt: { type: ["integer", "null"], description: "When the domain was set, in epoch milliseconds. `null` when no domain is set." },
    updatedAt: { type: ["integer", "null"], description: "When the domain record last changed, in epoch milliseconds. `null` when no domain is set." },
  },
};

const DELETE_CAMPAIGN_CUSTOM_DOMAIN_RESPONSE: ToolOutputSchema = {
  type: "object",
  properties: {
    domain: { type: "string", description: "The custom domain that was removed." },
    success: { type: "boolean", description: "Whether the custom domain was removed." },
  },
};

const WEBHOOK_TEST_RESPONSE: ToolOutputSchema = {
  type: "object",
  properties: {
    success: { type: "boolean", description: "Whether the test webhook request completed." },
    payload: { type: "object", additionalProperties: true, description: "The mock event payload that was sent." },
    response: {
      type: "object",
      description: "Response returned by the webhook endpoint during the test.",
      properties: {
        msg: { type: "string", description: "Response message returned by the webhook endpoint." },
        statusCode: { type: "integer", description: "HTTP status code returned by the webhook endpoint." },
      },
    },
  },
};

const WEBHOOK_NORMALIZATION_RESULT: ToolOutputSchema = {
  type: "object",
  description:
    "Webhook payload validation result. `ok: true` includes the normalized envelope and an idempotency key; `ok: false` includes `error`.",
  properties: {
    ok: { type: "boolean", description: "Whether the payload is a valid GrowSurf webhook envelope." },
    envelope: {
      type: "object",
      description: "The normalized webhook envelope. Present only when `ok` is `true`.",
      properties: {
        id: { type: "string", description: "The event ID (e.g. `evt_...`). The same event keeps it on every retry and every webhook it is sent to. Absent on payloads that have none." },
        event: { type: "string", description: "The webhook event name (e.g. `NEW_PARTICIPANT_ADDED`)." },
        createdAt: { type: "integer", description: "When the event occurred, as a Unix timestamp in milliseconds." },
        data: { description: "The event payload." },
      },
    },
    idempotencyKey: {
      type: "string",
      description: "A key for ignoring duplicate deliveries: the event `id` when the payload has one, otherwise a key built from the event fields. Present only when `ok` is `true`.",
    },
    error: { type: "string", description: "Why the payload failed validation. Present only when `ok` is `false`." },
  },
};

// The guidance and snippet tools return a markdown document. They still advertise a schema so
// hosts know what the result is: a single markdown string, not a record to read fields off.
const markdownDocument = (description: string): ToolOutputSchema => ({
  type: "object",
  description,
  properties: {
    markdown: { type: "string", description: "The generated guidance as a markdown document." },
  },
});

const REFERRAL_FLOW_SCREENSHOTS: ToolOutputSchema = {
  type: "object",
  description:
    "Private, temporary screenshots of the program's referral flow. The URLs are signed and expire, so fetch or show them promptly.",
  properties: {
    generatedAt: { type: "string", description: "When the screenshots were captured (ISO 8601)." },
    expiresAt: { type: "string", description: "When the signed URLs stop working (ISO 8601)." },
    screenshots: {
      type: "array",
      description: "One entry per captured view.",
      items: {
        type: "object",
        properties: {
          view: {
            type: "string",
            enum: ["referrer", "referredFriend"],
            description: "Which side of the referral flow the screenshot shows.",
          },
          label: { type: "string", description: "Human-readable name for the view." },
          url: { type: "string", description: "Signed URL for the screenshot image. Expires at `expiresAt`." },
          expiresAt: { type: "string", description: "When this screenshot's URL expires (ISO 8601)." },
          width: { type: "integer", description: "Image width in pixels." },
          height: { type: "integer", description: "Image height in pixels." },
          contentType: { type: "string", description: "Image MIME type (e.g. `image/jpeg`)." },
        },
      },
    },
  },
};

const PARTICIPANT_AUTH_HASH: ToolOutputSchema = {
  type: "object",
  description: "The participant authentication hash for the given email.",
  properties: {
    hash: {
      type: "string",
      description: "The computed hash. Pass it to the GrowSurf client as the participant's `hash` value.",
    },
  },
};

const INTEGRATION_CONNECT_LINK: ToolOutputSchema = {
  type: "object",
  properties: {
    integration: { type: "string", description: "The integration key that was requested." },
    label: { type: "string", description: "Human-readable integration name." },
    category: { type: "string", description: "The integration's category." },
    referralOnly: { type: "boolean", description: "`true` when the integration applies to referral programs only." },
    affiliateOnly: { type: "boolean", description: "`true` when the integration applies to affiliate programs only." },
    programVerified: {
      type: "boolean",
      description:
        "`true` when the program's live integration list was read, so the program id is confirmed and the three state fields below are present and current. `false` when that read was unavailable, for example without an API key or `program:read`: the link still works but points at the production dashboard, and the state fields are omitted because the state is unknown. Never treat an absent state field as `false`.",
    },
    connected: { type: "boolean", description: "Whether the program has stored credentials for this integration. Present only when `programVerified` is `true`." },
    enabled: { type: "boolean", description: "Whether the integration is switched on and currently working. Present only when `programVerified` is `true`." },
    autoDisabled: {
      type: "boolean",
      description:
        "Whether GrowSurf switched the integration off after repeated delivery failures. Present only when `programVerified` is `true`.",
    },
    url: { type: "string", description: "Dashboard link that opens the integration's connect panel." },
    note: { type: "string", description: "Instructions to relay to the user." },
  },
};

const PAYOUT_DESTINATION_STATUS_RESPONSE: ToolOutputSchema = {
  type: "object",
  description: "A participant's payout-destination status across every enabled payout provider.",
  properties: {
    activeProvider: {
      type: ["string", "null"],
      description:
        "The payout provider currently selected, or `null` until the participant confirms one. Provider identifiers are open-ended; current examples include `PAYPAL`, `VENMO`, and `WISECOM`.",
    },
    enabledProviders: {
      type: "array",
      description:
        "Payout provider identifiers enabled for this program. Values are open-ended; current examples include `PAYPAL`, `VENMO`, and `WISECOM`.",
      items: { type: "string" },
    },
    destinations: {
      type: "array",
      description: "One entry per enabled payout provider describing the participant's destination for it.",
      items: {
        type: "object",
        properties: {
          provider: {
            type: "string",
            description:
              "The payout provider identifier for this entry. Values are open-ended; current examples include `PAYPAL`, `VENMO`, and `WISECOM`.",
          },
          providerDisplayName: { type: "string", description: 'The customer-facing provider name (e.g. "PayPal", "Wise").' },
          status: {
            type: "string",
            description:
              "The destination's current status: `NONE`, `PENDING_CONFIRMATION`, `CONFIRMED`, `ACTIVE`, `NEEDS_REPAIR`, or `EXPIRED`. Historical superseded or revoked destinations are projected as `NONE`.",
          },
          claimEmail: { type: ["string", "null"], description: "The confirmed payout email for this provider." },
          legalEntityType: {
            type: ["string", "null"],
            description: "The legal recipient type the participant confirmed (`INDIVIDUAL` or `BUSINESS`), if any.",
          },
          confirmedAt: {
            type: ["integer", "null"],
            description: "When the destination was confirmed, as a Unix timestamp in milliseconds.",
          },
          needsRepairReason: {
            type: ["string", "null"],
            description: "When status is `NEEDS_REPAIR`, why (e.g. a bounced delivery).",
          },
        },
      },
    },
  },
};

const PAYOUT_DESTINATION_CONFIRMATION_REQUEST_RESPONSE: ToolOutputSchema = {
  type: "object",
  description: "Confirmation that a payout-destination confirmation message was requested for the participant.",
  properties: {
    status: { type: "string", description: "Confirms the message was requested (`CONFIRMATION_REQUESTED`)." },
    provider: {
      type: "string",
      description:
        "The payout provider identifier the participant was asked to confirm. Values are open-ended; current examples include `PAYPAL`, `VENMO`, and `WISECOM`.",
    },
    providerDisplayName: { type: "string", description: 'The customer-facing provider name (e.g. "PayPal", "Wise").' },
    expiresAt: {
      type: ["integer", "null"],
      description: "When the confirmation link expires, as a Unix timestamp in milliseconds.",
    },
  },
};

// Tool name -> output schema. EVERY tool is listed: the REST-backed tools advertise their JSON
// response shape, and the guidance/snippet tools advertise the markdown envelope they return.
// A tool that declares an output schema must return matching `structuredContent` on every
// success, so any new tool must be added here and to its handler at the same time.
export const TOOL_OUTPUT_SCHEMAS: Readonly<Record<string, ToolOutputSchema>> = {
  growsurf_get_guidance: markdownDocument("Installation guidance or code examples for the selected topic."),
  growsurf_get_program_settings: {
    type: "object",
    description: "The current fields for the selected settings section, without a wrapping envelope.",
    anyOf: [CAMPAIGN_DESIGN, CAMPAIGN_EMAILS, withRewardEvidence(CAMPAIGN_OPTIONS), CAMPAIGN_INSTALLATION],
  },
  growsurf_update_program_settings: sameShapeAs(
    "The full updated section. Same shape as the matching section from `growsurf_get_program_settings`.",
  ),
  growsurf_integration_guide: markdownDocument(
    "A guided, happy-path GrowSurf integration plan, as a markdown document.",
  ),
  growsurf_agent_program_creation_eval: markdownDocument(
    "Program-creation eval prompts and acceptance checks, as a markdown document.",
  ),
  growsurf_mobile_sdk_guide: markdownDocument("Native iOS/Android or React Native SDK guidance, as a markdown document."),
  growsurf_program_design_advisor: {
    type: "object",
    description: "Program-design advice and proposed tool calls. The plan is read-only until its calls are executed after the customer resolves the open choices.",
    properties: {
      markdown: { type: "string", description: "The requested summary or full advice, including the same configuration calls and their conditions." },
      benchmarkFacts: { type: "array", items: { type: "string" }, description: "Complete benchmark statements with metric units, median, Q1, Q3, sample, and source. Quote each statement intact. Empty when no suitable figures are available." },
      configurationPlan: {
        type: "array",
        description: "Proposed calls using the listed tools' argument shapes. Preserve each tool and arguments object when presenting the plan; replace <new-program-id> with the creation response's id before execution.",
        items: {
          type: "object",
          properties: {
            tool: { type: "string", description: "Exact GrowSurf tool name." },
            arguments: { type: "object", description: "Arguments for this tool, including an explicit campaignId for later program-scoped calls." },
            note: { type: "string", description: "Effect and conditions for this step." },
          },
        },
      },
      decisions: {
        type: "object",
        description: "Use one qualifying action throughout the draft. Unresolved choices require a customer decision before configuration.",
        properties: {
          referralTrigger: { type: ["string", "null"], enum: ["CUSTOM", "ON_SIGNUP", null] },
          qualifyingAction: { type: ["string", "null"], description: "The action the referred friend must complete. Null means the action still needs a decision." },
          rewardType: { type: "string", enum: ["AFFILIATE", "MILESTONE", "SINGLE_SIDED", "DOUBLE_SIDED"] },
          unresolved: { type: "array", items: { type: "string" }, description: "Choices the plan leaves open, including incentive amounts and funding." },
        },
      },
    },
  },
  growsurf_troubleshoot_referral_tracking: markdownDocument(
    "Ordered diagnostic checks, likely causes, fixes, and doc references for one symptom, as a markdown document.",
  ),
  growsurf_api_library_snippets: markdownDocument(
    "REST API integration snippets for the official libraries, as a markdown document.",
  ),
  growsurf_client_snippets: markdownDocument(
    "JavaScript SDK, GrowSurf window, and embeddable examples, as a markdown document.",
  ),
  growsurf_embeddable_element_snippet: markdownDocument(
    "The snippet for one embeddable GrowSurf element, as a markdown document.",
  ),
  growsurf_grsf_config_snippet: markdownDocument(
    "The `window.grsfConfig` head snippet, as a markdown document.",
  ),
  growsurf_participant_auth_hash: PARTICIPANT_AUTH_HASH,
  growsurf_capture_referral_flow_screenshots: REFERRAL_FLOW_SCREENSHOTS,
  growsurf_get_campaign: withRewardEvidence(CAMPAIGN),
  growsurf_list_campaigns: CAMPAIGN_LIST_RESPONSE,
  growsurf_create_campaign: sameShapeAs("The created program. Same shape as the `growsurf_get_campaign` result."),
  growsurf_update_campaign: sameShapeAs("The updated program. Same shape as the `growsurf_get_campaign` result."),
  growsurf_clone_campaign: sameShapeAs("The newly cloned program. Same shape as the `growsurf_get_campaign` result."),
  growsurf_list_campaign_rewards: withRewardEvidence(CAMPAIGN_REWARD_LIST_RESPONSE),
  growsurf_create_campaign_reward: sameShapeAs(
    "The created campaign reward. Same shape as the items in the `growsurf_list_campaign_rewards` result.",
  ),
  growsurf_update_campaign_reward: sameShapeAs(
    "The updated campaign reward. Same shape as the items in the `growsurf_list_campaign_rewards` result.",
  ),
  growsurf_delete_campaign_reward: DELETE_REWARD_RESPONSE,
  growsurf_list_campaign_groups: CAMPAIGN_GROUP_LIST_RESPONSE,
  growsurf_create_campaign_group: CAMPAIGN_GROUP,
  growsurf_update_campaign_group: CAMPAIGN_GROUP,
  growsurf_delete_campaign_group: DELETE_CAMPAIGN_GROUP_RESPONSE,
  growsurf_list_program_resources: PROGRAM_RESOURCE_LIST_RESPONSE,
  growsurf_prepare_program_resource_file: PREPARED_PROGRAM_RESOURCE_FILE,
  growsurf_create_program_resource: sameShapeAs(
    "The created resource. Same shape as the items in the `growsurf_list_program_resources` result.",
  ),
  growsurf_update_program_resource: sameShapeAs(
    "The updated resource. Same shape as the items in the `growsurf_list_program_resources` result.",
  ),
  growsurf_delete_program_resource: DELETE_PROGRAM_RESOURCE_RESPONSE,
  growsurf_get_campaign_design: CAMPAIGN_DESIGN,
  growsurf_update_campaign_design: sameShapeAs(
    "The full updated design configuration. Same shape as the `growsurf_get_campaign_design` result.",
  ),
  growsurf_get_campaign_emails: CAMPAIGN_EMAILS,
  growsurf_update_campaign_emails: sameShapeAs(
    "The full updated email configuration. Same shape as the `growsurf_get_campaign_emails` result.",
  ),
  growsurf_get_campaign_options: withRewardEvidence(CAMPAIGN_OPTIONS),
  growsurf_update_campaign_options: sameShapeAs(
    "The full updated options. Same shape as the `growsurf_get_campaign_options` result.",
  ),
  growsurf_get_campaign_installation: CAMPAIGN_INSTALLATION,
  growsurf_update_campaign_installation: sameShapeAs(
    "The full updated installation configuration. Same shape as the `growsurf_get_campaign_installation` result.",
  ),
  growsurf_get_campaign_custom_domain: CAMPAIGN_CUSTOM_DOMAIN,
  growsurf_set_campaign_custom_domain: sameShapeAs(
    "The custom domain after the change. Same shape as the `growsurf_get_campaign_custom_domain` result.",
  ),
  growsurf_verify_campaign_custom_domain: sameShapeAs(
    "The custom domain after the live DNS check. Same shape as the `growsurf_get_campaign_custom_domain` result.",
  ),
  growsurf_remove_campaign_custom_domain: DELETE_CAMPAIGN_CUSTOM_DOMAIN_RESPONSE,
  growsurf_get_team: TEAM,
  growsurf_update_team: TEAM,
  growsurf_request_team_verification: TEAM,
  growsurf_resend_team_owner_verification_email: VERIFICATION_EMAIL_RESPONSE,
  growsurf_get_campaign_analytics: CAMPAIGN_ANALYTICS_RESPONSE,
  growsurf_get_campaign_activation_analytics: CAMPAIGN_ACTIVATION_ANALYTICS_RESPONSE,
  growsurf_list_integrations: INTEGRATION_LIST_RESPONSE,
  growsurf_list_campaign_webhooks: WEBHOOK_LIST_RESPONSE,
  growsurf_create_campaign_webhook: sameShapeAs(
    "The created webhook. Same shape as the items in the `growsurf_list_campaign_webhooks` result.",
  ),
  growsurf_update_campaign_webhook: sameShapeAs(
    "The updated webhook. Same shape as the items in the `growsurf_list_campaign_webhooks` result.",
  ),
  growsurf_delete_campaign_webhook: DELETE_WEBHOOK_RESPONSE,
  growsurf_test_campaign_webhook: WEBHOOK_TEST_RESPONSE,
  growsurf_list_participants: withRewardEvidence(PARTICIPANT_LIST_RESPONSE),
  growsurf_get_participant: withRewardEvidence(PARTICIPANT),
  growsurf_add_participant: sameShapeAs(
    "The created participant, or the existing participant when the email already exists (`isNew` is `false`). Same shape as the `growsurf_get_participant` result.",
  ),
  growsurf_update_participant: sameShapeAs(
    "The updated participant. Same shape as the `growsurf_get_participant` result.",
  ),
  growsurf_bulk_delete_participants: BULK_DELETE_PARTICIPANTS_RESPONSE,
  growsurf_bulk_move_participants: BULK_MOVE_PARTICIPANTS_RESPONSE,
  growsurf_email_participant: EMAIL_PARTICIPANT_RESPONSE,
  growsurf_get_participant_analytics: PARTICIPANT_ANALYTICS_RESPONSE,
  growsurf_get_participant_activity_logs: PARTICIPANT_ACTIVITY_LOGS_RESPONSE,
  growsurf_trigger_referral: REFERRAL_TRIGGER_RESPONSE,
  growsurf_cancel_delayed_referral: REFERRAL_TRIGGER_RESPONSE,
  growsurf_get_participant_payout_destination: PAYOUT_DESTINATION_STATUS_RESPONSE,
  growsurf_request_participant_payout_destination_confirmation: PAYOUT_DESTINATION_CONFIRMATION_REQUEST_RESPONSE,
  growsurf_record_sale: RECORD_TRANSACTION_RESPONSE,
  growsurf_refund_transaction: REFUND_TRANSACTION_RESPONSE,
  growsurf_create_mobile_participant_token: MOBILE_PARTICIPANT_TOKEN_RESPONSE,
  growsurf_webhook_normalize: WEBHOOK_NORMALIZATION_RESULT,
  growsurf_get_integration_connect_link: INTEGRATION_CONNECT_LINK,
};

// V2 returns summaries. This same field tree limits both text and structured results.
// Never pass through an opaque REST object, even when its parent is a public field.
export type SummaryField = {
  type: "string" | "boolean" | "number" | "object" | "array" | readonly ["number", "null"];
  properties?: Record<string, SummaryField>;
  items?: SummaryField;
};
const textField = { type: "string" } as const;
const flag = { type: "boolean" } as const;
const count = { type: "number" } as const;
const summary = (properties: Record<string, SummaryField>) => ({ type: "object" as const, properties });
const rows = (items: SummaryField) => ({ type: "array" as const, items });
const programSummary = summary({
  id: textField, name: textField, type: textField, status: textField, currencyISO: textField,
  participantCount: count, referralCount: count,
});
const participantSummary = {
  id: textField, isAffiliate: flag, referralStatus: textField, referralCount: count, rank: count,
};
const participantDetail = summary({
  ...participantSummary, email: textField, firstName: textField, lastName: textField, isNew: flag,
  unsubscribed: flag, language: textField, referredBy: textField, shareUrl: textField,
});
const guide = summary({ markdown: textField });
const settings = {
  design: {
    visualStyle: textField, participantAvatarStyle: textField,
    header: summary({ preText: textField, postText: textField, referralsMadeText: textField, yourRankText: textField }),
  },
  options: {
    autoFulfillRewards: flag, requireManualRewardApproval: flag, requireParticipantAuth: flag,
    affiliateApplicationMode: textField, referralCookieWindowDays: count,
    referralCreditWindowDays: { type: ["number", "null"] as const }, attributionModel: textField,
    languages: summary({ baseLanguage: textField, additionalLanguages: rows(textField), showFlags: flag }),
  },
  installation: {
    referralTrigger: textField, signupEvent: textField, useGrowSurfHostedLinks: flag,
    shareUrl: textField, allowedUrls: rows(textField), mobile: summary({ isEnabled: flag }),
  },
  emails: Object.fromEntries(Object.keys(CAMPAIGN_EMAILS.properties as object)
    .filter(name => name !== "settings")
    .map(name => [name, summary({ isEnabled: flag, subject: textField })])),
};
export const V2_SETTINGS = settings;
// Use the documented channels, never arbitrary keys from a response.
export const V2_SHARE_CHANNELS = Object.keys(CAMPAIGN_ANALYTICS_TOTALS.properties)
  .filter(key => key.endsWith("Shares") && key !== "totalShares");
export const V2_OUTPUT_SCHEMAS = {
  list_programs: summary({ campaigns: rows(programSummary), nextOffset: count }),
  get_program: programSummary,
  create_program: programSummary,
  get_program_settings: {
    type: "object" as const,
    description: "The requested section's design, email, option or installation summary.",
  },
  list_rewards: summary({ rewards: rows(summary({
    id: textField, title: textField, type: textField, event: textField, groupId: textField,
    conversionsRequired: count, isVisible: flag, isUnlimited: flag, limit: count,
  })), nextOffset: count }),
  get_program_analytics: summary({
    startDate: count, endDate: count, analytics: summary({
      participants: count, referrals: count, impressions: count, uniqueImpressions: count, invites: count,
      ...Object.fromEntries(V2_SHARE_CHANNELS.map(key => [key, count])),
      totalShares: count, totalCommissionCount: count,
    }),
  }),
  list_participants: summary({ participants: rows(summary(participantSummary)), limit: count, nextId: textField }),
  get_participant: participantDetail,
  add_participant: participantDetail,
  update_participant: participantDetail,
  list_participant_activity: summary({ activityLogs: rows(summary({ type: textField, createdAt: count, text: textField })), limit: count, offset: count }),
  get_team: summary({ name: textField, verificationStatus: textField }),
  list_integrations: summary({ integrations: rows(summary({
    id: textField, name: textField, connected: flag, enabled: flag, autoDisabled: flag,
  })), nextOffset: count }),
  list_webhooks: summary({ webhooks: rows(summary({
    id: textField, events: rows(textField), isEnabled: flag, failureCount: count, autoDisabledDueToFailures: flag,
  })), nextOffset: count }),
  design_program: guide,
  troubleshoot_referrals: guide,
  get_integration_guide: guide,
};
