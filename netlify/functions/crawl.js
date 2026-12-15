/* Callora website import — Netlify Function.
   Fetches a public web page server-side (browsers cannot fetch other sites
   directly because of CORS), extracts readable text, follows up to 9
   same-domain links, and returns JSON: { pages: [{ url, title, text }] }.
   Safety: http/https only, localhost and private-IP hosts blocked,
   timeouts and size caps on every fetch, scripts/styles stripped. */
"use strict";

const MAX_PAGES = 10; // the page asked for + up to 9 same-domain links
const FETCH_TIMEOUT_MS = 8000;
const MAX_BYTES = 1500000; // 1.5 MB per page
const MAX_TEXT_CHARS = 20000;

function isBlockedHost(hostname) {
  const host = String(hostname || "").toLowerCase().replace(/\.$/, "");
  if (!host) return true;
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) return true;
  if (host === "::1" || host === "0.0.0.0" || host.startsWith("fe80:") || host.startsWith("fc") && host.includes(":")) return true;
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (m) {
    const a = Number(m[1]), b = Number(m[2]);
    if (a === 10 || a === 127 || a === 0) return true;               // private / loopback
    if (a === 172 && b >= 16 && b <= 31) return true;                // private
    if (a === 192 && b === 168) return true;                         // private
    if (a === 169 && b === 254) return true;                         // link-local / cloud metadata
    if (a >= 224) return true;                                       // multicast / reserved
  }
  return false;
}

function parsePublicUrl(raw) {
  let url;
  try { url = new URL(raw); } catch (e) { return null; }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (isBlockedHost(url.hostname)) return null;
  url.hash = "";
  return url;
}

function decodeEntities(s) {
  return s
    .replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, function (_, n) { return String.fromCharCode(Number(n)); });
}

function extractTitle(html) {
  const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return m ? decodeEntities(m[1].replace(/\s+/g, " ").trim()).slice(0, 160) : "";
}

/* Strip markup down to readable text. Block elements become paragraph breaks
   so the client can chunk the text for retrieval. */
function extractText(html) {
  let s = String(html || "");
  s = s.replace(/<!--[\s\S]*?-->/g, " ");
  s = s.replace(/<(script|style|noscript|svg|iframe|form|nav|header|footer|aside)[\s\S]*?<\/\1>/gi, " ");
  s = s.replace(/<(br|hr)\s*\/?>/gi, "\n");
  s = s.replace(/<\/(p|div|section|article|li|h[1-6]|tr|blockquote)>/gi, "\n\n");
  s = s.replace(/<[^>]+>/g, " ");
  s = decodeEntities(s);
  s = s.split("\n").map(function (line) { return line.replace(/[ \t]+/g, " ").trim(); })
    .filter(function (line, i, arr) { return line || (arr[i - 1] && arr[i + 1]); })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return s.slice(0, MAX_TEXT_CHARS);
}

function extractLinks(html, baseUrl) {
  const links = [];
  const seen = new Set();
  const re = /<a\s[^>]*href\s*=\s*["']([^"']+)["']/gi;
  let m;
  while ((m = re.exec(html)) !== null && links.length < MAX_PAGES - 1) {
    let u;
    try { u = new URL(m[1], baseUrl); } catch (e) { continue; }
    if (u.protocol !== "http:" && u.protocol !== "https:") continue;
    if (u.hostname !== baseUrl.hostname) continue;              // same domain only
    if (/\.(png|jpe?g|gif|svg|webp|pdf|zip|css|js|ico|mp4|woff2?)$/i.test(u.pathname)) continue;
    u.hash = "";
    const key = u.toString();
    if (key === baseUrl.toString() || seen.has(key)) continue;
    seen.add(key);
    links.push(u);
  }
  return links;
}

async function fetchPage(url) {
  const controller = new AbortController();
  const timer = setTimeout(function () { controller.abort(); }, FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url.toString(), {
      signal: controller.signal,
      redirect: "follow",
      headers: { "user-agent": "CalloraBot/1.0 (+website import for support knowledge base)" }
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    // Re-check the final host after redirects so a public URL cannot bounce
    // the fetcher onto a private address.
    const finalUrl = parsePublicUrl(res.url || url.toString());
    if (!finalUrl) throw new Error("redirected to a blocked address");
    const type = (res.headers.get("content-type") || "").toLowerCase();
    if (type && type.indexOf("text/html") === -1 && type.indexOf("text/plain") === -1 &&
        type.indexOf("application/xhtml") === -1) {
      throw new Error("not a web page (" + type.split(";")[0] + ")");
    }
    const buf = await res.arrayBuffer();
    if (buf.byteLength > MAX_BYTES) throw new Error("page too large");
    return { url: finalUrl, html: Buffer.from(buf).toString("utf8") };
  } finally {
    clearTimeout(timer);
  }
}

async function crawl(rawUrl) {
  const start = parsePublicUrl(rawUrl);
  if (!start) {
    const err = new Error("Please give a public http(s) website link.");
    err.statusCode = 400;
    throw err;
  }
  const first = await fetchPage(start);
  const pages = [{
    url: first.url.toString(),
    title: extractTitle(first.html) || first.url.hostname,
    text: extractText(first.html)
  }];
  const links = extractLinks(first.html, first.url);
  const results = await Promise.allSettled(links.map(function (u) { return fetchPage(u); }));
  results.forEach(function (r) {
    if (r.status !== "fulfilled") return;
    const text = extractText(r.value.html);
    if (text.length < 80) return;
    pages.push({
      url: r.value.url.toString(),
      title: extractTitle(r.value.html) || r.value.url.hostname,
      text: text
    });
  });
  return pages.filter(function (p) { return p.text.length >= 40; });
}

exports.handler = async function (event) {
  const raw = event && event.queryStringParameters && event.queryStringParameters.url;
  if (!raw) {
    return json(400, { error: "Missing ?url= parameter." });
  }
  try {
    const pages = await crawl(raw);
    if (!pages.length) return json(422, { error: "No readable text found on that page." });
    return json(200, { pages: pages });
  } catch (e) {
    return json(e.statusCode || 502, { error: "Could not fetch that website: " + e.message });
  }
};

function json(statusCode, body) {
  return {
    statusCode: statusCode,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  };
}

/* Exported for the local Node test harness. */
exports._test = { isBlockedHost, parsePublicUrl, extractText, extractTitle, extractLinks, crawl };
