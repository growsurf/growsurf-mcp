#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createGrowSurfMcpServer, GROWSURF_MCP_VERSION, prepareGrowSurfV2, CREDENTIAL_TYPES } from "./index.js";
import { DEFAULT_BASE_URL } from "./growsurf/client.js";

const HELP_TEXT = `GrowSurf CLI and MCP server ${GROWSURF_MCP_VERSION}

Usage:
  growsurf-mcp              Start the MCP server over stdio
  growsurf-mcp --compact    Start stdio with the compact tool selection
  growsurf-mcp --v2         Start stdio with up to 17 common tools
    --read-only             Exclude tools that make changes
    --toolsets=programs,participants,setup,guidance
                            Include only the selected toolsets
  growsurf-mcp --help       Show this help
  growsurf-mcp --version    Show the installed version

Environment:
  GROWSURF_API_KEY          GrowSurf API key for account and program actions
  GROWSURF_CAMPAIGN_ID      Default GrowSurf program ID for program-scoped actions

Documentation: https://docs.growsurf.com/build-with-ai`;

// Verify local keys against the same origin as REST. A missing key permits guidance only.
async function readCredential() {
  const key = process.env.GROWSURF_API_KEY?.trim();
  if (!key) return null;
  const endpoint = new URL("/api/v2/mcp/oauth/credential-context?catalog=v2", process.env.GROWSURF_API_BASE_URL?.trim() || DEFAULT_BASE_URL);
  const response = await fetch(endpoint, {
    headers: { authorization: "Bearer " + key }, redirect: "error", signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error("GrowSurf could not verify this API key.");
  const value = await response.json() as Record<string, unknown>;
  const { credentialType, scopes, participantToolsRestricted, programAccess } = value;
  if ((credentialType !== CREDENTIAL_TYPES.TEAM_API_KEY && credentialType !== CREDENTIAL_TYPES.LEGACY_API_KEY)
    || !Array.isArray(scopes) || !scopes.every(scope => typeof scope === "string")
    || typeof participantToolsRestricted !== "boolean"
    || (programAccess !== "none" && programAccess !== "affiliate" && programAccess !== "all")) {
    throw new Error("Invalid GrowSurf credential response.");
  }
  return {
    credentialType, scopes, participantToolsRestricted, programAccess,
    canCreateProgram: value.canCreateProgram === true,
    loyaltyProgramsEnabled: value.loyaltyProgramsEnabled === true,
  } as const;
}

async function v2Server(args: string[]) {
  const unique = new Set(args.map(arg => arg.split("=")[0]));
  if (unique.size !== args.length || args.some(arg => arg !== "--v2" && arg !== "--read-only" && !arg.startsWith("--toolsets="))) {
    throw new Error("Invalid v2 options. Run growsurf-mcp --help.");
  }
  const toolsets = args.find(arg => arg.startsWith("--toolsets="))?.slice("--toolsets=".length).split(",");
  const profile = prepareGrowSurfV2({ readOnly: unique.has("--read-only"), ...(toolsets ? { toolsets } : {}) });
  return profile.createServer(await readCredential(), undefined, readCredential);
}

// Handles finite CLI metadata commands, then starts stdio when an MCP host invokes the bin normally.
const main = async () => {
  const args = process.argv.slice(2);
  if (args.length === 1 && (args[0] === "--help" || args[0] === "-h")) {
    console.log(HELP_TEXT);
    return;
  }

  if (args.length === 1 && (args[0] === "--version" || args[0] === "-v")) {
    console.log(GROWSURF_MCP_VERSION);
    return;
  }

  const compact = args.length === 1 && args[0] === "--compact";
  const v2 = args.includes("--v2");
  if (args.length > 0 && !compact && !v2) {
    console.error(`Unknown argument: ${args.join(" ")}`);
    console.error("Run growsurf-mcp --help for supported commands.");
    process.exitCode = 1;
    return;
  }

  const server = v2 ? await v2Server(args) : createGrowSurfMcpServer({ toolSurface: compact ? "compact" : "full" });
  const transport = new StdioServerTransport();
  await server.connect(transport);
};

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
