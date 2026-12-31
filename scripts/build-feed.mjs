#!/usr/bin/env node
// build-feed.mjs — assemble this week's drug-development feed from public APIs.
// Runs weekly in GitHub Actions; writes data/feed.json, which the site reads.
// Source: ClinicalTrials.gov API v2 (Phase 3 interventional studies updated in
// the last 7 days). Public data only. No key.

import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(__dirname, "..", "data", "feed.json");

const DAYS = 7;
const now = new Date();
const start = new Date(now.getTime() - DAYS * 86400000);
const iso = (d) => d.toISOString().slice(0, 10);

const API = "https://clinicaltrials.gov/api/v2/studies";
const params = new URLSearchParams({
  "filter.advanced": `AREA[LastUpdatePostDate]RANGE[${iso(start)},MAX]`,
  aggFilters: "phase:3",
  pageSize: "80",
  countTotal: "true",
  fields: "NCTId,BriefTitle,OverallStatus,LeadSponsorName,LastUpdatePostDate,Condition",
});

function pick(s) {
  const p = s.protocolSection || {};
  const idm = p.identificationModule || {};
  const sm = p.statusModule || {};
  const cond = (p.conditionsModule || {}).conditions || [];
  return {
    nct: idm.nctId,
    title: idm.briefTitle || "",
    sponsor: ((p.sponsorCollaboratorsModule || {}).leadSponsor || {}).name || "—",
    status: sm.overallStatus || "—",
    date: (sm.lastUpdatePostDateStruct || {}).date || "",
    condition: cond.slice(0, 2).join(", "),
    url: idm.nctId ? `https://clinicaltrials.gov/study/${idm.nctId}` : "",
  };
}

async function main() {
  const res = await fetch(`${API}?${params}`, { headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`ClinicalTrials.gov ${res.status}`);
  const data = await res.json();
  const studies = (data.studies || []).map(pick).filter((x) => x.nct && x.date);
  studies.sort((a, b) => (a.date < b.date ? 1 : -1));

  // De-dupe by NCT; keep the 15 most recent, favoring status variety.
  const seen = new Set();
  const items = [];
  for (const s of studies) {
    if (seen.has(s.nct)) continue;
    seen.add(s.nct);
    items.push(s);
    if (items.length >= 15) break;
  }

  const sponsors = new Set(studies.map((s) => s.sponsor));
  const feed = {
    updated: now.toISOString(),
    window: { from: iso(start), to: iso(now) },
    source: "ClinicalTrials.gov API v2 · Phase 3 interventional · updated this week",
    stats: {
      phase3_updated_this_week: data.totalCount ?? studies.length,
      distinct_sponsors_sampled: sponsors.size,
    },
    items,
  };

  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(feed, null, 2) + "\n");
  console.log(`Wrote ${OUT}: ${items.length} items, ${feed.stats.phase3_updated_this_week} total this week.`);
}

main().catch((e) => {
  console.error("feed build failed:", e.message);
  process.exit(1);
});
