/**
 * 本日の経済指標・要人発言・ドル円ニュース・オプション情報の検索。
 * 検索の失敗は致命的エラーにせず、警告を付けて分析を続行する（指標は「要確認」扱いになる）。
 */
import { fetchWithTimeout } from "../errors";
import type { SearchProviderName } from "../config";

export interface SearchItem {
  query: string;
  title: string;
  url: string;
  snippet: string;
  published?: string;
}

export interface SearchResult {
  items: SearchItem[];
  warnings: string[];
}

interface QuerySpec {
  q: string;
  news: boolean;
}

/** tradeDate: YYYY-MM-DD（JST取引日） */
export function buildQueries(tradeDate: string): QuerySpec[] {
  const [y, m, d] = tradeDate.split("-").map(Number);
  const ja = `${y}年${m}月${d}日`;
  return [
    { q: `${ja} 経済指標 発表予定 時刻 米国 日本 ドル円`, news: false },
    { q: `${ja} 要人発言 講演 予定 日銀 FRB`, news: true },
    { q: `ドル円 見通し ${m}月${d}日 ニュース`, news: true },
    { q: `ドル円 オプション NYカット ${m}月${d}日`, news: true },
  ];
}

const clip = (s: string, n = 700) => (s.length > n ? `${s.slice(0, n)}…` : s);

/* ---------------- Tavily  https://docs.tavily.com ---------------- */
async function tavily(apiKey: string, spec: QuerySpec): Promise<SearchItem[]> {
  const res = await fetchWithTimeout(
    "https://api.tavily.com/search",
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        query: spec.q,
        search_depth: "basic", // 1クレジット/回
        topic: spec.news ? "news" : "general",
        ...(spec.news ? { days: 3 } : { time_range: "week" }),
        max_results: 5,
        include_answer: false,
      }),
    },
    15_000,
  );
  if (res.status === 429 || res.status === 432 || res.status === 433) throw new Error(`Tavily 利用上限（HTTP ${res.status}）`);
  if (res.status === 401) throw new Error("Tavily のAPIキーが無効です（SEARCH_API_KEY を確認）");
  if (!res.ok) throw new Error(`Tavily HTTP ${res.status}`);
  const json = (await res.json()) as { results?: { title?: string; url?: string; content?: string; published_date?: string }[] };
  return (json.results ?? []).map((r) => ({
    query: spec.q,
    title: r.title ?? "",
    url: r.url ?? "",
    snippet: clip(r.content ?? ""),
    published: r.published_date,
  }));
}

/* ---------------- Brave  https://api-dashboard.search.brave.com ---------------- */
async function brave(apiKey: string, spec: QuerySpec): Promise<SearchItem[]> {
  const url = `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(spec.q)}&count=5&freshness=${spec.news ? "pd" : "pw"}`;
  const res = await fetchWithTimeout(url, { headers: { Accept: "application/json", "X-Subscription-Token": apiKey } }, 15_000);
  if (res.status === 429) throw new Error("Brave Search 利用上限（HTTP 429）");
  if (res.status === 401 || res.status === 403) throw new Error("Brave Search のAPIキーが無効です（SEARCH_API_KEY を確認）");
  if (!res.ok) throw new Error(`Brave HTTP ${res.status}`);
  const json = (await res.json()) as { web?: { results?: { title?: string; url?: string; description?: string; extra_snippets?: string[]; page_age?: string }[] } };
  return (json.web?.results ?? []).map((r) => ({
    query: spec.q,
    title: r.title ?? "",
    url: r.url ?? "",
    snippet: clip([r.description ?? "", ...(r.extra_snippets ?? [])].join(" ").replace(/<[^>]+>/g, "")),
    published: r.page_age,
  }));
}

export async function searchMarketInfo(provider: SearchProviderName, apiKey: string, tradeDate: string): Promise<SearchResult> {
  if (provider === "none") {
    return { items: [], warnings: ["ニュース検索は無効（SEARCH_PROVIDER=none）。経済指標は「要確認」として扱われます。"] };
  }
  if (!apiKey) {
    return { items: [], warnings: ["SEARCH_API_KEY が未設定のため、ニュース・指標検索をスキップしました。経済指標は「要確認」です。"] };
  }
  const run = provider === "brave" ? brave : tavily;
  const settled = await Promise.allSettled(buildQueries(tradeDate).map((q) => run(apiKey, q)));
  const items: SearchItem[] = [];
  const warnings: string[] = [];
  const seen = new Set<string>();
  settled.forEach((s) => {
    if (s.status === "fulfilled") {
      s.value.forEach((it) => {
        if (it.url && !seen.has(it.url)) {
          seen.add(it.url);
          items.push(it);
        }
      });
    } else {
      const msg = s.reason instanceof Error ? s.reason.message : String(s.reason);
      if (!warnings.includes(msg)) warnings.push(`検索の一部に失敗：${msg}`);
    }
  });
  if (!items.length) warnings.push("ニュース・指標の検索結果が0件でした。経済指標は「要確認」です。");
  return { items, warnings };
}
