import { readFileSync } from 'node:fs';
import { checkRecipient } from './check.js';
import { formatCheck, formatScan } from './format.js';
import { fetchHistory, SUPPORTED_CHAINS } from './onchain.js';
import { scanWallet } from './scan.js';
import { compareAddresses, formatOdds } from './similarity.js';
import { alphabetSize } from './address.js';
import type { Transfer, Verdict } from './types.js';

const HELP = `addrguard: catch address-poisoning before you send crypto

Usage:
  addrguard check <recipient> [--trusted a,b,...] [--trusted-file file]
                              [--wallet <your address> --chain <chain>] [--json]
  addrguard scan <wallet> --chain <chain> [--json]
  addrguard compare <address-a> <address-b> [--json]
  addrguard mcp                 start the MCP server for AI agents (stdio)

Options:
  --chain <name|id>     ${SUPPORTED_CHAINS.join(', ')}, or a numeric EVM chain id
  --wallet <address>    your sending wallet; its history marks who you really pay
  --history <file>      read history from a JSON file of transfers instead of an API
  --trusted <list>      comma-separated addresses you trust
  --trusted-file <f>    file with one trusted address per line
  --explorer-url <url>  EVM: use a specific Blockscout explorer, e.g. https://eth.blockscout.com
  --api-key <key>       or set BLOCKSCOUT_API_KEY / TRONGRID_API_KEY
  --max-pages <n>       pages of history to read (default 4 for EVM, 3 for Tron)
  --json                print machine-readable JSON

Exit codes for check: 0 trusted or unknown, 2 suspicious, 3 dangerous, 1 error.`;

interface Args {
  _: string[];
  [k: string]: string | boolean | string[];
}

function parse(argv: string[]): Args {
  const out: Args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a.startsWith('--')) {
      const [k, inline] = a.slice(2).split('=', 2) as [string, string | undefined];
      if (inline !== undefined) out[k] = inline;
      else if (argv[i + 1] && !argv[i + 1]!.startsWith('--')) out[k] = argv[++i]!;
      else out[k] = true;
    } else out._.push(a);
  }
  return out;
}

const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);

async function loadHistory(args: Args, wallet: string): Promise<Transfer[] | undefined> {
  const file = str(args.history);
  if (file) return JSON.parse(readFileSync(file, 'utf8')) as Transfer[];
  const chain = str(args.chain);
  if (!chain) return undefined;
  const apiKey = str(args['api-key']);
  const explorerUrl = str(args['explorer-url']);
  const maxPages = str(args['max-pages']);
  return fetchHistory(wallet, {
    chain,
    ...(apiKey ? { apiKey } : {}),
    ...(explorerUrl ? { explorerUrl } : {}),
    ...(maxPages ? { maxPages: Number(maxPages) } : {}),
  });
}

const EXIT: Record<Verdict, number> = { trusted: 0, unknown: 0, suspicious: 2, dangerous: 3 };

export async function main(argv: string[]): Promise<number> {
  const args = parse(argv);
  const [cmd, ...rest] = args._;
  const json = Boolean(args.json);
  const print = (v: unknown, text: string) => console.log(json ? JSON.stringify(v, null, 2) : text);

  if (!cmd || args.help || cmd === 'help') {
    console.log(HELP);
    return 0;
  }

  if (cmd === 'compare') {
    const [a, b] = rest;
    if (!a || !b) throw new Error('compare needs two addresses');
    const sim = compareAddresses(a, b);
    const odds = sim.family ? formatOdds(alphabetSize(a, sim.family), sim.prefix + sim.suffix) : 'n/a';
    print(
      { ...sim, odds },
      sim.identical
        ? 'Identical addresses.'
        : `Different addresses. First ${sim.prefix} and last ${sim.suffix} characters match (chance of that at random: ${odds}).`,
    );
    return 0;
  }

  if (cmd === 'check') {
    const recipient = rest[0];
    if (!recipient) throw new Error('check needs a recipient address');
    const trusted = [
      ...(str(args.trusted)?.split(',') ?? []),
      ...(str(args['trusted-file']) ? readFileSync(str(args['trusted-file'])!, 'utf8').split(/\s+/) : []),
    ]
      .map((s) => s.trim())
      .filter(Boolean);
    const wallet = str(args.wallet);
    const history = wallet ? await loadHistory(args, wallet) : undefined;
    const r = checkRecipient(recipient, {
      trusted,
      ...(wallet ? { wallet } : {}),
      ...(history ? { history } : {}),
    });
    print(r, formatCheck(r));
    return EXIT[r.verdict];
  }

  if (cmd === 'scan') {
    const wallet = rest[0];
    if (!wallet) throw new Error('scan needs a wallet address');
    const history = await loadHistory(args, wallet);
    if (!history) throw new Error('scan needs --chain (or --history <file>)');
    const r = scanWallet(wallet, history);
    print(r, formatScan(r));
    return r.attempts.some((a) => a.youSentToIt) ? 3 : r.attempts.length ? 2 : 0;
  }

  throw new Error(`Unknown command "${cmd}". Run addrguard --help.`);
}
