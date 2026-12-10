import { expect, test } from 'claude-code/testing'
import { faultOf } from '../hooks/core/schema'

// Catches a list of types that throws at each call of its tool, and a null that passes a key that cannot be empty.
test('faultOf takes null and a text for a key of the types string and null, and refuses null for a key of the type string', () => {
  const schema = { properties: { owner_mark: { type: ['string', 'null'] }, next: { type: 'string' } } }
  expect(faultOf(schema, { owner_mark: null })).toBeUndefined()
  expect(faultOf(schema, { owner_mark: 'A question on prices stays with the owner.' })).toBeUndefined()
  expect(faultOf(schema, { owner_mark: 3 })).toContain('owner_mark')
  expect(faultOf(schema, { next: null })).toContain('next')
})

// Catches a faultOf that lets a key outside the properties through a schema that closes them, and one that refuses such
// a key under each schema.
test('faultOf refuses lanes_add under a schema with additionalProperties false and takes it under the same schema without the key', () => {
  const properties = { name: { type: 'string' } }
  const input = { name: 'batch-15', lanes_add: [] }
  expect(faultOf({ properties, additionalProperties: false }, input)).toContain('lanes_add')
  expect(faultOf({ properties }, input)).toBeUndefined()
})
