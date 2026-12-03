// src/lib/garden.ts — the single place that knows about visibility, URLs and links.
// Every page, feed, search filter and (later) the graph reads from here.
import { getCollection, type CollectionEntry } from 'astro:content';

export const GARDEN_COLLECTIONS = ['notes', 'articles', 'bookmarks', 'projects', 'topics'] as const;
export type GardenCollection = (typeof GARDEN_COLLECTIONS)[number];
export type GardenEntry = CollectionEntry<GardenCollection>;
type Key = `${GardenCollection}/${string}`;

// ---------- visibility ----------
const SHOW_DRAFTS = import.meta.env.DEV;

/** Gets a page built. Archived entries keep their URL. */
export const isVisible = (e: GardenEntry) =>
  e.data.status !== 'draft' || SHOW_DRAFTS;

/** Shows up in lists, feeds and backlinks. */
export const isListed = (e: GardenEntry) =>
  e.data.status === 'published' || (SHOW_DRAFTS && e.data.status === 'draft');

// ---------- urls & dates ----------
export const keyOf = (e: GardenEntry): Key => `${e.collection}/${e.id}`;
export const urlFor = (e: GardenEntry) => `/${e.collection}/${e.id}/`;
export const tendedAt = (e: GardenEntry) => e.data.updated ?? e.data.created;
export const byTended = (a: GardenEntry, b: GardenEntry) =>
  tendedAt(b).valueOf() - tendedAt(a).valueOf();

// ---------- link graph ----------
// Matches root-relative Markdown links: ](/notes/some-slug) ](/topics/x/#h) ](/articles/y/ "title")
const LINK_RE = new RegExp(
  String.raw`\]\(\/(${GARDEN_COLLECTIONS.join('|')})\/([a-z0-9-]+)\/?(?:#[^)\s]*)?(?:\s+"[^"]*")?\)`,
  'g',
);

export interface Backlink {
  entry: GardenEntry;
  context: string; // the paragraph containing the link, as plain-ish text
}

export interface Garden {
  entries: GardenEntry[]; // visible (built) entries
  get(key: Key): GardenEntry | undefined;
  backlinksOf(e: GardenEntry): Backlink[];
  outgoingOf(e: GardenEntry): GardenEntry[];
  relatedTo(e: GardenEntry, limit?: number): GardenEntry[];
  edges: Array<{ source: Key; target: Key }>; // for /graph.json later
}

async function buildGarden(): Promise<Garden> {
  const entries = (
    await Promise.all(GARDEN_COLLECTIONS.map((c) => getCollection(c, isVisible)))
  ).flat() as GardenEntry[];

  const byKey = new Map<Key, GardenEntry>(entries.map((e) => [keyOf(e), e]));
  const outgoing = new Map<Key, Set<Key>>();
  const incoming = new Map<Key, Backlink[]>();
  const edges: Garden['edges'] = [];

  for (const source of entries) {
    const from = keyOf(source);
    const targets = new Set<Key>();
    const paragraphs = (source.body ?? '').split(/\n{2,}/);

    for (const para of paragraphs) {
      for (const m of para.matchAll(LINK_RE)) {
        const to = `${m[1]}/${m[2]}` as Key;
        if (to === from) continue;
        const target = byKey.get(to);
        if (!target) {
          console.warn(`[garden] dead link in ${from}: /${to}/`);
          continue;
        }
        if (targets.has(to)) continue;
        targets.add(to);
        edges.push({ source: from, target: to });
        if (isListed(source)) {
          const list = incoming.get(to) ?? [];
          list.push({ entry: source, context: toPlainText(para) });
          incoming.set(to, list);
        }
      }
    }
    outgoing.set(from, targets);
  }

  const relatedTo = (e: GardenEntry, limit = 5) => {
    const self = keyOf(e);
    const scores = new Map<Key, number>();
    const bump = (k: Key, n: number) => k !== self && scores.set(k, (scores.get(k) ?? 0) + n);
    const myTopics = new Set('topics' in e.data ? e.data.topics : []);
    const myTags = new Set(e.data.tags);

    for (const other of entries) {
      if (!isListed(other)) continue;
      const k = keyOf(other);
      const otherTopics = 'topics' in other.data ? other.data.topics : [];
      bump(k, 3 * otherTopics.filter((t) => myTopics.has(t)).length);
      bump(k, other.data.tags.filter((t) => myTags.has(t)).length);
      if (outgoing.get(self)?.has(k)) bump(k, 2);
      if (outgoing.get(k)?.has(self)) bump(k, 2);
    }
    return [...scores]
      .filter(([, s]) => s > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, limit)
      .map(([k]) => byKey.get(k)!);
  };

  return {
    entries,
    edges,
    get: (k) => byKey.get(k),
    backlinksOf: (e) => (incoming.get(keyOf(e)) ?? []).sort((a, b) => byTended(a.entry, b.entry)),
    outgoingOf: (e) => [...(outgoing.get(keyOf(e)) ?? [])].map((k) => byKey.get(k)!),
    relatedTo,
  };
}

/** Strip Markdown syntax enough for a readable backlink snippet. */
function toPlainText(md: string) {
  return md
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '') // images
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1') // links -> text
    .replace(/[*_`>#]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 280);
}

// Memoize for production builds; rebuild every call in dev so edits show up immediately.
let cached: Promise<Garden> | undefined;
export function getGarden(): Promise<Garden> {
  if (import.meta.env.DEV) return buildGarden();
  return (cached ??= buildGarden());
}
