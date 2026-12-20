# addrguard

**Catch crypto address poisoning before you send.** A small TypeScript library, CLI and MCP server that tells wallets, scripts and AI agents when a recipient is a lookalike of an address you actually pay.

[![CI](https://github.com/Shresale/addrguard/actions/workflows/ci.yml/badge.svg)](https://github.com/Shresale/addrguard/actions/workflows/ci.yml)
![license](https://img.shields.io/badge/license-MIT-blue)

```text
$ npx addrguard check 0x7a3f000000000000000000000000000000002a90 --trusted 0x7a3f9c2e5b8d4a1f6c0e9b2d5a8f3c1e4b7d2a90
⛔ DANGEROUS  0x7a3f000000000000000000000000000000002a90
   DO NOT SEND. Looks like 0x7a3f9c2e5b8d4a1f6c0e9b2d5a8f3c1e4b7d2a90, an address you trust, but is a
   different address: the first 4 and last 4 characters match (odds of chance: 1 in 4.3 billion).
```

## What is address poisoning?

Most wallets shorten addresses to something like `0x7a3f…2a90`. An attacker generates an address with the same first and last characters as one you pay often, then plants it in your transaction history:

- a **zero-value transfer "from you"** to their address (anyone can call `transferFrom(you, them, 0)` on many tokens),
- a **dust** or zero-value transfer from their address to you,
- a transfer of a **fake token** with the same symbol and amount as your real payment.

Next time you copy "the usual address" from your history, you copy theirs. AI agents that read history to find a recipient are even easier to fool.

addrguard finds these patterns and gives a clear verdict before the money moves.

## Features

- **Lookalike detection** that compares the start and end of addresses the way a human reads them, with the odds of a chance match.
- **History aware**: learns who a wallet *really* pays (transactions it signed) and ignores spoofed transfers that only look outgoing.
- **Wallet scan**: lists every poisoning attempt, the real address it imitates, the evidence, and whether funds already went to a lookalike.
- **Fake token detection**: flags tokens that copy the symbol of a token the wallet uses.
- **EIP-55 checksum** check for EVM addresses.
- **Formats**: EVM (Ethereum, Base, Arbitrum, BSC, Polygon, ...), Tron, Bitcoin, Solana.
- **Works offline** with a trusted list; fetches history from Blockscout (EVM) or TronGrid (Tron) when you want it.
- **MCP server** so Claude, Cursor and other agents check every recipient before paying.
- Small: the core only needs `@noble/hashes` (audited keccak); the MCP server adds the official MCP SDK and `zod`.

## Install

```bash
npm install addrguard
```

Node.js 20 or newer.

## CLI

```bash
# Compare two addresses that "look the same"
npx addrguard compare 0x7a3f9c2e5b8d4a1f6c0e9b2d5a8f3c1e4b7d2a90 0x7a3f000000000000000000000000000000002a90

# Check a recipient against your address book
npx addrguard check <recipient> --trusted 0xabc...,0xdef...
npx addrguard check <recipient> --trusted-file contacts.txt

# Check a recipient against your wallet's real history
npx addrguard check <recipient> --wallet <your address> --chain base

# Scan a wallet for planted lookalikes
npx addrguard scan <wallet> --chain ethereum
npx addrguard scan <tron wallet> --chain tron
```

Add `--json` for machine-readable output. `check` exits with `0` (trusted or unknown), `2` (suspicious), `3` (dangerous) or `1` (error), so it drops into shell scripts and CI.

Chains: `ethereum`, `optimism`, `bsc`, `gnosis`, `polygon`, `base`, `arbitrum`, `celo`, `linea`, `scroll`, any numeric EVM chain id, and `tron`.

## Library

```ts
import { checkRecipient, scanWallet, fetchHistory } from 'addrguard';

// 1. Offline, with an address book
const r = checkRecipient('0x7a3f000000000000000000000000000000002a90', {
  trusted: ['0x7a3f9c2e5b8d4a1f6c0e9b2d5a8f3c1e4b7d2a90'],
});
r.verdict; // 'dangerous'
r.summary; // 'DO NOT SEND. Looks like 0x7a3f9c2e…'

// 2. With the sender's history (who they really pay + planted transfers)
const wallet = '0x...';
const history = await fetchHistory(wallet, { chain: 'base' });
checkRecipient(recipient, { wallet, history });

// 3. Scan a wallet
const scan = scanWallet(wallet, history);
for (const a of scan.attempts) {
  console.log(a.poisoner, 'imitates', a.imitates, a.youSentToIt ? '(FUNDS SENT)' : '');
}
```

You can pass your own history from any indexer. Each item is a `Transfer`:

```ts
interface Transfer {
  hash: string;
  from: string;
  to: string;
  value: string;          // integer string in the smallest unit
  token?: { address: string; symbol?: string; decimals?: number }; // omit for the native coin
  timestamp?: string;     // ISO 8601
}
```

Tip: include the wallet's own native transactions (with `token` omitted). addrguard uses them to tell which token transfers the wallet really signed, which defeats spoofed "outgoing" transfers.

See [`examples/agent-guard.ts`](examples/agent-guard.ts) for a `send()` wrapper an agent cannot bypass.

### Verdicts

| Verdict | Meaning |
|---|---|
| `trusted` | You have used this exact address before and nothing suspicious was found. |
| `unknown` | Valid and no warning signs, but new to you. Confirm it with the recipient. |
| `suspicious` | Partial lookalike, or the address pinged you with dust or zero-value transfers. |
| `dangerous` | Lookalike of a trusted address, planted by a spoofed transfer, tied to a fake token, bad checksum, or not a valid address. Do not send. |

## MCP server for AI agents

The `addrguard-mcp` binary is a stdio MCP server with three read-only tools:

- `check_recipient`: call before every payment. Takes `recipient`, optional `trusted`, optional `wallet` + `chain`.
- `scan_wallet`: lists poisoning attempts in a wallet.
- `compare_addresses`: explains whether two addresses are really the same.

**Claude Code**

```bash
claude mcp add addrguard -- npx -y --package=addrguard addrguard-mcp
```

**Claude Desktop, Cursor and other clients**

```json
{
  "mcpServers": {
    "addrguard": {
      "command": "npx",
      "args": ["-y", "--package=addrguard", "addrguard-mcp"],
      "env": { "BLOCKSCOUT_API_KEY": "optional", "TRONGRID_API_KEY": "optional" }
    }
  }
}
```

A good line for your agent's instructions: *"Before sending any crypto, call `check_recipient`. Never send when the verdict is dangerous; ask the user when it is suspicious or unknown."*

## How detection works

1. **Format and checksum.** Invalid addresses and EVM addresses whose mixed case does not match EIP-55 are dangerous.
2. **Trusted set.** Your `trusted` list plus every address the wallet actually paid. A transfer counts as a real payment only if it moved value and, when native transactions are available, the wallet signed it.
3. **Lookalikes.** The recipient is compared with every trusted address after the fixed prefix (`0x`, `T`, `bc1q`). Matching **3+ characters at both ends** is dangerous; **4+ at one end** is suspicious. Thresholds are configurable (`minBoth`, `minEither`). For hex, a 4+4 match happens by chance about 1 in 4.3 billion times.
4. **History evidence.** Zero-value spoofs "from" the wallet, zero-value and dust pings, and fake tokens are attached to the address involved.
5. **Past losses.** If the wallet paid both an address and its lookalike, the one paid later is flagged, because that payment may already have gone to a poisoner.

## Data sources and API keys

| Chain | Source | Key |
|---|---|---|
| EVM | [Blockscout](https://www.blockscout.com/) multichain API (`api.blockscout.com/{chainId}`) | `BLOCKSCOUT_API_KEY`, free tier at dev.blockscout.com |
| EVM | Any Blockscout explorer via `--explorer-url` / `explorerUrl` | depends on the explorer |
| Tron | [TronGrid](https://www.trongrid.io/) | `TRONGRID_API_KEY`, optional |
| Any | Your own `Transfer[]` | none |

History is only read; addrguard never signs or sends anything.

## Limitations

- A brand-new address with no lookalike is `unknown`, never `trusted`. No tool can prove a new address belongs to the person you mean.
- Tron history currently includes TRC-20 transfers only, so spoofed transfers there are judged by value and token, not by signature.
- Fake-token detection compares symbols within the wallet's own history; it does not use a global token registry.
- The scan reads the most recent pages of history (configurable with `maxPages`).

## Releases

Releases are automated. Bump `version` in `package.json`, push a matching tag such as `v0.2.0`, and the [Release workflow](.github/workflows/release.yml) builds, tests, attaches the package to a GitHub release and publishes it to npm through [trusted publishing](https://docs.npmjs.com/trusted-publishers) with provenance. No npm token is stored anywhere.

## Contributing

Issues and pull requests are welcome, especially real-world poisoning patterns that slip through (please share transaction hashes) and new history providers.

```bash
npm install
npm test
npm run build
```

## License

MIT
