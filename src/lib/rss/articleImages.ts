import { z } from "zod";

export const articleContentImageSchema = z.object({
  url: z.string().url().max(2048),
  alt: z.string().max(300),
  caption: z.string().max(300),
}).strict();

export const articleContentImagesSchema = z.array(articleContentImageSchema).max(8);

export type ArticleContentImage = z.infer<typeof articleContentImageSchema>;

export function parseArticleContentImages(value: unknown): ArticleContentImage[] {
  return value == null ? [] : articleContentImagesSchema.parse(value);
}
