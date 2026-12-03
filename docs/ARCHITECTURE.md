# Digital Garden with Astro + Pages CMS — Architecture & Roadmap

_Researched 2 December 2026 against the live Astro docs (site built with Astro v7.4.2) and the Pages CMS docs._

**Legend** — used throughout so you can tell what is confirmed from what is opinion:

- ✅ **Verified**: confirmed in the official docs during this research.
- 💡 **Recommendation**: my architectural judgment.
- ⚠️ **Assumption**: plausible but not verified. Spike it before relying on it.

Example files referenced below live in [`docs/examples/`](examples/). They are **reference sketches**, written against the current docs but not yet compiled or run in a real Astro project. Expect small type fixes when you drop them into Phase 2.

---

## TL;DR

1. **Static Astro site + Markdown in Git + Pages CMS as a form UI over the same repo.** There is no API and no database. GitHub is the single source of truth, and every save in Pages CMS is a commit that triggers a rebuild.
2. **Build-time Content Collections with the `glob()` loader**, one collection per content type, plus a shared base schema. Don't use live collections: a garden is static content.
3. **Five types:** `notes`, `articles`, `bookmarks`, `projects`, `topics`. "Evergreen" is a **maturity stage on notes** (`seedling → budding → evergreen`), not a separate type.
4. **Links are plain Markdown links with root-relative URLs** (`[text](/notes/some-slug)`). Backlinks and the graph are computed at build time by scanning `entry.body`. You don't need a Markdown plugin, so the setup is unaffected by Astro 7's switch to the Sätteri pipeline, and it works with the link button in the Pages CMS editor.
5. **Three-tier organization:** inline links (primary), **topics** (curated hubs, a `reference` field), and **tags** (free-form strings).
6. **`status: draft | published | archived`** in frontmatter, filtered in one helper.
7. **Add later:** Pagefind search, RSS, and the sitemap come in phase 7. Graph visualization, wikilinks, git-derived dates, and OG images are optional.

---

## 1. Architecture and technology

### 1.1 How Astro and Pages CMS fit together

```
 ┌──────────────┐   commits via GitHub API   ┌──────────────────┐   push webhook   ┌──────────────┐
 │  Pages CMS   │ ─────────────────────────▶ │  GitHub repo     │ ───────────────▶ │  Host CI     │
 │ (app.pagescms│ ◀───── reads .pages.yml ── │  .pages.yml      │                  │ astro build  │
 │  .org or     │        + content files     │  src/content/**  │                  │ + pagefind   │
 │  self-host)  │                            │  public/media/** │                  └──────┬───────┘
 └──────────────┘                            └──────────────────┘                         │ static HTML
        ▲                                            ▲                                    ▼
   you, in a browser                      you, in your editor / Obsidian              CDN (Netlify,
   (forms, media upload)                  (same files, same Git history)              Cloudflare, Vercel…)
```

- ✅ Pages CMS is configured with a `.pages.yml` file at the repo root. `content` entries are `collection` (a folder), `file` (a single file), or `group` (a sidebar section).
- ✅ Pages CMS edits files in place and commits them. It does not know about Astro. It needs only paths, a format (inferred from the extension), and field definitions.
- ✅ Hosted Pages CMS is at `app.pagescms.org`. You can also self-host it (Node or Cloudflare Workers).
- 💡 The two tools share only one thing: **the file format contract** (folder paths, frontmatter keys, value formats). Most of this document is about designing that contract well.

### 1.2 Content Collections vs Content Layer vs live collections

- ✅ Since Astro 6, the only form of content collections is the **Content Layer API**. Config lives in `src/content.config.ts`, every collection declares a `loader`, the legacy `type: 'content'` form is gone, `slug` is replaced by `id`, and you render with `render(entry)`.
- ✅ Astro 6 moved to **Zod 4**. Import `z` from `astro/zod` (`z` from `astro:content` is deprecated).
- ✅ **Live collections** (`defineLiveCollection`, `getLiveEntry`) fetch at request time and need on-demand rendering.
- 💡 **Use build-time collections with the built-in `glob()` loader.** Live collections suit data that changes faster than you can rebuild (inventory, prices). A garden changes when you commit, and a rebuild is exactly the right trigger. A custom loader is also unnecessary, because `glob()` already handles Markdown on disk.

### 1.3 Storage, querying, rendering

| Concern    | Approach                                                                                                                                 |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Storage    | `src/content/<type>/<slug>.md`, flat per type (`subfolders: false` in Pages CMS)                                                         |
| Validation | Zod schemas in `src/content.config.ts`. A build fails on bad frontmatter, which is the safety net for CMS edits                          |
| Querying   | `getCollection(type, filter)` wrapped in **one module** (`src/lib/garden.ts`) that applies status filtering, sorting, and the link graph |
| Rendering  | `render(entry)` → `<Content />` inside a shared layout. Static generation via `getStaticPaths()`                                         |

### 1.4 GitHub's role

