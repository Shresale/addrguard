import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { alphabetSize } from './address.js';
import { checkRecipient } from './check.js';
import { fetchHistory, SUPPORTED_CHAINS, type FetchHistoryOptions } from './onchain.js';
import { scanWallet } from './scan.js';
import { compareAddresses, formatOdds } from './similarity.js';

export const VERSION = '0.1.0';

const chainSchema = z
  .string()
  .describe(`Chain of the wallet: ${SUPPORTED_CHAINS.join(', ')}, or a numeric EVM chain id.`);

const result = (data: unknown, headline: string) => ({
  content: [{ type: 'text' as const, text: `${headline}\n\n${JSON.stringify(data, null, 2)}` }],
});

/** Build the addrguard MCP server. `fetchOptions` lets hosts inject API keys or a custom fetch. */
export function createServer(fetchOptions: Omit<FetchHistoryOptions, 'chain'> = {}): McpServer {
  const server = new McpServer({ name: 'addrguard', version: VERSION });

  server.registerTool(
    'check_recipient',
    {
      title: 'Check a recipient before sending crypto',
      description:
        'Call this BEFORE sending any crypto payment. Detects address poisoning: lookalike addresses that copy the first and last characters of an address the user trusts, addresses planted in wallet history by zero-value or dust transfers, fake tokens, and bad EVM checksums. Give `trusted` addresses and/or `wallet` + `chain` so the sender\'s real past recipients are used. Never copy a recipient from transaction history without running this check. If the verdict is "dangerous", do not send.',
      inputSchema: {
        recipient: z.string().describe('The address you are about to send funds to.'),
        trusted: z.array(z.string()).optional().describe('Addresses the user trusts: address book, saved contacts.'),
        wallet: z.string().optional().describe("The sender's wallet address. Its history is fetched to learn who it really pays."),
        chain: chainSchema.optional(),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ recipient, trusted, wallet, chain }) => {
      const history = wallet && chain ? await fetchHistory(wallet, { ...fetchOptions, chain }) : undefined;
      const r = checkRecipient(recipient, {
        ...(trusted ? { trusted } : {}),
        ...(wallet ? { wallet } : {}),
        ...(history ? { history } : {}),
      });
      return result(r, `Verdict: ${r.verdict.toUpperCase()}. ${r.summary}`);
    },
  );

  server.registerTool(
    'scan_wallet',
    {
      title: 'Scan a wallet for address-poisoning attempts',
      description:
        "Reads a wallet's recent transfer history and lists every lookalike address planted in it, which real address each one imitates, the evidence (zero-value spoofs, dust, fake tokens) and whether the wallet already sent funds to a lookalike.",
      inputSchema: {
        wallet: z.string().describe('Wallet address to scan.'),
        chain: chainSchema,
        max_pages: z.number().int().min(1).max(20).optional().describe('Pages of history to read. Default 4 (EVM) or 3 (Tron).'),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ wallet, chain, max_pages }) => {
      const history = await fetchHistory(wallet, { ...fetchOptions, chain, ...(max_pages ? { maxPages: max_pages } : {}) });
      const r = scanWallet(wallet, history);
      return result(r, r.summary);
    },
  );

  server.registerTool(
    'compare_addresses',
    {
      title: 'Compare two addresses',
      description:
        'Tells whether two addresses are identical and, if not, how many leading and trailing characters match and how unlikely that is by chance. Use it when a user pastes an address that "looks the same" as another.',
      inputSchema: { a: z.string(), b: z.string() },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ a, b }) => {
      const sim = compareAddresses(a, b);
      const odds = sim.family ? formatOdds(alphabetSize(a, sim.family), sim.prefix + sim.suffix) : 'n/a';
      const headline = sim.identical
        ? 'The addresses are identical.'
        : `The addresses are DIFFERENT. First ${sim.prefix} and last ${sim.suffix} characters match (random chance: ${odds}).`;
      return result({ ...sim, odds }, headline);
    },
  );

  return server;
}
