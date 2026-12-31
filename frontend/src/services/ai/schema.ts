// services/ai/schema.ts — checks a tool call's input against the tool's schema.
//
// Every tool input is validated here before anything runs. A model's tool call
// is text it generated, streamed eagerly (so a long input can arrive cut off),
// and it decides what happens to the person's documents: nothing reaches a tool
// unless it has the shape the tool declared. The errors are written for the
// model, which reads them as the tool result and can correct the call.
//
// It covers the subset of JSON Schema the tool definitions in tools.ts use, and
// nothing else: an unsupported keyword is a bug in a definition, not input.

export interface Schema {
  type?: 'object' | 'array' | 'string' | 'number' | 'integer' | 'boolean'
  description?: string
  properties?: Record<string, Schema>
  required?: string[]
  additionalProperties?: boolean
  items?: Schema
  enum?: readonly (string | number)[]
  minItems?: number
  maxItems?: number
  minLength?: number
  maxLength?: number
  minimum?: number
  maximum?: number
  /** Several allowed shapes; the first that fits wins. */
  anyOf?: Schema[]
}

export function validate(value: unknown, schema: Schema, path = 'input'): string[] {
  if (schema.anyOf) {
    const attempts = schema.anyOf.map((s) => validate(value, s, path))
    if (attempts.some((errs) => errs.length === 0)) return []
    return [`${path} does not match any allowed form: ${attempts.map((e) => e[0]).join('; or ')}`]
  }
  const errors: string[] = []
  switch (schema.type) {
    case 'object': {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return [`${path} must be an object`]
      const obj = value as Record<string, unknown>
      for (const key of schema.required ?? []) {
        if (obj[key] === undefined || obj[key] === null) errors.push(`${path}.${key} is required`)
      }
      for (const [key, v] of Object.entries(obj)) {
        const prop = schema.properties?.[key]
        if (!prop) {
          if (schema.additionalProperties === false) errors.push(`${path}.${key} is not a known field`)
          continue
        }
        if (v === undefined || v === null) continue
        errors.push(...validate(v, prop, `${path}.${key}`))
      }
      return errors
    }
    case 'array': {
      if (!Array.isArray(value)) return [`${path} must be an array`]
      if (schema.minItems !== undefined && value.length < schema.minItems) errors.push(`${path} needs at least ${schema.minItems} item(s)`)
      if (schema.maxItems !== undefined && value.length > schema.maxItems) errors.push(`${path} allows at most ${schema.maxItems} item(s)`)
      if (schema.items) {
        value.forEach((item, i) => errors.push(...validate(item, schema.items as Schema, `${path}[${i}]`)))
      }
      return errors.slice(0, 20)
    }
    case 'string': {
      if (typeof value !== 'string') return [`${path} must be a string`]
      if (schema.minLength !== undefined && value.length < schema.minLength) errors.push(`${path} must not be empty`)
      if (schema.maxLength !== undefined && value.length > schema.maxLength) errors.push(`${path} is longer than ${schema.maxLength} characters`)
      if (schema.enum && !schema.enum.includes(value)) errors.push(`${path} must be one of: ${schema.enum.join(', ')}`)
      return errors
    }
    case 'integer':
    case 'number': {
      if (typeof value !== 'number' || !Number.isFinite(value)) return [`${path} must be a number`]
      if (schema.type === 'integer' && !Number.isInteger(value)) errors.push(`${path} must be a whole number`)
      if (schema.minimum !== undefined && value < schema.minimum) errors.push(`${path} must be at least ${schema.minimum}`)
      if (schema.maximum !== undefined && value > schema.maximum) errors.push(`${path} must be at most ${schema.maximum}`)
      if (schema.enum && !schema.enum.includes(value)) errors.push(`${path} must be one of: ${schema.enum.join(', ')}`)
      return errors
    }
    case 'boolean':
      return typeof value === 'boolean' ? [] : [`${path} must be true or false`]
    default:
      return []
  }
}
