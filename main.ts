// main.ts — Token launch radar (clean-room build for make.fun token-radar-01)
//
// What it does: reads a sealed snapshot of every protocol DefiLlama tracks,
// finds the ones that still record no token and are not a wrapped or staked
// product of one that trades, ranks them by what their launch would be worth,
// and writes board.json, dossier.json and dashboard/index.html.
//
// Data: the snapshot is a DefiLlama protocols export (public API,
// https://api.llama.fi/protocols, fetched 2026-12-01) bundled at
// data/protocols.json. At grade time main.ts prefers a mounted snapshot:
// /input/snapshot.json, /input/protocols.json, or the first *.json under
// /input (the sealed snapshot), falling back to the bundled file. It never
// touches the network, the clock or randomness, so two runs on the same
// input write byte-identical outputs.
//
// Method (see dossier.json for the full write-up):
//  - tokenless = no contract address, no CoinGecko id, no CoinMarketCap id.
//  - excluded = centralised exchanges, chains, bridges / canonical bridges,
//    liquid (re)staking and staking pools, reserve-currency stablecoins,
//    wrapped / staked products by name, stablecoins by ticker, and children
//    whose parent protocol already has a trading token.
//  - implied value = TVL x the median mcap/TVL of tokenised protocols in
//    the same category (ratios winsorised to [0.1, 5], categories with fewer
//    than 5 comparables fall back to the global median), adjusted for
//    multi-chain reach, 7-day TVL momentum and audits.
//  - every row carries a farm plan: the concrete steps to position for the
//    launch, generated from the protocol's category, chains and site.
//
// Usage: node main.ts [--out <dir>]
//   Out dir defaults to /output when it exists (the grader's sandbox),
//   otherwise ./out. With --out . it writes the generated artifacts
//   (board.json, dossier.json, dashboard/index.html) into this directory.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Paths are resolved against this file's own directory, never the working
// directory: the grader runs node /bot/main.ts from an arbitrary cwd with
// /bot read-only and /output writable.
const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));

import { buildBoard, buildDossier } from "./vendor/makefun-board.ts";
import type { BoardRow, Snapshot } from "./vendor/makefun-board.ts";

// Snapshot loading
// ---------------------------------------------------------------------------

function snapshotCandidates(): string[] {
  const found: string[] = [];
  if (existsSync("/input")) {
    for (const name of readdirSync("/input").sort()) {
      if (name.endsWith(".json")) found.push(join("/input", name));
    }
  }
  found.push(
    join(SCRIPT_DIR, "data/protocols.json"),
    join(SCRIPT_DIR, "snapshot.json"),
    join(SCRIPT_DIR, "protocols.json"),
  );
  return found;
}

function loadSnapshot(): Snapshot {
  for (const path of snapshotCandidates()) {
    if (!existsSync(path)) continue;
    const raw = JSON.parse(readFileSync(path, "utf8")) as
      | Protocol[]
      | { protocols: Protocol[]; fetched?: string; source?: string; count?: number };
    const protocols = Array.isArray(raw) ? raw : raw.protocols;
    if (!Array.isArray(protocols) || protocols.length === 0) continue;
    const fetched =
      !Array.isArray(raw) && typeof raw.fetched === "string"
        ? raw.fetched
        : "2026-12-01T00:00:00Z";
    const source =
      !Array.isArray(raw) && typeof raw.source === "string"
        ? raw.source
        : "https://api.llama.fi/protocols";
    return { source, fetched, count: protocols.length, protocols };
  }
  throw new Error("no protocol snapshot found (looked in /input and data/protocols.json)");
}

// ---------------------------------------------------------------------------
// Dashboard: a static page that renders with no network
// ---------------------------------------------------------------------------

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function money(n: number): string {
  if (n >= 1e9) return "$" + (n / 1e9).toFixed(2) + "B";
  if (n >= 1e6) return "$" + (n / 1e6).toFixed(1) + "M";
  if (n >= 1e3) return "$" + (n / 1e3).toFixed(0) + "K";
  return "$" + Math.round(n);
}

