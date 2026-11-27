import { randomUUID } from 'node:crypto';

export const newId = (): string => randomUUID();
export const now = (): string => new Date().toISOString();

/** A request the user can fix — routes turn this into a 400 with the message shown as-is. */
export class ValidationError extends Error {}
