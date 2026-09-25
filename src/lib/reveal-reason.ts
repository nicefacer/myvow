/**
 * The floor and ceiling on a stated reveal reason.
 *
 * Its own module, with no imports, so a browser bundle can pull it in: the
 * client reveal control needs the floor to gate its button, and importing it
 * from src/lib/identity-reveal.ts (which imports PrismaClient) would drag the
 * database client into the browser. Both the server module and the DB CHECK
 * enforce the same numbers -- the CHECK is the real guard.
 */
export const REASON_MIN_LENGTH = 10
export const REASON_MAX_LENGTH = 500
