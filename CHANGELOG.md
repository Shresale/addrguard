# Changelog

## 0.1.1

- `npx -y addrguard mcp` starts the MCP server, so MCP clients and registries can run it without `--package`.
- Listed in the official MCP Registry as `io.github.Shresale/addrguard` (`server.json`, `mcpName` in package.json).

## 0.1.0

First release.

- `checkRecipient`: verdict (`trusted`, `unknown`, `suspicious`, `dangerous`) for a recipient, with findings and lookalike matches.
- `scanWallet`: lists poisoning attempts in a wallet's history, the address each one imitates, the evidence, and whether funds were already sent to a lookalike.
- Detects zero-value spoofed transfers, zero-value and dust pings, fake tokens that copy a symbol, and bad EIP-55 checksums.
- Address formats: EVM, Tron, Bitcoin (bech32 and base58), Solana.
- History providers: Blockscout (EVM chains) and TronGrid (Tron).
- CLI (`addrguard`) and MCP server (`addrguard-mcp`) for AI agents.