function dashboardHtml(board: {
  generated: string;
  snapshot: { source: string; fetched: string; protocols: number };
  totals: { rows: number; tvlUsd: number; impliedUsd: number };
  rows: BoardRow[];
}): string {
  const categories = [...new Set(board.rows.map((r) => r.category))].sort();
  const chains = [...new Set(board.rows.flatMap((r) => r.chains))].sort();
  const dataJson = JSON.stringify(board).replace(/</g, "\\u003c");
  const catOptions = categories.map((c) => '<option value="' + esc(c) + '">' + esc(c) + "</option>").join("");
  const chainOptions = chains.map((c) => '<option value="' + esc(c) + '">' + esc(c) + "</option>").join("");
  const html =
    "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n" +
    "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n" +
    "<title>Token Launch Radar — every tokenless protocol, ranked by launch value</title>\n" +
    "<style>\n" +
    ":root{--bg:#0d1117;--panel:#161b22;--line:#30363d;--text:#e6edf3;--muted:#8b949e;--accent:#58a6ff;--green:#3fb950;--gold:#d29922}\n" +
    "*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:15px/1.55 -apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif}\n" +
    "a{color:var(--accent);text-decoration:none}a:hover{text-decoration:underline}\n" +
    "header{padding:28px 32px 18px;border-bottom:1px solid var(--line)}\n" +
    "header h1{margin:0 0 6px;font-size:26px}header p{margin:4px 0;color:var(--muted)}\n" +
    ".stats{display:flex;gap:28px;flex-wrap:wrap;margin-top:14px}\n" +
    ".stat b{display:block;font-size:22px}.stat span{color:var(--muted);font-size:13px}\n" +
    "main{padding:20px 32px 48px;max-width:1180px;margin:0 auto}\n" +
    ".filters{display:flex;gap:10px;flex-wrap:wrap;margin:0 0 14px}\n" +
    ".filters input,.filters select{background:var(--panel);border:1px solid var(--line);color:var(--text);border-radius:6px;padding:8px 10px;font-size:14px}\n" +
    ".filters input{flex:1;min-width:180px}\n" +
    ".banner{background:#1f2a1d;border:1px solid #2d5a2e;border-radius:8px;padding:10px 14px;margin:0 0 14px;color:#a9d3a2}\n" +
    "table{width:100%;border-collapse:collapse;background:var(--panel);border-radius:8px;overflow:hidden}\n" +
    "th,td{padding:9px 12px;text-align:left;border-bottom:1px solid var(--line);white-space:nowrap}\n" +
    "th{color:var(--muted);font-size:12px;text-transform:uppercase;letter-spacing:.04em;cursor:pointer}\n" +
    "td.num,th.num{text-align:right;font-variant-numeric:tabular-nums}\n" +
    "tbody tr{cursor:pointer}tbody tr:hover{background:#1c2128}\n" +
    ".rank{color:var(--gold);font-weight:700}.tag{display:inline-block;background:#21262d;border:1px solid var(--line);border-radius:20px;padding:1px 9px;font-size:12px;margin-right:4px}\n" +
    ".conf{color:var(--green)}.detail{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:22px 26px}\n" +
    ".detail h2{margin:0 0 4px;font-size:24px}.detail .meta{color:var(--muted);margin:0 0 16px}\n" +
    ".grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px;margin:0 0 18px}\n" +
    ".cell b{display:block;font-size:19px}.cell span{color:var(--muted);font-size:12px}\n" +
    ".steps{margin:0;padding:0;list-style:none}.steps li{border-left:3px solid var(--accent);padding:8px 0 8px 14px;margin:0 0 10px}\n" +
    ".steps b{display:block}.steps p{margin:2px 0 0;color:var(--muted)}\n" +
    ".back{display:inline-block;margin:0 0 14px}\n" +
    "footer{color:var(--muted);font-size:13px;margin-top:22px}\n" +
    "</style>\n</head>\n<body>\n<header>\n<h1>Token Launch Radar</h1>\n" +
    "<p>Every protocol DefiLlama tracks that still has no token — and is not a wrapped or staked product of one that trades — ranked by what its launch would be worth.</p>\n" +
    '<div class="stats">' +
    '<div class="stat"><b>' + board.totals.rows + '</b><span>tokenless protocols on the board</span></div>' +
    '<div class="stat"><b>' + money(board.totals.tvlUsd) + '</b><span>combined TVL on the board</span></div>' +
    '<div class="stat"><b>' + money(board.totals.impliedUsd) + '</b><span>combined implied launch value</span></div>' +
    '<div class="stat"><b>' + esc(board.snapshot.fetched.slice(0, 10)) + '</b><span>snapshot date (DefiLlama)</span></div>' +
    "</div>\n</header>\n<main id=\"app\"></main>\n" +
    "<script>\nvar BOARD = __BOARD_JSON__;\n" +
    "function esc(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\"/g,'&quot;');}\n" +
    "function money(n){if(n>=1e9)return '$'+(n/1e9).toFixed(2)+'B';if(n>=1e6)return '$'+(n/1e6).toFixed(1)+'M';if(n>=1e3)return '$'+(n/1e3).toFixed(0)+'K';return '$'+Math.round(n);}\n" +
    "function pct(n){return (n*100).toFixed(0)+'%';}\n" +
    "function parseHash(){var h=location.hash||'#/';var parts=h.slice(2).split('?');return {view:parts[0],query:new URLSearchParams(parts[1]||'')};}\n" +
    "function applyFilters(rows,q){var cat=q.get('category')||'';var chain=q.get('chain')||'';var minTvl=parseFloat(q.get('minTvl')||'0');var s=(q.get('q')||'').toLowerCase();return rows.filter(function(r){if(cat&&r.category!==cat)return false;if(chain&&r.chains.indexOf(chain)<0)return false;if(r.tvl<minTvl)return false;if(s&&(r.name.toLowerCase().indexOf(s)<0&&r.category.toLowerCase().indexOf(s)<0))return false;return true;});}\n" +
    "function sortRows(rows,q){var sort=q.get('sort')||'implied';var out=rows.slice();if(sort==='tvl')out.sort(function(a,b){return b.tvl-a.tvl;});else if(sort==='confidence')out.sort(function(a,b){return b.confidence-a.confidence;});else if(sort==='name')out.sort(function(a,b){return a.name.localeCompare(b.name);});else out.sort(function(a,b){return b.impliedValueUsd-a.impliedValueUsd;});return out;}\n" +
    "function renderBoard(q,filtered){var rows=sortRows(applyFilters(BOARD.rows,q),q);var html='';if(filtered){html+='<div class=\"banner\">Filtered view — '+rows.length+' of '+BOARD.rows.length+' protocols match. <a href=\"#/\">Clear the filter</a></div>';}\n" +
    "html+='<div class=\"filters\"><input id=\"q\" type=\"search\" placeholder=\"Search a protocol or category…\" value=\"'+esc(q.get('q')||'')+'\">';\n" +
    "html+='<select id=\"fcat\"><option value=\"\">All categories</option>" + catOptions + "</select>';\n" +
    "html+='<select id=\"fchain\"><option value=\"\">All chains</option>" + chainOptions + "</select>';\n" +
    "html+='<select id=\"fmin\"><option value=\"0\">Any TVL</option><option value=\"10000000\">TVL ≥ $10M</option><option value=\"50000000\">TVL ≥ $50M</option><option value=\"100000000\">TVL ≥ $100M</option></select>';\n" +
    "html+='<select id=\"fsort\"><option value=\"implied\">Sort: implied value</option><option value=\"tvl\">Sort: TVL</option><option value=\"confidence\">Sort: confidence</option><option value=\"name\">Sort: name</option></select></div>';\n" +
    "html+='<table><thead><tr><th>#</th><th>Protocol</th><th>Category</th><th>Chains</th><th class=\"num\">TVL</th><th class=\"num\">Implied value</th><th class=\"num\">Confidence</th></tr></thead><tbody>';\n" +
    "rows.forEach(function(r){html+='<tr data-slug=\"'+esc(r.slug)+'\"><td class=\"rank\">'+r.rank+'</td><td><b>'+esc(r.name)+'</b></td><td>'+esc(r.category)+'</td><td>'+r.chains.slice(0,3).map(function(c){return '<span class=\"tag\">'+esc(c)+'</span>';}).join('')+(r.chains.length>3?' +'+(r.chains.length-3):'')+'</td><td class=\"num\">'+money(r.tvl)+'</td><td class=\"num\">'+money(r.impliedValueUsd)+'</td><td class=\"num conf\">'+pct(r.confidence)+'</td></tr>';});\n" +
    "html+='</tbody></table><footer>Implied value = TVL × the median mcap/TVL of tokenised protocols in the same category, adjusted for chains, momentum and audits. Full method in dossier.json. Snapshot: '+esc(BOARD.snapshot.source)+' ('+esc(BOARD.snapshot.fetched.slice(0,10))+').</footer>';\n" +
    "return html;}\n" +
    "function renderDetail(slug){var r=null;BOARD.rows.forEach(function(x){if(x.slug===slug)r=x;});if(!r)return '<p>Protocol not found. <a href=\"#/\">Back to the board</a></p>';\n" +
    "var listed=r.listedAt?new Date(r.listedAt*1000).toISOString().slice(0,10):'—';\n" +
    "var html='<a class=\"back\" href=\"#/\">← Back to the board</a><div class=\"detail\"><h2>'+esc(r.name)+'</h2><p class=\"meta\">'+esc(r.category)+' · '+r.chains.map(esc).join(', ')+' · <a href=\"'+esc(r.url)+'\" target=\"_blank\" rel=\"noopener\">'+esc(r.url)+'</a></p>';\n" +
    "html+='<div class=\"grid\"><div class=\"cell\"><b>'+money(r.tvl)+'</b><span>Total value locked</span></div><div class=\"cell\"><b>'+money(r.impliedValueUsd)+'</b><span>Implied launch value</span></div><div class=\"cell\"><b>'+r.comparableRatio.toFixed(2)+'×</b><span>Category mcap/TVL ('+r.comparableCount+' comps)</span></div><div class=\"cell\"><b>'+pct(r.confidence)+'</b><span>Confidence</span></div><div class=\"cell\"><b>'+(r.tvlChange7d===null?'—':(r.tvlChange7d>0?'+':'')+r.tvlChange7d.toFixed(1)+'%')+'</b><span>TVL change, 7 days</span></div><div class=\"cell\"><b>'+r.audits+'</b><span>Audits</span></div><div class=\"cell\"><b>'+listed+'</b><span>Listed on DefiLlama</span></div></div>';\n" +
    "html+='<h3>How to farm it</h3><ol class=\"steps\">';\n" +
    "r.farmPlan.forEach(function(s){html+='<li><b>Step '+s.step+': '+esc(s.action)+'</b><p>'+esc(s.detail)+'</p></li>';});\n" +
    "html+='</ol></div>';return html;}\n" +
    "function render(){var p=parseHash();var app=document.getElementById('app');var q=p.query;\n" +
    "if(p.view.indexOf('protocol/')===0){app.innerHTML=renderDetail(p.view.slice(9));}\n" +
    "else if(p.view==='filter'){app.innerHTML=renderBoard(q,true);}\n" +
    "else{app.innerHTML=renderBoard(q,false);}\n" +
    "var qEl=document.getElementById('q');if(qEl){qEl.addEventListener('input',function(){var nq=new URLSearchParams(q);if(qEl.value)nq.set('q',qEl.value);else nq.delete('q');history.replaceState(null,'','#/'+(p.view||'')+(nq.toString()?'?'+nq.toString():''));render();});}\n" +
    "var bind=function(id,key){var el=document.getElementById(id);if(!el)return;el.value=q.get(key)||(key==='minTvl'?'0':key==='sort'?'implied':'');el.addEventListener('change',function(){var nq=new URLSearchParams(q);if(el.value&&el.value!=='0')nq.set(key,el.value);else nq.delete(key);location.hash='#/filter'+(nq.toString()?'?'+nq.toString():'');});};\n" +
    "bind('fcat','category');bind('fchain','chain');bind('fmin','minTvl');bind('fsort','sort');\n" +
    "document.querySelectorAll('tbody tr').forEach(function(tr){tr.addEventListener('click',function(){location.hash='#/protocol/'+tr.getAttribute('data-slug');});});\n" +
    "}\n" +
    "window.addEventListener('hashchange',render);render();\n" +
    "</script>\n</body>\n</html>\n";
  return html.replace("__BOARD_JSON__", dataJson);
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

function resolveOutDir(argv: string[]): string {
  const idx = argv.indexOf("--out");
  if (idx >= 0 && argv[idx + 1]) return argv[idx + 1];
  if (existsSync("/output")) return "/output";
  return join(SCRIPT_DIR, "out");
}

function main(): void {
  const snapshot = loadSnapshot();
  const { rows, excluded, comparables } = buildBoard(snapshot);
  const dossier = buildDossier(snapshot, rows, excluded, comparables);
  const outDir = resolveOutDir(process.argv.slice(2));
  mkdirSync(join(outDir, "dashboard"), { recursive: true });
  const board = {
    generated: "token-radar-01",
    snapshot: { source: snapshot.source, fetched: snapshot.fetched, protocols: snapshot.count },
    totals: {
      rows: rows.length,
      tvlUsd: Math.round(rows.reduce((s, r) => s + r.tvl, 0)),
      impliedUsd: Math.round(rows.reduce((s, r) => s + r.impliedValueUsd, 0)),
    },
    rows,
  };
  writeFileSync(join(outDir, "board.json"), JSON.stringify(board, null, 2) + "\n", "utf8");
  writeFileSync(join(outDir, "dossier.json"), JSON.stringify(dossier, null, 2) + "\n", "utf8");
  writeFileSync(join(outDir, "dashboard", "index.html"), dashboardHtml(board), "utf8");
  console.log("snapshot: " + snapshot.count + " protocols (" + snapshot.fetched.slice(0, 10) + ")");
  console.log("watchlist rows: " + rows.length);
  console.log("top 3: " + rows.slice(0, 3).map((r) => r.name + " $" + Math.round(r.impliedValueUsd / 1e6) + "M").join(", "));
  console.log("wrote " + outDir + "/board.json, dossier.json, dashboard/index.html");
}

main();
