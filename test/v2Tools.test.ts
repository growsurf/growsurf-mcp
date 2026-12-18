import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CREDENTIAL_TYPES, createGrowSurfMcpServer, prepareGrowSurfV2 } from "../src/index.js";

const api = "https://api.example.test/v2";
const program = { campaignId: "abc123" };
const path = "/campaign/abc123";
const email = "ada@example.com";
const participant = { ...program, participantIdOrEmail: email };
const participantPath = `${path}/participant/ada%40example.com`;
const settings = {
  design: { visualStyle: "GLOW", header: { preText: "Invite", postText: "today", referralsMadeText: "Referrals", yourRankText: "Rank" } },
  emails: { welcomeNonReferred: { isEnabled: true } },
  installation: { referralTrigger: "CUSTOM" },
  options: {
    autoFulfillRewards: false, referralCreditWindowDays: null,
    languages: { baseLanguage: "en", additionalLanguages: ["fr"], showFlags: true },
  },
};

// Independent wire examples. The client discovers the tools, so an addition without a
// working example fails the same check as a removal or an unexpected permission change.
type Fixture = {
  args: Record<string, unknown>;
  route?: string;
  body?: Record<string, unknown>;
  response?: Record<string, unknown>;
};
const programs = {
  list_programs: { args: {}, route: "/campaigns", response: { campaigns: [{ id: "abc123" }] } },
  get_program: { args: program, route: path, response: { id: "abc123" } },
  create_program: { args: { type: "REFERRAL" }, route: "/campaigns", body: { type: "REFERRAL" }, response: { id: "new123" } },
  get_program_settings: { args: { ...program, section: "design" }, route: `${path}/design`, response: settings.design },
  list_rewards: { args: program, route: `${path}/reward-configs`, response: { rewards: [{ id: "crew_1" }] } },
  get_program_analytics: { args: { ...program, days: 7 }, route: `${path}/analytics?days=7`, response: { analytics: { participants: 2 } } },
};
const participants = {
  list_participants: { args: { ...program, limit: 2 }, route: `${path}/participants?limit=2`, response: { participants: [{ id: "part_1" }] } },
  get_participant: { args: participant, route: participantPath, response: { id: "part_1" } },
  add_participant: { args: { ...program, email }, route: `${path}/participant`, body: { email }, response: { id: "part_2" } },
  update_participant: { args: { ...participant, firstName: "Ada" }, route: participantPath, body: { firstName: "Ada" }, response: { id: "part_1" } },
  list_participant_activity: {
    args: { ...participant, limit: 2 }, route: `${participantPath}/activity-logs?limit=2`,
    response: { activityLogs: [{ type: "SHARE" }] },
  },
};
const setup = {
  get_team: { args: {}, route: "/team", response: { name: "Sample team" } },
  list_integrations: { args: program, route: `${path}/integrations`, response: { integrations: [{ id: "slack" }] } },
  list_webhooks: { args: program, route: `${path}/webhooks`, response: { webhooks: [{ id: "primary" }] } },
};
const guidance = {
  design_program: { args: { programType: "REFERRAL" } },
  troubleshoot_referrals: { args: { symptom: "referral_not_credited" } },
  get_integration_guide: { args: { programType: "referral" } },
};
const examples: Record<string, Fixture> = { ...programs, ...participants, ...setup, ...guidance };
const all = Object.keys(examples);
const reads = all.filter(name => !examples[name]!.body);
const team = {
  credentialType: CREDENTIAL_TYPES.TEAM_API_KEY,
  programAccess: "all" as const, participantToolsRestricted: false,
  canCreateProgram: true, loyaltyProgramsEnabled: false,
  scopes: ["team:read", "program:read", "program:write", "analytics:read", "participant:read", "participant:write"],
};
type Access = NonNullable<Parameters<ReturnType<typeof prepareGrowSurfV2>["createServer"]>[0]>;
type Mode = {
  label: string;
  expected: string[];
  credential?: Access | null;
  filters?: { toolsets?: string[]; readOnly?: boolean };
};
const modes: Mode[] = [
  { label: "all", expected: all },
  { label: "read only", filters: { readOnly: true }, expected: reads },
  ...Object.entries({ programs, participants, setup, guidance }).map(([label, group]) => ({
    label, filters: { toolsets: [label] }, expected: Object.keys(group),
  })),
  {
    label: "two read-only toolsets", filters: { readOnly: true, toolsets: ["setup", "participants"] },
    expected: [...Object.keys(setup), "list_participants", "get_participant", "list_participant_activity"],
  },
  {
    label: "program read scope", credential: { ...team, credentialType: CREDENTIAL_TYPES.MCP_OAUTH, scopes: ["program:read"] },
    expected: [...Object.keys(guidance), "list_programs", "get_program", "get_program_settings", "list_rewards", "list_integrations", "list_webhooks"],
  },
  {
    label: "free team", credential: { ...team, programAccess: "none" },
    expected: [...Object.keys(guidance), "list_programs", "get_program", "list_integrations", "get_team"],
  },
  {
    label: "selected programs", credential: { ...team, canCreateProgram: false },
    expected: all.filter(name => name !== "create_program"),
  },
  {
    label: "restricted participants", credential: { ...team, participantToolsRestricted: true },
    expected: Object.keys({ ...programs, ...setup, ...guidance }),
  },
  {
    label: "legacy API key", credential: { ...team, credentialType: CREDENTIAL_TYPES.LEGACY_API_KEY },
    expected: all.filter(name => name !== "get_team"),
  },
  { label: "no credential", credential: null, expected: Object.keys(guidance) },
];

