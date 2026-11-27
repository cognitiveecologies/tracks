import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { DATA_DIR, getDb } from '../db.ts';
import { newId, now } from '../util.ts';
import type { Credential } from './credentials.ts';

/**
 * The small shared half of running Claude: where a call's scratch directory
 * lives, the run log (which credential served each call — `api_key_source:
 * 'none'` means the subscription, which is the point), and turning a failure
 * into a sentence the user can act on. The call itself is `oneshot.ts`.
 */

export function agentDir(agentId: string): string {
  const dir = resolve(DATA_DIR, 'agents', agentId);
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function recordRun(agentId: string, sessionId: string, credential: Credential, apiKeySource: string | null, subtype: string, cost: number | null): void {
  getDb()
    .prepare(
      `INSERT INTO agent_run (id, agent_id, session_id, credential, api_key_source, result_subtype, cost_usd, created_at)
       VALUES (?,?,?,?,?,?,?,?)`,
    )
    .run(newId(), agentId, sessionId || null, credential, apiKeySource, subtype, cost, now());
}

export function describeResult(subtype: string, detail?: string): string | null {
  switch (subtype) {
    case 'error_api': return `Claude couldn't run: ${detail ?? 'the request was refused'}`;
    case 'success': return null;
    case 'error_not_authenticated': return "Claude isn't signed in on this Mac — open Claude Code in a terminal and run /login, then try again.";
    case 'error_rate_limited': return "Claude's usage window is full right now. Try again in a little while — nothing was lost, your words are saved.";
    case 'error_max_turns': return 'Claude ran out of steps on that one. Try again.';
    default: return `Claude couldn't finish that (${subtype}). Your words are saved — try again.`;
  }
}

export function lastRun(): { lastRunAt: string; result: string; credential: string; apiKeySource: string | null } | null {
  const row = getDb()
    .prepare('SELECT created_at, result_subtype, credential, api_key_source FROM agent_run ORDER BY created_at DESC LIMIT 1')
    .get() as { created_at: string; result_subtype: string; credential: string; api_key_source: string | null } | undefined;
  return row ? { lastRunAt: row.created_at, result: row.result_subtype, credential: row.credential, apiKeySource: row.api_key_source } : null;
}