- GitHub is the **database, the audit log, and the backup**. Every Pages CMS save is a commit (✅ commit messages and identity are configurable per collection).
- You can edit the same files locally (VS Code, Obsidian) and push. Pages CMS will see them, because it reads the repo.
- 💡 Protect `main` lightly: allow Pages CMS to commit directly (it is your main authoring tool), but run `astro check` + `astro build` in CI on every push, so a broken frontmatter edit is caught before or at deploy.
- 💡 The "edit history" view of a note is free: link to `github.com/<you>/<repo>/commits/main/src/content/notes/<slug>.md` from each page. This is a classic garden feature (showing growth) that needs no code.

### 1.5 Limitations and considerations

| Limitation                                                                                                                           | Status                                                                   | Mitigation                                                                                                               |
| ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| No rendered preview of your Astro layout inside Pages CMS                                                                            | ⚠️ (I found no preview feature in the config docs)                       | Rely on fast rebuilds plus your host's deploy previews. Keep `status: draft` until you're happy                          |
| `select` fields have a **fixed** value list, with no "create new" option                                                             | ✅                                                                       | Use a free `string` list for tags. Use a `reference` to the `topics` collection for curated taxonomy                     |
| `reference` fields store the **file path** by default (`src/content/topics/astro.md`)                                                | ✅                                                                       | Normalize to an id in the Zod schema (see example). Don't depend on the `{name}` token until you've tested what it emits |
| Renaming an entry in Pages CMS renames the file but doesn't update references or links to it                                         | ✅ rename is a supported operation. ⚠️ that it doesn't rewrite referrers | Build-time **dead-link warnings** (in `garden.ts`). Consider `operations: { rename: false }` once a note is published    |
| A `reference` field targets **one** collection                                                                                       | ✅ (`options.collection` is singular)                                    | Express cross-type relations with inline links, not frontmatter                                                          |
| Large folders can time out                                                                                                           | ✅                                                                       | `large: true` on the collection. Not needed for hundreds of notes                                                        |
| Dates are stored as formatted **strings**                                                                                            | ✅                                                                       | `z.coerce.date()` in the schema                                                                                          |
| The rich-text editor preserves simple MDX component tags but recommends source mode for complex MDX                                  | ✅                                                                       | Default to `.md`. Reserve `.mdx` for rare interactive pieces you edit locally                                            |
| Wikilinks (`[[Note]]`) in the visual editor                                                                                          | ⚠️ the editor may escape `[[` on round-trip                              | Another reason to use standard Markdown links as the canonical syntax                                                    |
| Astro 7 renders Markdown with **Sätteri** by default. remark/rehype plugins need `@astrojs/markdown-remark` + `processor: unified()` | ✅                                                                       | The recommended design uses **no Markdown plugins**, so this doesn't affect you                                          |
| Node ≥ 22.12 required (since Astro 6)                                                                                                | ✅                                                                       | Pin it in `.nvmrc` and in your host settings                                                                             |

---

## 2. Digital garden concepts and features

### 2.1 Essential vs optional

| Feature                                                                                                      | Tier                          | Why                                                                                                                       |
| ------------------------------------------------------------------------------------------------------------ | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| **Notes** with maturity stages                                                                               | **Essential (MVP)**           | The heart of a garden. Stages (seedling/budding/evergreen) give you permission to publish half-formed ideas               |
| **Evergreen notes**                                                                                          | **Essential, but as a stage** | An evergreen is a note that has matured. Modeling it as its own type forces file moves and URL changes when an idea grows |
| **Articles**                                                                                                 | Essential                     | Long-form, "finished" writing. Different reading layout, included in RSS                                                  |
| **Topics**                                                                                                   | Essential                     | Curated hub pages ("Maps of Content") that make the garden navigable without a rigid hierarchy                            |
| **Backlinks**                                                                                                | **Essential**                 | Cheap at build time and the single biggest "garden" signal                                                                |
| **Drafts / status**                                                                                          | Essential                     | Needed from day one because Pages CMS commits straight to the repo                                                        |
| **Tags**                                                                                                     | Essential (light)             | Loose, low-ceremony grouping. Tag index pages are cheap                                                                   |
| **Bookmarks**                                                                                                | Phase 2                       | High-value and low-effort, but not needed to launch                                                                       |
| **Projects**                                                                                                 | Phase 2                       | Same as bookmarks                                                                                                         |
| **Full-text search**                                                                                         | Phase 2 (Pagefind)            | Essential once you pass ~50 entries. Zero runtime cost until used                                                         |
| **RSS + sitemap**                                                                                            | Phase 2                       | Official integrations, about 30 minutes of work                                                                           |
| **Graph visualization**                                                                                      | **Optional**                  | Delightful, rarely navigational. The data (`/graph.json`) is cheap, but the UI is the costly part                         |
| Wikilinks, transclusion, hover previews, stacked notes, git-derived "last tended" dates, OG image generation | Optional                      | Each is self-contained and can be added without touching the content model                                                |

