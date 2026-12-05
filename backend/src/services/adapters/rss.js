import Parser from "rss-parser";
import { safeFetchText } from "../../utils/safe-fetch.js";

const parser = new Parser();

export async function fetch(source) {
    try {
        // Fetch through the SSRF-safe client, then parse; parser.parseURL would
        // follow any URL (and redirect) without checks.
        const xml = await safeFetchText(source.url);
        const feed = await parser.parseString(xml);
        console.log(`Fetched Successfully : ${source.name}`)
        return feed.items.map(item => ({
            title: item.title,
            link: item.link || item.guid,
            content: item.content?.replace(/<[^>]*>/g, "").trim() || item.contentSnippet || null,
            publishedAt: item.isoDate ? new Date(item.isoDate) : (item.pubDate ? new Date(item.pubDate) : null)
        }));
    } catch (error) {
        console.error(`RSS fetch failed for source ${source.id}:`, error.message);
        throw error;
    }
}
