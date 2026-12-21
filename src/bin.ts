#!/usr/bin/env node
const argv = process.argv.slice(2);

if (argv[0] === 'mcp') {
  // `addrguard mcp` starts the stdio MCP server (same as the addrguard-mcp binary).
  await import('./mcp.js');
} else {
  const { main } = await import('./cli.js');
  main(argv).then(
    (code) => process.exit(code),
    (err: Error) => {
      console.error(`addrguard: ${err.message}`);
      process.exit(1);
    },
  );
}
