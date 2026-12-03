// src/content.config.ts — Astro 6+/7 Content Layer collections.
// Keys MUST match .pages.yml field names.
import { defineCollection } from 'astro:content'
import { glob } from 'astro/loaders'
import { z } from 'astro/zod'

/** Pages CMS `reference` fields store a file path by default:
 *  "src/content/topics/learning.md" -> "learning" (the Astro entry id). */
const pathToId = (value: string) =>
  value
    .split('/')
    .pop()!
    .replace(/\.(md|mdx)$/, '')

const tag = z.string().trim().toLowerCase()

/** Form-based editors often save an emptied field as "" rather than removing it.
 *  Treat "" / null as "not set" for every optional field. */
const optional = <T extends z.ZodType>(schema: T) =>
  z.preprocess(
    (v) => (v === '' || v == null ? undefined : v),
    schema.optional(),
  )

const base = z.object({
  title: z.string().min(1),
  description: optional(z.string()),
  status: z.enum(['draft', 'published', 'archived']).default('draft'),
  // Pages CMS stores dates as strings; YAML may also parse them as Date.
  created: z.coerce.date(),
  updated: optional(z.coerce.date()),
  topics: z.array(z.string().transform(pathToId)).default([]),
  tags: z.array(tag).default([]),
})

const loaderFor = (folder: string) =>
  glob({ pattern: '[^_]*.md', base: `./src/content/${folder}` })

const notes = defineCollection({
  loader: loaderFor('notes'),
  schema: base.extend({
    stage: z.enum(['seedling', 'budding', 'evergreen']).default('seedling'),
    confidence: optional(
      z.enum(['speculative', 'exploring', 'fairly-confident', 'confident']),
    ),
  }),
})

const articles = defineCollection({
  loader: loaderFor('articles'),
  schema: ({ image }) =>
    base.extend({
      description: z.string().min(1), // required for articles
      cover: optional(image()), // "@media/x.jpg", optimized by Astro
      featured: z.boolean().default(false),
    }),
})

const bookmarks = defineCollection({
  loader: loaderFor('bookmarks'),
  schema: base.extend({
    url: z.url(), // Zod 4 top-level format
    author: optional(z.string()),
    source: optional(z.string()),
    via: optional(z.string()),
  }),
})

const projects = defineCollection({
  loader: loaderFor('projects'),
  schema: base.extend({
    projectStatus: z
      .enum(['active', 'paused', 'complete', 'abandoned'])
      .default('active'),
    repo: optional(z.url()),
    website: optional(z.url()),
  }),
})

const topics = defineCollection({
  loader: loaderFor('topics'),
  schema: base.omit({ topics: true }).extend({
    featured: z.boolean().default(false),
  }),
})

export const collections = { notes, articles, bookmarks, projects, topics }