### 2.2 Garden conventions worth adopting

- **Epistemic status**: an optional one-liner like "speculative" or "fairly confident". 💡 Store it as `confidence` (select). It costs nothing and is very garden-native.
- **Planted / tended dates** instead of "published": `created` + `updated`, both shown.
- **Non-chronological home page**: show topics, recently tended notes, and evergreens rather than a reverse-chronological feed.
- **Links in context**: backlinks show the _sentence_ that contains the link, not just a title (implemented in the `garden.ts` sketch).

---

## 3. Content model and CMS configuration

### 3.1 Directory layout

```
.
├── .pages.yml                     # Pages CMS config
├── astro.config.mjs
├── public/
│   └── media/                     # CMS uploads (served as /media/...)
├── src/
│   ├── content.config.ts          # collections + Zod schemas
│   ├── content/
│   │   ├── notes/<slug>.md
│   │   ├── articles/<slug>.md
│   │   ├── bookmarks/<slug>.md
│   │   ├── projects/<slug>.md
│   │   └── topics/<slug>.md
│   ├── data/site.yml              # site settings (Pages CMS `file` entry)
│   ├── lib/
│   │   ├── garden.ts              # status filter, URLs, link graph, backlinks
│   │   └── dates.ts
│   ├── layouts/
│   │   ├── BaseLayout.astro       # <head>, SEO, nav, footer
│   │   └── EntryLayout.astro      # article shell, meta, backlinks slot
│   ├── components/
│   │   ├── EntryMeta.astro        # type badge, stage, dates, topics, tags
│   │   ├── EntryCard.astro        # list item, varies by type
│   │   ├── Backlinks.astro
│   │   ├── TopicList.astro
│   │   ├── StageBadge.astro
│   │   └── Search.astro           # Pagefind UI (phase 7)
│   ├── pages/
│   │   ├── index.astro
│   │   ├── [collection]/index.astro
│   │   ├── [collection]/[id].astro
│   │   ├── tags/[tag].astro
│   │   ├── rss.xml.ts
│   │   └── graph.json.ts          # optional
│   └── styles/global.css
└── docs/
```

### 3.2 Content types

All types share a **base**:

| Field         | Type                             | Required            | Notes                                                  |
| ------------- | -------------------------------- | ------------------- | ------------------------------------------------------ |
| `title`       | string                           | ✓                   | Also drives the filename on create                     |
| `description` | text                             |                     | Used for SEO, cards, and RSS. 💡 Required for articles |
| `status`      | `draft \| published \| archived` | ✓ (default `draft`) |                                                        |
| `created`     | date `yyyy-MM-dd`                | ✓                   | Pages CMS defaults it to today ✅                      |
| `updated`     | date                             |                     | Set manually when you "tend" a note                    |
| `topics`      | reference[] → topics             |                     | Stored as paths, normalized to ids                     |
| `tags`        | string[]                         |                     | Lowercase kebab-case by convention                     |

Per type:

| Type         | Extra fields                                                                                | URL                  |
| ------------ | ------------------------------------------------------------------------------------------- | -------------------- |
| **note**     | `stage: seedling \| budding \| evergreen`, `confidence?`                                    | `/notes/<slug>/`     |
| **article**  | `description` (required), `cover?`, `featured?`                                             | `/articles/<slug>/`  |
| **bookmark** | `url` (required), `author?`, `source?` (site name), `via?`                                  | `/bookmarks/<slug>/` |
| **project**  | `projectStatus: active \| paused \| complete \| abandoned`, `repo?`, `website?`, `started?` | `/projects/<slug>/`  |
| **topic**    | `description`, `featured?` (pin on home page)                                               | `/topics/<slug>/`    |

### 3.3 Example frontmatter

```yaml
# src/content/notes/spaced-repetition-for-ideas.md
---
title: Spaced repetition for ideas, not just facts
description: Revisiting notes on a schedule turns a pile of notes into a thinking tool.
status: published
stage: budding
confidence: speculative
created: 2026-11-14
updated: 2026-12-01
topics:
  - src/content/topics/learning.md
  - src/content/topics/tools-for-thought.md
tags: [memory, writing]
---
Andy Matuschak's idea of [evergreen notes](/notes/evergreen-notes/) assumes notes get revisited…
```

```yaml
# src/content/bookmarks/garden-history.md
---
title: A Brief History & Ethos of the Digital Garden
url: https://maggieappleton.com/garden-history
author: Maggie Appleton
source: maggieappleton.com
status: published
created: 2026-11-20
topics: [src/content/topics/digital-gardens.md]
tags: [gardening]
---
Best single overview of where gardens come from. Her six "patterns" map well to [my stage model](/notes/note-maturity/).
```

### 3.4 Pages CMS configuration

The full file is in [`examples/.pages.yml`](examples/.pages.yml). Key decisions in it:

