// Wrap any "send" function so an agent can never pay a lookalike address.
import { checkRecipient, fetchHistory } from 'addrguard';

export async function guardedSend(
  send: (to: string, amount: string) => Promise<string>,
  opts: { wallet: string; chain: string; to: string; amount: string; addressBook?: string[] },
): Promise<string> {
  const history = await fetchHistory(opts.wallet, { chain: opts.chain });
  const result = checkRecipient(opts.to, { wallet: opts.wallet, history, trusted: opts.addressBook ?? [] });
  if (result.verdict === 'dangerous') throw new Error(result.summary);
  if (result.verdict === 'suspicious') throw new Error(`Needs human confirmation: ${result.summary}`);
  return send(opts.to, opts.amount);
}
