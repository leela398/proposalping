import crypto from 'node:crypto';

const SLUG_ALPHABET = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/**
 * Generates a 40-character URL-safe MCP token (exceeds the 32+ char requirement).
 */
export function generateMcpToken(): string {
  return crypto.randomBytes(24).toString('hex');
}

/**
 * Generates a random 10-character unambiguous slug for public proposal URLs.
 */
export function generateSlug(length = 10): string {
  const bytes = crypto.randomBytes(length);
  let result = '';
  for (let i = 0; i < length; i++) {
    result += SLUG_ALPHABET[bytes[i] % SLUG_ALPHABET.length];
  }
  return result;
}
