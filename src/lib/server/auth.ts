import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { RequestEvent } from '@sveltejs/kit';
import { dev } from '$app/environment';
import { db } from './db';
import { sessions } from './db/schema/sessions';
import { users } from './db/schema/users';

const SESSION_COOKIE_NAME = 'session';
const SESSION_IDLE_TIMEOUT_MS = 1000 * 60 * 60 * 8;
const SESSION_ACTIVITY_PERSIST_INTERVAL_MS = 1000 * 60 * 5;

export type Session = { id: string; userId: number; expiresAt: Date };
export type SessionUser = {
    id: number;
    email: string;
    firstName: string;
    lastName: string;
    hasSeenTour: boolean;
};

export function generateSessionToken(): string {
    return crypto.randomBytes(32).toString('base64url');
}

export function hashToken(token: string): string {
    return crypto.createHash('sha256').update(token).digest('hex');
}

export async function createSession(token: string, userId: number): Promise<Session> {
    const now = new Date();
    const session: Session = {
        id: hashToken(token),
        userId,
        expiresAt: new Date(now.getTime() + SESSION_IDLE_TIMEOUT_MS)
    };

    await db.insert(sessions).values({ ...session, lastActiveAt: now });

    return session;
}

export async function validateSessionToken(
    token: string
): Promise<{ session: Session | null; user: SessionUser | null; expired: boolean }> {
    const sessionId = hashToken(token);

    const result = await db
        .select({
            id: sessions.id,
            userId: sessions.userId,
            lastActiveAt: sessions.lastActiveAt,
            email: users.email,
            firstName: users.firstName,
            lastName: users.lastName,
            tourCompletedAt: users.tourCompletedAt
        })
        .from(sessions)
        .innerJoin(users, eq(sessions.userId, users.id))
        .where(eq(sessions.id, sessionId));

    if (result.length === 0) {
        return { session: null, user: null, expired: false };
    }

    const row = result[0];
    const now = Date.now();

    if (now >= row.lastActiveAt.getTime() + SESSION_IDLE_TIMEOUT_MS) {
        await db.delete(sessions).where(eq(sessions.id, row.id));
        return { session: null, user: null, expired: true };
    }

    const expiresAt = new Date(now + SESSION_IDLE_TIMEOUT_MS);
    if (now - row.lastActiveAt.getTime() >= SESSION_ACTIVITY_PERSIST_INTERVAL_MS) {
        await db
            .update(sessions)
            .set({ lastActiveAt: new Date(now), expiresAt })
            .where(eq(sessions.id, row.id));
    }

    const session: Session = { id: row.id, userId: row.userId, expiresAt };
    const user: SessionUser = {
        id: row.userId,
        email: row.email,
        firstName: row.firstName,
        lastName: row.lastName,
        hasSeenTour: row.tourCompletedAt !== null
    };

    return { session, user, expired: false };
}

export async function invalidateSession(sessionId: string): Promise<void> {
    await db.delete(sessions).where(eq(sessions.id, sessionId));
}

export function setSessionTokenCookie(event: RequestEvent, token: string, expiresAt: Date): void {
    event.cookies.set(SESSION_COOKIE_NAME, token, {
        httpOnly: true,
        sameSite: 'lax',
        secure: !dev,
        expires: expiresAt,
        path: '/'
    });
}

export function deleteSessionTokenCookie(event: RequestEvent): void {
    event.cookies.delete(SESSION_COOKIE_NAME, { path: '/' });
}

export { SESSION_COOKIE_NAME };