const sessions: Array<() => Promise<void>> = [];
async function connect({ credential = team, filters }: Pick<Mode, "credential" | "filters"> = {}, refresh?: () => Promise<Access | null>) {
  const fetch = vi.fn<typeof globalThis.fetch>();
  vi.stubGlobal("fetch", fetch);
  const env = { GROWSURF_API_BASE_URL: api, ...(credential && { GROWSURF_API_KEY: "test" }) };
  const server = prepareGrowSurfV2({ env, ...filters }).createServer(credential, credential ? "test" : undefined, refresh);
  const client = await connectClient(server);
  return { client, fetch, list: await client.listTools() };
}
async function connectClient(server: ReturnType<typeof createGrowSurfMcpServer>) {
  const client = new Client({ name: "v2-contract", version: "1" });
  sessions.push(async () => { await client.close(); await server.close(); });
  const [c, s] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(s), client.connect(c)]);
  return client;
}
afterEach(async () => {
  for (const close of sessions.splice(0)) await close();
  vi.unstubAllGlobals();
});

describe("v2 MCP contract", () => {
  it("uses current permissions for discovery, execution and guidance within one session", async () => {
    let current: Access = { ...team, programAccess: "none" };
    const { client, fetch } = await connect({ credential: current }, async () => current);
    const types = async () => (await client.listTools()).tools.find(tool => tool.name === "create_program")?.inputSchema.properties?.type;
    const guide = async () => (await client.callTool({ name: "get_integration_guide", arguments: { programType: "referral" } })).structuredContent?.markdown;
    current = team;
    expect(await types()).toMatchObject({ enum: ["REFERRAL", "AFFILIATE"] });
    expect(await guide()).toContain("list_rewards");
    current = { ...team, programAccess: "affiliate", loyaltyProgramsEnabled: true };
    expect(await types()).toMatchObject({ enum: ["AFFILIATE"] });
    expect((await client.callTool({ name: "create_program", arguments: { type: "REFERRAL" } })).isError).toBe(true);
    current = { ...team, loyaltyProgramsEnabled: true };
    // The API and package ship separately. Even an unrestricted key can only use types this package supports.
    const full = await connectClient(createGrowSurfMcpServer({ env: { GROWSURF_API_KEY: "test" } }));
    const create = (await full.listTools()).tools.find(tool => tool.name === "growsurf_create_campaign")!;
    const supported = create.inputSchema.properties!.type as { enum: string[] };
    expect(await types()).toMatchObject({ enum: supported.enum });
    current = { ...team, programAccess: "none" };
    expect(await types()).toBeUndefined();
    expect(await guide()).not.toContain("list_rewards");
    expect((await client.callTool({ name: "create_program", arguments: { type: "AFFILIATE" } })).isError).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
    current = team;
    fetch.mockResolvedValueOnce(Response.json(programs.create_program.response));
    expect((await client.callTool({ name: "create_program", arguments: programs.create_program.args })).isError).toBeFalsy();
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("rejects malformed writes before credential lookup or REST", async () => {
    const refresh = vi.fn(async () => team);
    const { client, fetch } = await connect({}, refresh);
    refresh.mockClear();
    for (const call of [
      { name: "create_program", arguments: { type: "REFERRAL", currencyISO: "US" } },
      { name: "create_program", arguments: { type: "REFERRAL", currencyISO: "123" } },
      { name: "create_program", arguments: { type: "REFERRAL", currencyISO: "ZZZ" } },
      { name: "add_participant", arguments: { ...program, email: "abc" } },
      { name: "add_participant", arguments: { ...program, email: "ada@example.1" } },
      { name: "update_participant", arguments: { ...program, participantIdOrEmail: "ada@example.c", unsubscribed: true } },
      { name: "update_participant", arguments: { ...participant, email: "ada@bad domain" } },
      { name: "update_participant", arguments: { ...participant, email: "new@example.com", unsubscribed: true } },
      { name: "create_program", arguments: { type: "LOYALTY", goal: "WAITLIST" } },
    ]) expect((await client.callTool(call)).isError).toBe(true);
    expect(refresh).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("counts each share channel once and does not infer a total from partial data", async () => {
    const { client, fetch } = await connect();
    const analytics = {
      emailShares: 1, facebookShares: 2, twitterShares: 3, threadsShares: 4, blueskyShares: 5, pinterestShares: 6,
      linkedInShares: 7, smsShares: 8, messengerShares: 9, whatsAppShares: 10, wechatShares: 11, telegramShares: 12,
      qrcodeShares: 13, redditShares: 14, tumblrShares: 15, copyRefLinkShares: 16, iosNativeShares: 17, androidNativeShares: 18,
    };
    const read = async () => (await client.callTool({ name: "get_program_analytics", arguments: program })).structuredContent?.analytics;
    fetch.mockResolvedValueOnce(Response.json({ analytics: { ...analytics, privateShares: 99 } }));
    expect(await read()).toEqual({ ...analytics, totalShares: 171 });
    fetch.mockResolvedValueOnce(Response.json({ analytics: { emailShares: 5 } }));
    expect(await read()).toEqual({ emailShares: 5 });
  });

  it("only recommends checks supported by the summary fields", async () => {
    const { client } = await connect();
    const guide = async (symptom: string) => (await client.callTool({ name: "troubleshoot_referrals", arguments: { symptom } })).structuredContent?.markdown;
    const rewards = await guide("reward_not_issued");
    expect(rewards).toContain("list_participant_activity");
    expect(rewards).not.toContain("get_participant");
    expect(await guide("participants_not_added")).not.toContain("field `fraud`");
  });
  it("restricts draft creation to affiliate programs when only that program type is enabled", async () => {
    const { client, fetch, list } = await connect({ credential: { ...team, programAccess: "affiliate" } });
    expect(list.tools.find(tool => tool.name === "create_program")?.inputSchema.properties?.type).toMatchObject({ enum: ["AFFILIATE"] });
    expect((await client.callTool({ name: "create_program", arguments: { type: "REFERRAL" } })).isError).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
  });
  it.each(modes)("advertises and executes only permitted tools for $label", async mode => {
    const { client, fetch, list } = await connect(mode);
    const names = list.tools.map(tool => tool.name);
    expect([...names].sort()).toEqual([...mode.expected].sort());
    expect(names.length).toBeLessThan(25);
    expect(Buffer.byteLength(JSON.stringify(list))).toBeLessThan(24_000);

    const instructions = client.getInstructions();
    expect(instructions).toBeTruthy();
    for (const name of all.filter(name => !names.includes(name))) {
      expect(instructions).not.toContain(name);
      expect((await client.callTool({ name, arguments: examples[name]!.args })).isError, name).toBe(true);
    }
    expect(fetch).not.toHaveBeenCalled();

    for (const { name, inputSchema, annotations, outputSchema, description } of list.tools) {
      const { args, route, body, response } = examples[name]!;
      expect(inputSchema, name).toMatchObject({ type: "object", additionalProperties: false });
      expect(inputSchema).not.toHaveProperty("anyOf");
      expect(inputSchema).not.toHaveProperty("oneOf");
      expect(Object.keys(inputSchema.properties ?? {}).join(" ")).not.toMatch(/secret|apiKey|token|password|hash/i);
      expect(outputSchema, name).toMatchObject({ type: "object" });
      expect(description?.length, name).toBeGreaterThan(0);
      expect(description?.length, name).toBeLessThan(250);
      expect(annotations, name).toMatchObject({
        readOnlyHint: !body, destructiveHint: name === "update_participant" || name === "add_participant",
        openWorldHint: name === "add_participant" || name === "update_participant",
      });

      fetch.mockClear();
      const invalid = await client.callTool({ name, arguments: { ...args, unexpectedField: true } });
      expect(invalid.isError, name).toBe(true);
      expect(fetch, name).not.toHaveBeenCalled();

      if (route) fetch.mockResolvedValueOnce(Response.json(response));
      const result = await client.callTool({ name, arguments: args });
      expect(result.isError, `${name}: ${JSON.stringify(result.content)}`).toBeFalsy();
      if (route) {
        expect(fetch, name).toHaveBeenCalledTimes(1);
        expect(fetch, name).toHaveBeenCalledWith(api + route, expect.objectContaining({ method: body ? "POST" : "GET" }));
        if (body) expect(JSON.parse(String(fetch.mock.calls[0]![1]?.body)), name).toEqual(body);
        expect(result.structuredContent, name).toMatchObject(response!);
      } else {
        expect(fetch, name).not.toHaveBeenCalled();
        expect(result.structuredContent?.markdown, name).toMatch(/\S/);
      }
    }
  });

  it("routes every settings section and rejects sibling arguments before REST", async () => {
    const { client, fetch } = await connect();
    for (const [section, response] of Object.entries(settings)) {
      fetch.mockResolvedValueOnce(Response.json(response));
      const result = await client.callTool({ name: "get_program_settings", arguments: { ...program, section } });
      expect(result.structuredContent, section).toMatchObject(response);
      expect(fetch.mock.calls.at(-1)?.[0]).toBe(`${api}${path}/${section}`);
    }
    fetch.mockClear();
    for (const call of [
      { name: "get_program_settings", arguments: { ...program, section: "emails", fields: {} } },
      { name: "get_program_settings", arguments: { ...program, section: "team" } },
      { name: "create_program", arguments: { type: "REFERRAL", rewards: [] } },
      { name: "get_participant", arguments: { ...participant, firstName: "Ada" } },
      { name: "update_participant", arguments: participant },
      { name: "growsurf_add_participant", arguments: { ...program, email } },
    ]) expect((await client.callTool(call)).isError, call.name).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("bounds the complete response in bytes and excludes private fields from both representations", async () => {
    const { client, fetch } = await connect();
    const campaigns = Array.from({ length: 300 }, (_, i) => ({ id: `id${i}`, name: "界".repeat(90), internal: "private-data" }));
    fetch.mockResolvedValueOnce(Response.json({ campaigns }));
    const result = await client.callTool({ name: "list_programs", arguments: {} });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent?.truncated).toBe(true);
    expect(JSON.stringify(result)).not.toContain("private-data");
    expect(Buffer.byteLength(JSON.stringify(result))).toBeLessThanOrEqual(24_000);
  });
});