- ✅ `filename: '{primary}.md'` → a note titled "Spaced repetition" becomes `spaced-repetition.md`, so **filename = slug = Astro `id`**. With `field: create`, you can adjust the slug when creating an entry, and only then.
- ✅ `components:` define the shared fields (`status`, `created`, `topics`, …) once and reuse them across collections.
- ✅ `view:` gives each collection useful list columns (stage, status, updated), sorting, and search.
- ✅ `subfolders: false`, which keeps every type flat.
- ✅ `body` with `type: rich-text` edits the Markdown below the frontmatter.

### 3.5 Taxonomy strategy

💡 Use three tiers, from most to least intentional:

1. **Inline links**: the real structure. Written in prose, with context.
2. **Topics**: a small, curated set (aim for fewer than 30). Each one is a _page you write_, with an intro and the entries that belong to it. They are first-class content, link targets, and they appear in the graph.
3. **Tags**: cheap, free-form, unvalidated. Good for cross-cutting facets (`#til`, `#quote`, `#tool`). Tag pages are auto-generated lists.

Avoid **categories** as a fourth system. Content _types_ already play that role.

Promotion path: when a tag accumulates enough entries and you have something to _say_ about it, create a topic and move the entries over.

### 3.6 Slugs and permalinks

- 💡 The slug is the filename: lowercase kebab-case, enforced by Pages CMS via `{primary}` slugification ✅, plus a `pattern` on the filename input if you expose it.
- 💡 URLs are `/<type>/<slug>/`. They are stable and readable, and the type prefix lets the same slug exist in two types without colliding (a topic and a note can both be `astro`).
- 💡 Don't put dates in URLs. Notes evolve, and a date in the URL lies about that.
- 💡 Keep `rename: false` on published entries, or add an `aliases: []` field later and generate redirect pages from it.

### 3.7 Images and assets

| Option                                    | How                                                     | Pros                                                                          | Cons                                                                                                                                                                |
| ----------------------------------------- | ------------------------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A. `public/media` (recommended start)** | ✅ `media: { input: public/media, output: /media }`     | Verified Pages CMS pattern. Works in frontmatter and in the body. Zero config | No Astro image optimization (no resizing, no AVIF/WebP)                                                                                                             |
| B. `src/assets` with relative output      | `input: src/assets/media`, `output: ../../assets/media` | Astro's `image()` schema helper and Markdown image optimization apply         | ⚠️ Only works if every content file sits at the same depth (true with flat folders). Pages CMS previews of relative paths are unverified. **Spike before adopting** |
| C. External bucket/CDN                    | ✅ Pages CMS Pro cloud storage (S3-compatible)          | Keeps the repo small                                                          | Paid. Another moving part                                                                                                                                           |

💡 Start with **A**, rename uploads with `rename: safe`, and compress images before upload. If image weight becomes a problem, spike **B** in one collection. Your content model doesn't change, only the path prefix (a one-line codemod).

### 3.8 Draft / published / archived workflow

| Status      | Built in production?           | Listed?                                                          | RSS / sitemap? | Search index? |
| ----------- | ------------------------------ | ---------------------------------------------------------------- | -------------- | ------------- |
| `draft`     | No (built in `astro dev` only) | —                                                                | —              | —             |
| `published` | Yes                            | Yes                                                              | Yes            | Yes           |
| `archived`  | Yes (URLs keep working)        | Hidden from indexes. Shown on its page with an "archived" banner | No             | Optional      |

- All filtering lives in `isVisible()` / `isListed()` in `garden.ts`, never in individual pages.
- Pages CMS has no built-in editorial state ✅ (a date "doesn't schedule anything"), so `status` is the workflow.
- 💡 For larger edits to already-published pieces, edit on a branch locally and merge. ⚠️ Pages CMS may support working on non-default branches, but I didn't verify it, so don't build your workflow around it.

---

## 4. Astro implementation

### 4.1 Collections and schema validation

See [`examples/content.config.ts`](examples/content.config.ts). Highlights:

- A `base` Zod object extended per type.
- `z.coerce.date()` for Pages CMS's string dates.
- `topics` accepts the path Pages CMS stores and **transforms it to an id** (`src/content/topics/learning.md` → `learning`).
- `glob({ pattern: '[^_]*.md', base: './src/content/notes' })`. Files that start with `_` are ignored, which is handy for templates.

### 4.2 Routes and static generation

💡 Use **one dynamic route for all entry types**, `src/pages/[collection]/[id].astro`, with type-specific bits as small components. Five near-identical page files drift apart. One route plus a `switch` in `EntryMeta` doesn't.

```astro
---
// src/pages/[collection]/[id].astro
import { render } from 'astro:content'
import { GARDEN_COLLECTIONS, getGarden } from '../../lib/garden'
import EntryLayout from '../../layouts/EntryLayout.astro'

export async function getStaticPaths() {
  const garden = await getGarden()
  return garden.entries.map((entry) => ({
    params: { collection: entry.collection, id: entry.id },
    props: { entry },
  }))
}

const { entry } = Astro.props
const { Content, headings } = await render(entry)
const garden = await getGarden()
const backlinks = garden.backlinksOf(entry)
---

<EntryLayout entry={entry} headings={headings} backlinks={backlinks}>
  <Content />
</EntryLayout>
```

