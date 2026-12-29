const assert = require('node:assert/strict')
const { test } = require('node:test')
const { NoObjectGeneratedError } = require('ai')

// The extension logger depends on the VS Code host. Keep the real SDK and form schema.
const logger = require.resolve('../out/src/utils/logger')
require.cache[logger] = { loaded: true, exports: { Logger: { debugToOutputChannel() {} } } }
const { generateStructuredCommitMessage } = require('../out/src/ai/ai-service')

const commit = { type: 'fix', description: 'Correct the total' }
const content = JSON.stringify(commit)

function generate(t, message, finishReason = 'stop') {
  const fetch = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ choices: [{ index: 0, message: { role: 'assistant', ...message }, finish_reason: finishReason }] }),
  )
  t.after(() => assert.equal(fetch.mock.callCount(), 1))
  return generateStructuredCommitMessage(
    'custom',
    'test-key',
    'test-model',
    'English',
    50,
    '+ return a + b',
    [{ value: 'fix' }],
    { scope: true, body: false, footer: false },
    'https://example.invalid/v1',
  )
}

test('accepts JSON in message.content when the provider omits the tool call', async (t) => {
  const result = await generate(t, { content: '  ' + content })
  assert.deepEqual(result, commit)
})

test('accepts enabled fields when the tool call list is empty', async (t) => {
  const scoped = { ...commit, scope: 'cart' }
  const result = await generate(t, { content: JSON.stringify(scoped), tool_calls: [] })
  assert.deepEqual(result, scoped)
})

test('prefers an existing tool call over JSON in the message', async (t) => {
  const result = await generate(t, {
    content: JSON.stringify({ ...commit, description: 'Ignore this' }),
    tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'json', arguments: content } }],
  })
  assert.deepEqual(result, commit)
})

for (const [name, text, reason] of [
  ['truncated response', content, 'length'],
  ['filtered response', content, 'content_filter'],
  ['plain text', 'fix: correct the total'],
  ['malformed JSON', '{"type":'],
  ['missing description', '{"type":"fix"}'],
  ['disabled field', JSON.stringify({ ...commit, body: 'unexpected' })],
]) {
  test(`rejects ${name}`, async (t) => {
    await assert.rejects(generate(t, { content: text }, reason), NoObjectGeneratedError)
  })
}
