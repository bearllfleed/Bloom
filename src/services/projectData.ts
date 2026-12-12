import { checkinRepo } from '@/data/repositories/checkinRepo';
import { projectRepo } from '@/data/repositories/projectRepo';
import type { DailyCounts, ProjectEntity } from '@/domain/types';
import { checkinChangeAt, getDataRevisions } from '@/stores/dataVersion';

const EMPTY: DailyCounts = new Map();
let projects: { revision: number; entities: ProjectEntity[] } | undefined;
let snapshot: ReturnType<typeof buildSnapshot> | undefined;

export function resetProjectData() {
  projects = undefined;
  snapshot = undefined;
}

export function projectEntities() {
  const revision = getDataRevisions().projects;
  if (projects?.revision !== revision) projects = { revision, entities: projectRepo.listEntities() };
  return projects.entities;
}

function buildSnapshot(entities: ProjectEntity[], counts: Map<string, DailyCounts>, revision: number) {
  const items = entities.map((project) => ({ project, counts: counts.get(project.id) ?? EMPTY }));
  return { entities, counts, items, revision };
}

export function projectData() {
  const entities = projectEntities();
  const revision = getDataRevisions().checkins;
  if (snapshot?.entities === entities && snapshot.revision === revision) return snapshot;

  const changed =
    snapshot?.entities === entities && snapshot.revision + 1 === revision ? checkinChangeAt(revision) : null;
  if (snapshot && changed) {
    const { projectId, date } = changed;
    const counts = new Map(snapshot.counts);
    const daily = new Map(counts.get(projectId));
    const count = checkinRepo.dailyCounts(projectId, date, date).get(date);
    if (count) daily.set(date, count);
    else daily.delete(date);
    if (daily.size) counts.set(projectId, daily);
    else counts.delete(projectId);
    snapshot = buildSnapshot(entities, counts, revision);
  } else {
    const counts = checkinRepo.countsByProject();
    const liveIds = new Set(entities.map((project) => project.id));
    for (const id of counts.keys()) if (!liveIds.has(id)) counts.delete(id);
    snapshot = buildSnapshot(entities, counts, revision);
  }
  return snapshot;
}