Also add `src/pages/[collection]/index.astro`, which lists the type sorted by `updated ?? created`, and `src/pages/tags/[tag].astro`.

### 4.3 Components and layouts

- `BaseLayout`: `<html lang>`, `<head>` (SEO component), skip link, header nav, `<main>`, footer.
- `EntryLayout`: title, `EntryMeta`, optional table of contents (from `headings`, for articles only), `<slot />`, then `TopicList`, `Backlinks`, and an "edit history" link.
- `EntryCard`: one component whose content varies by `entry.collection`. A bookmark card shows its domain and links out. A note card shows its stage.
- 💡 Only `.astro` components. No UI framework for the MVP.

### 4.4 Markdown and MDX

- ✅ Astro 7 uses Sätteri for `.md` and `.mdx`, with GFM, smart punctuation, and heading IDs built in.
- 💡 Default to `.md`. Add `@astrojs/mdx` only when you have a real need for a component inside prose (an interactive demo, for example), and author those files locally. Pages CMS infers format from the extension, so keep a collection to one extension. If you adopt MDX, make it its own collection (such as `labs`) or switch a collection's glob to `*.{md,mdx}` and test how Pages CMS handles the mix ⚠️.
- If you later need a remark/rehype plugin (wikilinks, footnote popovers), either look for a Sätteri port or opt into `processor: unified()` from `@astrojs/markdown-remark` ✅.

### 4.5 Related content and backlinks

See [`examples/garden.ts`](examples/garden.ts). How it works:

1. Load every visible entry of every collection **once** per build (memoized in production and rebuilt on each request in dev, so edits show up immediately).
2. Scan `entry.body` with a regex for root-relative links to known collections: `](/notes/slug)`, `](/topics/x/#heading)`, and so on.
3. Build `outgoing` and `incoming` maps. For each backlink, capture the **paragraph context** around the link.
4. **Warn on dead links** (links to missing or draft entries) at build time.
5. Combine signals into **"related"**: a shared topic counts 3, mutual links 2, a shared tag 1. Take the top N.

💡 Regex over raw Markdown is deliberately simple. It is good enough because _you_ control the link syntax. If it ever isn't, swap in an mdast walk (`mdast-util-from-markdown`) behind the same function signature.

### 4.6 Search

- 💡 **Pagefind**: it is static and indexes the built HTML, so it can't drift from your content. It loads nothing until the user searches.
- Simplest setup: `"build": "astro build && pagefind --site dist"`, and add `data-pagefind-body` on the main article element so nav and footer chrome stay out of the index. Add `data-pagefind-filter="type"` to get filtering by type for free.
- The `astro-pagefind` integration exists, but the CLI step has fewer dependencies. ⚠️ Check that the integration is compatible with Astro 7 before choosing it.

### 4.7 RSS and sitemap

- `@astrojs/rss`: one feed for **articles + evergreen notes** (signal), plus optionally `/notes/rss.xml` for everything (firehose). Set `site` in `astro.config.mjs`. In Astro 6+, use `import.meta.env.SITE` inside `getStaticPaths` ✅, because `Astro.site` is deprecated there.
- `@astrojs/sitemap`: excludes drafts automatically, because drafts aren't built. Filter archived URLs with its `filter` option.

### 4.8 SEO and social metadata

- One `Seo.astro` component: `<title>`, description, canonical URL, Open Graph and Twitter tags, `article:published_time`/`modified_time`, and JSON-LD (`Article` for articles, `CreativeWork` for notes).
- Set `noindex` on archived entries if you prefer.
- OG images: start with one static default image. Generated per-entry images (Satori/`astro-og-canvas`) are a phase 8 enhancement.

### 4.9 Performance and accessibility

- Ship **zero JS** by default. The only scripts are Pagefind (on interaction) and, optionally, the graph island on its own page.
- Self-host one variable font with `font-display: swap`, or use a system font stack.
- Use semantic landmarks, a skip link, visible focus styles, `prefers-reduced-motion`, a `prefers-color-scheme` theme, and AA contrast.
- Use `<time datetime>` for dates and `aria-label` for icon-only links. Give stage badges text, not color alone.

---

## 5. Design and user experience

**Philosophy:** a garden is a _place you wander_, not a feed you scroll. Design for depth (following links) over recency.

