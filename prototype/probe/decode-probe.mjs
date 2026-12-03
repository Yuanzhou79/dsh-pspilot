// Streaming decode probe: GBK bytes split at arbitrary boundaries + encoding detect.
const gbk = Buffer.from('中文测试 abc\r\n', 'gbk')
console.log('gbk bytes', [...gbk])
const td = new TextDecoder('gbk')
let out = ''
for (const b of gbk) out += td.decode(Buffer.from([b]), { stream: true })
out += td.decode()
console.log('streamed gbk:', JSON.stringify(out))
console.log('utf8 label codepage probe...')
