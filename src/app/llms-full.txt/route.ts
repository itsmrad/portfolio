import { site } from "@/content/site";
import { pageMarkdown } from "@/lib/markdown";

export const dynamic = "force-static";
export const revalidate = 86400;

/** The whole page in one plain-text Markdown file, for agents that look for llms-full.txt. */
export async function GET() {
  return new Response(await pageMarkdown(), {
    headers: { "Content-Type": "text/plain; charset=utf-8", Link: `<${site.url}>; rel="canonical"` },
  });
}