- **Typography first:** a reading measure of 60–72ch, 1.6–1.7 line height, a serif for body text and a sans for UI and meta, generous spacing between paragraphs. Body size 18–20px on desktop.
- **Home page:** a short intro, pinned **topics** (featured), "recently tended" (sorted by `updated`), "evergreens", and a quiet link to everything. No pagination, no hero image.
- **Clear hierarchy on an entry page:** type and stage first (small caps label), then the title, then meta (planted/tended dates and topics), the body, and finally "Linked from" (backlinks with context), "Related", and "Topics".
- **Contextual navigation:** breadcrumb-like `Notes / Spaced repetition`, topic chips, and backlinks _below_ the content. On wide screens, put the table of contents and backlinks in a sticky right margin (a `grid-template-columns: 1fr min(70ch, 100%) 1fr` layout makes this easy).
- **Visual distinction by type**, subtle and consistent:
  - **Note**: a growth icon by stage (🌱 seedling / 🌿 budding / 🌳 evergreen), with an SVG plus a text label.
  - **Article**: larger title, drop cap or lead paragraph, table of contents.
  - **Bookmark**: the external domain prominently, with an arrow-out icon. The page is mostly your annotation.
  - **Project**: a status pill (active, paused, …) and repo/site links.
  - **Topic**: an intro, then entries grouped by type.
- **Responsive:** single column under ~900px, with marginalia (table of contents, backlinks) collapsing below the content.
- **Honest affordances:** show "seedling: rough thinking" so readers calibrate. Show "archived" banners.

---

## 6. Resources

### Official documentation

