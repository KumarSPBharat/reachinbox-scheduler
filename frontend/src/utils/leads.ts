// Finds email addresses anywhere in CSV / TXT text (any column, any separator).
const EMAIL_REGEX = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi

export interface ParsedLeads {
  emails: string[] // valid, lower-cased, unique
  duplicates: number
}

export function parseLeads(text: string): ParsedLeads {
  const found = (text.match(EMAIL_REGEX) ?? []).map((e) => e.toLowerCase())
  const unique = [...new Set(found)]
  return { emails: unique, duplicates: found.length - unique.length }
}

export function isValidEmail(value: string): boolean {
  return /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i.test(value.trim())
}
