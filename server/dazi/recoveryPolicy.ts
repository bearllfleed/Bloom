import { readFileSync } from 'node:fs';
import type { RecoveryCommand } from '../../src/domain/dazi/recoveryContract';

const flags = ['readRecovery', 'takeover', 'resumeShares', 'autoMatch', 'stopWrites'] as const;
type Policy = Record<(typeof flags)[number], boolean>;
const local: Policy = { readRecovery: true, takeover: true, resumeShares: true, autoMatch: true, stopWrites: false };
const stopped: Policy = { ...local, stopWrites: true };

function valid(value: unknown): value is Policy {
  return (
    !!value &&
    typeof value === 'object' &&
    Object.keys(value).length === flags.length &&
    flags.every((k) => typeof (value as Policy)[k] === 'boolean')
  );
}

// Read once per authenticated transaction. A configured but unreadable file must never reopen writes.
export function policyFor(subject: string): Policy {
  const file = process.env.BLOOM_RECOVERY_POLICY;
  if (file === undefined) return local;
  try {
    const config = JSON.parse(readFileSync(file, 'utf8'));
    if (!valid(config.defaults) || Object.keys(config).some((k) => !['defaults', 'subjects'].includes(k)))
      return stopped;
    const subjects = config.subjects === undefined ? {} : config.subjects;
    if (!subjects || typeof subjects !== 'object' || Array.isArray(subjects) || !Object.values(subjects).every(valid))
      return stopped;
    const selected: Policy = Object.hasOwn(subjects, subject) ? subjects[subject] : config.defaults;
    return { ...selected, stopWrites: config.defaults.stopWrites || selected.stopWrites };
  } catch {
    return stopped;
  }
}

export function recoveryAccess(subject: string, command: RecoveryCommand): 'allow' | 'manual' | 'paused' {
  switch (command.type) {
    case 'operationStatus':
    case 'unshare':
    case 'leave':
    case 'deleteAccount':
    case 'revokeDevice':
      return 'allow';
  }
  const p = policyFor(subject);
  const frozen = p.stopWrites || process.env.BLOOM_DISABLE_TAKEOVER === '1';
  const matching = !frozen && p.autoMatch && process.env.BLOOM_DISABLE_MATCHING !== '1';
  if (!p.readRecovery) return 'paused';
  if (command.type === 'recoveryOverview') return 'allow';
  if (command.type === 'matchCatalog') return matching ? 'allow' : 'manual';
  if (frozen) return 'paused';
  switch (command.type) {
    case 'prepareTakeover':
    case 'takeover':
      return p.takeover ? 'allow' : 'paused';
    case 'resumeShares':
      return p.resumeShares && (matching || (!command.match && command.matchMode !== 'exact')) ? 'allow' : 'paused';
    case 'registerMatch':
      return matching ? 'allow' : 'paused';
    case 'sync':
      return p.resumeShares ? 'allow' : 'paused';
  }
}
