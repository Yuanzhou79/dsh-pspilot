import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createStreamDecoder,
  detectChildEncoding,
  keepTailBytes,
  normalizeEncoding,
} from '../src/encoding.mjs'

test('normalizeEncoding: auto, labels and code pages', () => {
  assert.equal(normalizeEncoding('auto'), null)
  assert.equal(normalizeEncoding(undefined), null)
  assert.equal(normalizeEncoding('utf8'), 'utf-8')
  assert.equal(normalizeEncoding('UTF-8'), 'utf-8')
  assert.equal(normalizeEncoding('gbk'), 'gbk')
  assert.equal(normalizeEncoding('gb2312'), 'gbk')
  assert.equal(normalizeEncoding('936'), 'gbk')
  assert.equal(normalizeEncoding('65001'), 'utf-8')
  assert.equal(normalizeEncoding('1252'), 'windows-1252')
  assert.throws(() => normalizeEncoding('not-a-real-encoding'), /不认识的编码标签/)
  assert.throws(() => normalizeEncoding('99999'), /不认识的代码页/)
})

test('createStreamDecoder: GBK multibyte split across arbitrary chunk boundaries', () => {
  // "中文测试" encoded as GBK bytes; a decoder must keep state between chunks.
  const gbkBytes = Buffer.from([0xd6, 0xd0, 0xce, 0xc4, 0xb2, 0xe2, 0xca, 0xd4])
  const decoder = createStreamDecoder('gbk')
  let text = ''
  for (const byte of gbkBytes) {
    text += decoder.decode(Buffer.from([byte]))
  }
  text += decoder.end()
  assert.equal(text, '中文测试')
})

test('createStreamDecoder: UTF-8 split inside a 3-byte character', () => {
  const bytes = Buffer.from('中文', 'utf8')
  const decoder = createStreamDecoder('utf-8')
  const first = decoder.decode(bytes.subarray(0, 2))
  const second = decoder.decode(bytes.subarray(2))
  assert.equal(first + second + decoder.end(), '中文')
})

test('keepTailBytes keeps a valid tail and never splits a surrogate pair', () => {
  assert.equal(keepTailBytes('abcdef', 3), 'def')
  const text = 'a😀b中文'
  for (let max = 1; max <= 16; max += 1) {
    const tail = keepTailBytes(text, max)
    assert.ok(Buffer.byteLength(tail, 'utf8') <= max)
    const firstUnit = tail.charCodeAt(0)
    assert.ok(!(firstUnit >= 0xdc00 && firstUnit <= 0xdfff), `截断在低代理项处: ${JSON.stringify(tail)}`)
    assert.ok(text.endsWith(tail))
  }
  assert.equal(keepTailBytes('', 10), '')
})

test('detectChildEncoding: reports a decodable label for the redirected child encoding', async () => {
  const info = await detectChildEncoding()
  assert.equal(info.source, 'detected')
  assert.ok(info.webName && info.webName.length > 0)
  assert.ok(info.psVersion.startsWith('7'), `unexpected PS version: ${info.psVersion}`)
  // The label must be a TextDecoder-supported encoding so the viewer can decode.
  assert.doesNotThrow(() => new TextDecoder(info.label))
  if (info.warning) {
    // A host whose console encoding TextDecoder does not implement (for example
    // ibm437 on an en-US runner) must take the documented fallback path instead
    // of throwing.
    assert.ok(info.warning.length > 0)
    assert.notEqual(info.webName, info.label)
  } else {
    assert.equal(new TextDecoder(info.webName).encoding, info.label)
  }
  assert.ok(info.detectMs > 0)
})
