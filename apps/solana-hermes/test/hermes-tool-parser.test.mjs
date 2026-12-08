import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildToolResponseMessage,
  hasToolCalls,
  parseToolCalls,
  stripToolCalls,
} from '../src/agent/hermes-tool-parser.ts';

test('parseToolCalls handles multiple tool calls, nested quotes, Hermes 4 think blocks, and malformed JSON', () => {
  const raw = `<think>Evaluating signal and checking balance first.</think>
<tool_call>
{"name": "parse_signal", "arguments": {"raw_message": "Buy \\"$BONK\\" now!", "source_channel": "@alpha"}}
</tool_call>
<tool_call>
{not valid json at all}
</tool_call>
<tool_call>
{"name": "get_wallet_balance", "arguments": {}}
</tool_call>
Done.`;

  assert.equal(hasToolCalls(raw), true);
  let skipped = 0;
  const calls = parseToolCalls(raw, () => {
    skipped++;
  });
  assert.equal(skipped, 1);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].name, 'parse_signal');
  assert.equal(calls[0].arguments.raw_message, 'Buy "$BONK" now!');
  assert.equal(calls[1].name, 'get_wallet_balance');
  assert.equal(stripToolCalls(raw), 'Done.');
});

test('buildToolResponseMessage formats Hermes <tool_response> XML', () => {
  const msg = buildToolResponseMessage('get_wallet_balance', {
    success: true,
    data: { sol_balance: 2.5 },
  });
  assert.match(msg, /^<tool_response>\n/);
  assert.match(msg, /"name":"get_wallet_balance"/);
  assert.match(msg, /<\/tool_response>$/);
});
