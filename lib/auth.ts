import { cookies } from "next/headers";
import { COOKIE_NAME, TokenPayload, verifyJwt } from "./jwt";
import { prisma } from "./prisma";
import { NextResponse } from "next/server";

/**
 * Gets the current authenticated session payload from cookies
 */
export async function getSession(): Promise<TokenPayload | null> {
  const cookieStore = cookies();
  const token = cookieStore.get(COOKIE_NAME)?.value;
  if (!token) return null;
  return verifyJwt(token);
}

/**
 * Gets the current user with latest details from the database
 */
export async function getCurrentUser() {
  const session = await getSession();
  if (!session) return null;

  const user = await prisma.user.findUnique({
    where: { id: session.id },
    select: {
      id: true,
      loginId: true,
      name: true,
      email: true,
      phone: true,
      role: true,
      company: true,
      department: true,
      location: true,
      profilePicture: true,
      dateOfJoining: true,
      mustChangePassword: true,
      isActive: true,
      createdAt: true,
    },
  });

  return user;
}

/**
 * Guard for route handlers requiring authentication
 */
export async function requireAuth(): Promise<{ session: TokenPayload; error?: never } | { session?: never; error: NextResponse }> {
  const session = await getSession();
  if (!session) {
    return {
      error: NextResponse.json(
        { error: "Unauthorized. Please log in." },
        { status: 401 }
      ),
    };
  }

  // Verify that the user still exists in database (guards against stale session cookies)
  const user = await prisma.user.findUnique({
    where: { id: session.id },
    select: { id: true, isActive: true },
  });

  if (!user || !user.isActive) {
    const errorRes = NextResponse.json(
      { error: "Session invalid or user not found. Please log in." },
      { status: 401 }
    );
    errorRes.cookies.set(COOKIE_NAME, "", { maxAge: 0, path: "/" });
    return { error: errorRes };
  }

  return { session };
}

/**
 * Guard for route handlers requiring ADMIN role.
 * Role is verified against the database (not the JWT) so a demoted user
 * cannot retain admin access through a stale token.
 */
export async function requireAdmin(): Promise<{ session: TokenPayload; error?: never } | { session?: never; error: NextResponse }> {
  const { session, error } = await requireAuth();
  if (error) return { error };

  // Re-read role from DB to catch role changes without waiting for token expiry
  const dbUser = await prisma.user.findUnique({
    where: { id: session.id },
    select: { role: true },
  });

  if (!dbUser || dbUser.role !== "ADMIN") {
    return {
      error: NextResponse.json(
        { error: "Forbidden. Admin access required." },
        { status: 403 }
      ),
    };
  }

  return { session };
}
