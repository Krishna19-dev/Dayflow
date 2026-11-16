import bcrypt from "bcryptjs";
import { randomInt } from "crypto";

const SALT_ROUNDS = 10;

/**
 * Cryptographically secure pick from a character set
 */
function securePickChar(charset: string): string {
  return charset[randomInt(charset.length)];
}

/**
 * Generates a cryptographically random temporary password (mixed case + digits + special).
 * Uses crypto.randomInt to avoid Math.random bias.
 */
export function generateTemporaryPassword(length: number = 9): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnpqrstuvwxyz";
  const digits = "23456789";
  const special = "!@#$%";
  const all = upper + lower + digits + special;

  // Guarantee at least one character from each required class
  const chars: string[] = [
    securePickChar(upper),
    securePickChar(lower),
    securePickChar(digits),
    securePickChar(special),
  ];

  for (let i = chars.length; i < length; i++) {
    chars.push(securePickChar(all));
  }

  // Fisher-Yates shuffle using crypto.randomInt
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }

  return chars.join("");
}

/**
 * Hashes a plaintext password using bcrypt
 */
export async function hashPassword(plainPassword: string): Promise<string> {
  return await bcrypt.hash(plainPassword, SALT_ROUNDS);
}

/**
 * Compares a plaintext password with a bcrypt hash
 */
export async function comparePassword(
  plainPassword: string,
  hashedPassword: string
): Promise<boolean> {
  return await bcrypt.compare(plainPassword, hashedPassword);
}
