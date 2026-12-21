import { expect, it } from 'vitest'
import { field, fields, scalar } from './research-proto'

it('keeps UTF-8 byte lengths and multi-byte cloud message tags distinct', () => {
  const text = '云'.repeat(43)
  const wire = Buffer.concat([field(23, text), field(30, 3)])
  const expected = Buffer.from(`ba018101${'e4ba91'.repeat(43)}f00103`, 'hex')
  expect(wire).toEqual(expected)
  expect(fields(expected, 23)[0].toString()).toBe(text)
  expect(scalar(expected, 30)).toBe(3)
  expect(() => fields(expected.subarray(0, -1), 23)).toThrow()
  expect(() => fields(expected.subarray(0, -4), 23)).toThrow()
})
