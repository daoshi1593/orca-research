// Codex cloud-client protobuf fields used by ThreadService.
const invalid = '云端响应格式异常，请刷新历史确认。'
function varint(value: number) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(invalid)
  }
  const bytes: number[] = []
  do {
    bytes.push((value & 127) | (value >= 128 ? 128 : 0))
    value = Math.floor(value / 128)
  } while (value)
  return Buffer.from(bytes)
}

export function field(tag: number, value: Buffer | number | string | undefined): Buffer {
  if (value === undefined) {
    return Buffer.alloc(0)
  }
  if (typeof value === 'number') {
    return Buffer.concat([varint(tag * 8), varint(value)])
  }
  const data = typeof value === 'string' ? Buffer.from(value) : value
  return Buffer.concat([varint(tag * 8 + 2), varint(data.length), data])
}

export function fields(bytes: Buffer, number: number, scalar = false) {
  if (!bytes) {
    throw new Error(invalid)
  }
  let i = 0
  const entries: Buffer[] = []
  function integer() {
    let n = 0
    for (let shift = 0; shift < 70 && i < bytes.length; shift += 7) {
      const b = bytes[i++]
      n += (b & 127) * 2 ** shift
      if (b < 128) {
        return n
      }
    }
    throw new Error(invalid)
  }
  while (i < bytes.length) {
    const tag = integer()
    if (!Number.isSafeInteger(tag) || tag < 8 || tag > 0xffffffff) {
      throw new Error(invalid)
    }
    switch (tag & 7) {
      case 0:
        {
          const n = integer()
          if (scalar && tag >>> 3 === number) {
            entries.push(Buffer.from(String(n)))
          }
        }
        break
      case 1:
        i += 8
        break
      case 5:
        i += 4
        break
      case 2: {
        const len = integer()
        if (!scalar && tag >>> 3 === number) {
          entries.push(bytes.subarray(i, i + len))
        }
        i += len
        break
      }
      default:
        throw new Error(invalid)
    }
    if (i > bytes.length) {
      throw new Error(invalid)
    }
  }
  return entries
}

export function scalar(bytes: Buffer, tag: number) {
  return Number(fields(bytes, tag, true)[0]?.toString())
}
