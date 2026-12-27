/**
 * Shared Financial Evidence Store.
 *
 * Single source of truth for a research run across all agents.
 * Guarantees deterministic numeric immutability: once a verified deterministic engine
 * writes a `locked: true` evidence record, no downstream narrative or synthesis agent
 * may overwrite or mutate it.
 */

import type {
  EvidenceEntry,
  EvidenceProvenance,
  SharedEvidenceStoreReaderWriter,
} from "./contracts";

export type EvidenceConflictEvent = {
  key: string;
  attempted_by: string;
  existing_owner: string;
  recorded_at: string;
  reason: string;
};

export class SharedFinancialEvidenceStore implements SharedEvidenceStoreReaderWriter {
  private readonly entries = new Map<string, EvidenceEntry>();
  private readonly conflicts: EvidenceConflictEvent[] = [];

  put<T>(key: string, value: T, provenance: Omit<EvidenceProvenance, "recorded_at">): void {
    const existing = this.entries.get(key);
    if (existing?.provenance.locked && existing.provenance.source_agent_id !== provenance.source_agent_id) {
      this.conflicts.push({
        key,
        attempted_by: provenance.source_agent_id,
        existing_owner: existing.provenance.source_agent_id,
        recorded_at: new Date().toISOString(),
        reason: `Blocked attempt by '${provenance.source_agent_id}' to overwrite locked verified evidence '${key}' owned by '${existing.provenance.source_agent_id}'.`,
      });
      throw new Error(
        `Evidence immutability violation: '${key}' is locked by '${existing.provenance.source_agent_id}'.`,
      );
    }

    this.entries.set(key, {
      key,
      value,
      provenance: {
        ...provenance,
        recorded_at: new Date().toISOString(),
      },
    });
  }

  get<T = unknown>(key: string): EvidenceEntry<T> | undefined {
    return this.entries.get(key) as EvidenceEntry<T> | undefined;
  }

  has(key: string): boolean {
    return this.entries.has(key);
  }

  keys(): string[] {
    return Array.from(this.entries.keys());
  }

  getConflicts(): EvidenceConflictEvent[] {
    return [...this.conflicts];
  }

  snapshot(): Record<string, EvidenceEntry> {
    const out: Record<string, EvidenceEntry> = {};
    for (const [k, v] of this.entries.entries()) {
      out[k] = v;
    }
    return out;
  }
}
