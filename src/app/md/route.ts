import { site } from "@/content/site";
import { pageMarkdown } from "@/lib/markdown";

export const dynamic = "force-static";
export const revalidate = 86400;

/** The Markdown twin of the page, served at /index.md by a rewrite. The Link header keeps search engines on the HTML original. */
export async function GET() {
  return new Response(await pageMarkdown(), {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      Link: `<${site.url}>; rel="canonical"`,
    },
  });
}