| Resource                                                                                                                                             | Why it's useful                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Astro: Content collections](https://docs.astro.build/en/guides/content-collections/)                                                                | The canonical guide to loaders, schemas, `reference()`, querying, and rendering. Covers build-time and live collections                                                                                                                                                                                                                                                                                                                                                                     |
| [Astro: Upgrade to v6](https://docs.astro.build/en/guides/upgrade-to/v6/)                                                                            | Explains the Content Layer-only world, Zod 4, the `astro/zod` import, Node 22.12. Essential if you copy older tutorials, which are mostly Astro 4/5                                                                                                                                                                                                                                                                                                                                         |
| [Astro: Upgrade to v7](https://docs.astro.build/en/guides/upgrade-to/v7/)                                                                            | The Sätteri Markdown switch, how to stay on remark/rehype, and the reserved `src/fetch.ts`                                                                                                                                                                                                                                                                                                                                                                                                  |
| [Astro: Markdown](https://docs.astro.build/en/guides/markdown-content/)                                                                              | Sätteri vs unified config syntax, built-in GFM, heading IDs                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| [Astro: Images](https://docs.astro.build/en/guides/images/)                                                                                          | `src/` vs `public/` image handling and the `image()` schema helper. Read before choosing image option B                                                                                                                                                                                                                                                                                                                                                                                     |
| [Astro: RSS recipe](https://docs.astro.build/en/recipes/rss/) and [@astrojs/sitemap](https://docs.astro.build/en/guides/integrations-guide/sitemap/) | Official, minimal feed and sitemap setup                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| [Pages CMS docs](https://pagescms.org/docs/)                                                                                                         | Particularly [Collections & files](https://pagescms.org/docs/configuration/content/), [Fields](https://pagescms.org/docs/configuration/fields/), [Reference](https://pagescms.org/docs/configuration/fields/reference/), [Filenames](https://pagescms.org/docs/configuration/content/filename/), [Views](https://pagescms.org/docs/configuration/content/view/), [Media](https://pagescms.org/docs/configuration/media/), [Components](https://pagescms.org/docs/configuration/components/) |
| [Pages CMS source (GitHub)](https://github.com/pagescms/pagescms)                                                                                    | Issues and Discussions are where limitations show up first (for example, a stale-config caching question from September 2026)                                                                                                                                                                                                                                                                                                                                                               |
| [Pagefind](https://pagefind.app/)                                                                                                                    | Static search. The docs cover filters, `data-pagefind-body`, and UI customization                                                                                                                                                                                                                                                                                                                                                                                                           |

### Garden thinking (concepts, not code)

| Resource                                                                                                    | Why                                                                                                                                  |
| ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| [Maggie Appleton: A Brief History & Ethos of the Digital Garden](https://maggieappleton.com/garden-history) | The definitive essay. Its patterns (topography over timelines, continuous growth, imperfection) justify most design choices above    |
| [Andy Matuschak: Evergreen notes](https://notes.andymatuschak.org/Evergreen_notes)                          | The source of the "evergreen" concept. Explains why it's a _maturity_, not a format                                                  |
| [Quartz](https://quartz.jzhao.xyz/)                                                                         | Not Astro, but the most polished open-source reference for backlinks, graph, popover previews, and search UX. Borrow ideas, not code |

### Astro garden implementations (found via search; check recent commit activity before borrowing)

| Repo                                                                                                          | What to look at                                                                                                    |
| ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| [stereobooster/astro-digital-garden](https://astro-digital-garden.stereobooster.com/recipes/backlinks/)       | A "recipes" site covering backlinks, graph, wikilinks, and search in Astro. The best single reference for phase 6+ |
| [withastro/roadmap #689: Content collection as a graph](https://github.com/withastro/roadmap/discussions/689) | Background on why graphs and backlinks aren't built into Astro, and the community patterns                         |
| [malcolmbastien/sprout](https://github.com/malcolmbastien/sprout)                                             | Maturity states (seeds/sprouts/evergreen) and Git-history-based growth tracking                                    |
| [annie-seaward/astro-stacked-digital-garden](https://github.com/annie-seaward/astro-stacked-digital-garden)   | Stacked-notes (Andy Matuschak–style) navigation, which is a phase 8 idea                                           |
| [Veka theme](https://astro.build/themes/details/veka/)                                                        | Wikilinks + Pagefind + folder routing in a minimal starter                                                         |
| [wikibonsai/astro-wikibonsai](https://github.com/wikibonsai/astro-wikibonsai)                                 | A more opinionated knowledge-graph layer. Useful to see how far the idea can go                                    |

---

## 7. Implementation roadmap

### Phase 1: Project foundation

- **Objectives:** a repo that builds and deploys an empty site.
- **Files:** `package.json`, `astro.config.mjs` (`site`), `tsconfig.json` (strict), `.nvmrc` (`22`), `.gitignore`, `README.md`, CI workflow (`astro check && astro build`).
- **Dependencies:** `astro` (7.x). Nothing else yet.
- **Decisions:** host (Netlify, Cloudflare Pages, or Vercel; all trigger on push), domain, `trailingSlash: 'always'` (pick one now, because URLs are forever).
- **Pitfalls:** Node < 22.12 on the host. Starting from an Astro 4/5-era template that uses `src/content/config.ts` and `entry.slug`.
- **Done when:** a push to `main` deploys a "hello" page, and CI fails on a type error.

### Phase 2: Collections and schemas

- **Objectives:** typed content for all five types, with seed entries.
- **Files:** `src/content.config.ts`, 2–3 sample files per type, `src/lib/garden.ts` (status filter + `urlFor` only).
- **Dependencies:** Phase 1.
- **Decisions:** frontmatter key names (`created` vs `date`, and so on). **They are hard to change later**, so lock them now.
- **Pitfalls:** Zod 4 `.default()` must match the _output_ type. A YAML `2026-11-14` parses as a `Date` while a quoted one parses as a string: `z.coerce.date()` handles both.
- **Done when:** `astro check` passes, a bad `status` value fails the build, and `getCollection` returns typed data.

### Phase 3: Pages CMS + GitHub

- **Objectives:** edit content from the browser.
- **Files:** `.pages.yml`, `public/media/.gitkeep`.
- **Dependencies:** Phase 2 (the field names must match the schema).
- **Decisions:** hosted vs self-hosted (start hosted), media option A vs B, whether to allow rename.
- **Pitfalls:** `.pages.yml` field names drifting from Zod keys (there is no shared source of truth, so add a comment header in both files pointing to the other). The `{primary}` slug from long titles produces long filenames, so expose `filename.field: create`.
- **Done when:** you create a note in Pages CMS, it commits, the site rebuilds, and the note appears (or doesn't, while it's a draft).

### Phase 4: Authoring workflow

- **Objectives:** a comfortable daily loop.
- **Files:** `docs/WRITING.md` (your own conventions: link syntax, tag style, when to promote a stage), templates (`_template.md` in each folder, ignored by the glob), `view:` tuning in `.pages.yml`.
- **Decisions:** the link convention (`[text](/notes/slug/)`) and the tag casing.
- **Pitfalls:** inconsistent tags (`AI` vs `ai`). Normalize in the schema with `.transform(t => t.toLowerCase())`.
- **Done when:** writing, linking, and publishing a note takes under two minutes, from the CMS or from local files.

### Phase 5: Layouts, components, navigation

- **Objectives:** a readable, distinctive garden.
- **Files:** `BaseLayout`, `EntryLayout`, `EntryMeta`, `EntryCard`, `StageBadge`, `TopicList`, `pages/index.astro`, `[collection]/index.astro`, `[collection]/[id].astro`, `tags/[tag].astro`, `topics` page, `styles/global.css`.
- **Decisions:** your type scale, plain CSS vs Tailwind (💡 plain CSS with custom properties is plenty for a typographic site), dark mode.
- **Pitfalls:** five per-type page files that drift apart. Over-designing before you have 20 real notes.
- **Done when:** every type renders, there are list pages, there is one dynamic entry route, and Lighthouse a11y ≥ 95 with zero JS shipped.

### Phase 6: Relationships and backlinks

- **Objectives:** a connected garden.
- **Files:** a full `src/lib/garden.ts` (graph, backlinks with context, related, dead-link warnings), `Backlinks.astro`, `Related.astro`, topic pages that list members grouped by type.
- **Decisions:** related-score weights. Whether dead links fail the build in CI (💡 warn locally, fail in CI).
- **Pitfalls:** memoizing in dev, which leaves backlinks stale. Links with or without trailing slashes or `#anchors` (the regex normalizes both). Links to drafts counted as backlinks in production.
- **Done when:** linking A→B shows A in B's backlinks with a context snippet, and a typo in a link prints a warning.

### Phase 7: Search, RSS, sitemap, SEO

- **Objectives:** discoverability.
- **Files:** `Search.astro`, `pages/rss.xml.ts`, `Seo.astro`, `public/robots.txt`, `astro.config.mjs` integrations.
- **Dependencies:** `pagefind` (dev dependency), `@astrojs/rss`, `@astrojs/sitemap`.
- **Pitfalls:** Pagefind indexing nav and footer (use `data-pagefind-body`). Pagefind not working in `astro dev`, because it indexes `dist`, so test with `astro build && astro preview`. Feeds with relative URLs.
- **Done when:** search finds body text, the feed validates, the sitemap lists only public URLs, and OG previews render.

### Phase 8: Optional enhancements (each independent)

| Enhancement            | Approach                                                                                                              | Notes                                                                                    |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Graph view             | `pages/graph.json.ts` from `garden.ts`. A `/graph` page with one island (d3-force or `force-graph`, `client:visible`) | Also consider a small _local_ graph on each note (1–2 hops) instead of a global hairball |
| Wikilinks              | A Sätteri plugin, or `unified()` + `@flowershow/remark-wiki-link`, resolving against `garden.ts`                      | Also extend the backlink regex to `[[...]]`                                              |
| Hover previews         | A small vanilla script that fetches a target page's `<meta name="description">` or a `/previews.json`                 | Keep it under 2 KB                                                                       |
| "Last tended" from Git | Read `git log -1 --format=%cI -- <file>` at build time                                                                | Needs full clone depth on the host                                                       |
| OG images              | `astro-og-canvas` or Satori at build time                                                                             |                                                                                          |
| Redirects              | An `aliases` field → generated redirect pages                                                                         | Lets you allow rename safely                                                             |
| Image optimization     | Media option B (spike first)                                                                                          |                                                                                          |

---

## 8. Technical recommendations

### Recommended architecture, and why

**Static Astro 7 + build-time Content Layer collections (`glob`) + Pages CMS over the same GitHub repo, with relationships derived at build time from standard Markdown links.**

- **No lock-in:** content is plain Markdown + YAML. You could drop Pages CMS, Astro, or both and keep every word.
- **One source of truth:** Git. There is no sync step, no database, no API keys in the frontend.
- **Validated:** Zod catches CMS mistakes at build time, before they reach readers.
- **Plugin-free linking:** this survives Markdown pipeline changes (Astro 7 just changed its pipeline), works in the Pages CMS editor's link UI, and still renders correctly on GitHub.
- **Grows without rewrites:** every phase 8 feature reads from `garden.ts`. None of them changes the content model.

### Dependencies

| Package                                  | When                                   | Purpose               |
| ---------------------------------------- | -------------------------------------- | --------------------- |
| `astro`                                  | Phase 1                                | Framework             |
| `@astrojs/rss`                           | Phase 7                                | Feeds                 |
| `@astrojs/sitemap`                       | Phase 7                                | Sitemap               |
| `pagefind` (dev)                         | Phase 7                                | Search index          |
| `@astrojs/check`, `typescript` (dev)     | Phase 1                                | CI type checks        |
| `@astrojs/mdx`                           | Only if needed                         | Components in prose   |
| `@astrojs/markdown-remark`               | Only if you need remark/rehype plugins | Opt back into unified |
| a graph lib (`force-graph` / `d3-force`) | Phase 8                                | Graph island          |

No UI framework, no CSS framework, no date library (`Intl.DateTimeFormat` is enough).

### Decide early (expensive to change)

1. **URL scheme**: `/<type>/<slug>/` and the trailing-slash policy.
2. **Frontmatter key names and value formats** (`created`, `status` values, date format).
3. **Link syntax**: standard root-relative Markdown links.
4. **Evergreen as a stage**, not a type.
5. **Media location** (option A vs B), because it determines every image path in your content.
6. **Topic reference storage** (the default `{path}`). Changing `value` later doesn't rewrite existing entries ✅.

### Postpone

Graph visualization, wikilinks, MDX, hover previews, OG image generation, git-derived dates, comments/webmentions, i18n, and any client-side framework.

### Reasons to reconsider the stack

- **You write mostly in Obsidian** and want wikilinks, embeds, and transclusion everywhere: Quartz, or Astro plus an Obsidian-first pipeline, will fight you less than a form-based CMS.
- **You need live preview while editing:** look at a CMS with visual editing (TinaCMS, or Keystatic, which also has first-class Astro support).
- **Multiple non-technical editors with roles and review workflows:** Pages CMS has collaborators, but a fuller editorial workflow may need a different tool.
- **Thousands of heavily interlinked notes:** build-time graph computation stays fine into the low thousands. Beyond that, measure build time and consider caching the graph as an artifact.
