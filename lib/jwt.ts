import jwt from "jsonwebtoken";
import { jwtVerify, SignJWT } from "jose";

if (!process.env.JWT_SECRET) {
  throw new Error("FATAL: JWT_SECRET environment variable is not set. Set it in your .env file.");
}
const JWT_SECRET = process.env.JWT_SECRET;
const SECRET_KEY = new TextEncoder().encode(JWT_SECRET);
export const COOKIE_NAME = "dayflow_token";

export interface TokenPayload {
  id: string;
  loginId: string;
  email: string;
  name: string;
  role: "EMPLOYEE" | "ADMIN";
  mustChangePassword: boolean;
  department?: string;
  company?: string;
  // profilePicture is NOT included in the token to avoid exceeding the 4 KB cookie limit.
  // Fetch it from /api/auth/me or the employee profile endpoint instead.
}

/**
 * Sign JWT using jsonwebtoken (Node.js API routes)
 */
export function signJwt(payload: TokenPayload, expiresIn: jwt.SignOptions["expiresIn"] = "7d"): string {
  return jwt.sign(payload, JWT_SECRET, { expiresIn });
}

/**
 * Verify JWT using jsonwebtoken (Node.js API routes)
 */
export function verifyJwt(token: string): TokenPayload | null {
  try {
    return jwt.verify(token, JWT_SECRET) as TokenPayload;
  } catch {
    return null;
  }
}

/**
 * Verify JWT using jose (Edge runtime / middleware compatible)
 */
export async function verifyJwtEdge(token: string): Promise<TokenPayload | null> {
  try {
    const { payload } = await jwtVerify(token, SECRET_KEY);
    return payload as unknown as TokenPayload;
  } catch {
    return null;
  }
}

/**
 * Sign JWT using jose (Universal / Edge compatible)
 */
export async function signJwtEdge(payload: TokenPayload, expiresIn: string = "7d"): Promise<string> {
  return await new SignJWT({ ...payload })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(SECRET_KEY);
}
