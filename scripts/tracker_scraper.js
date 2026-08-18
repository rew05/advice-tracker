// This function is injected via chrome.scripting.executeScript({ func: scrapeTrackerPage }),
// which serializes the function body and runs it inside the tracker.gg tab. Everything it
// needs must come through its own arguments — it cannot close over anything from
// background.js, so all helpers are declared inside it rather than imported.
export function scrapeTrackerPage(pattern, selectors, riotId) {
  const {
    mapNames,
    agentNames,
    statLabelPatterns,
    resultPattern,
    scoreLinePattern,
    kdaTripletPattern,
    percentPattern,
    matchCountPattern,
    topMapsWidget,
    matchDetail,
    matchesList,
  } = selectors;

  function normalizeText(s) {
    return (s || "").replace(/\s+/g, " ").trim();
  }

  function toRegex(source) {
    return new RegExp(source, "i");
  }

  // Strips descendants matching excludeSelector (e.g. a rank/placement chip nested inside
  // a map-name span) before reading textContent, so their text doesn't bleed into the value.
  function textExcluding(el, excludeSelector) {
    const clone = el.cloneNode(true);
    clone.querySelectorAll(excludeSelector).forEach((n) => n.remove());
    return normalizeText(clone.textContent);
  }

  function collectLeaves(root) {
    const leaves = [];
    for (const el of root.querySelectorAll("*")) {
      if (el.children.length === 0 && normalizeText(el.textContent)) {
        leaves.push(el);
      }
    }
    return leaves;
  }

  function findExactTextElements(root, values) {
    const lowerSet = new Set(values.map((v) => v.toLowerCase()));
    return collectLeaves(root).filter((el) => lowerSet.has(normalizeText(el.textContent).toLowerCase()));
  }

  function findValueForLabel(root, patternSources) {
    const regexes = (patternSources || []).map(toRegex);
    if (!regexes.length) return null;
    for (const el of collectLeaves(root)) {
      const text = normalizeText(el.textContent);
      if (!regexes.some((r) => r.test(text))) continue;
      const candidates = [];
      if (el.nextElementSibling) candidates.push(el.nextElementSibling);
      if (el.parentElement) {
        if (el.parentElement.nextElementSibling) candidates.push(el.parentElement.nextElementSibling);
        for (const sib of el.parentElement.children) {
          if (sib !== el) candidates.push(sib);
        }
      }
      for (const c of candidates) {
        const v = normalizeText(c.textContent);
        if (v && !regexes.some((r) => r.test(v))) return v;
      }
    }
    return null;
  }

  function findAgentNamesIn(root) {
    const found = new Set();
    root.querySelectorAll("img[alt]").forEach((img) => {
      const alt = normalizeText(img.alt);
      if (agentNames.includes(alt)) found.add(alt);
    });
    if (found.size === 0) {
      findExactTextElements(root, agentNames).forEach((el) => found.add(normalizeText(el.textContent)));
    }
    return Array.from(found);
  }

  // Walk up from a map-name leaf until an ancestor also contains a result/KDA/percent
  // signal, treating that ancestor as the boundary of one match or map-stats row. Used only
  // by the generic fallback scrapers below, for pages that don't match a confirmed layout.
  function findRowContainer(mapEl) {
    let node = mapEl;
    for (let i = 0; i < 8 && node.parentElement; i++) {
      node = node.parentElement;
      const text = normalizeText(node.textContent);
      if (
        toRegex(resultPattern).test(text) ||
        toRegex(kdaTripletPattern).test(text) ||
        toRegex(percentPattern).test(text)
      ) {
        return node;
      }
    }
    return mapEl.parentElement || mapEl;
  }

  // ---- Pattern 1: individual match detail page (tracker.gg/valorant/match/{id}) ----

  function parseTeamBlock(teamEl) {
    const headerItems = Array.from(teamEl.querySelectorAll(matchDetail.headerItems));
    const columnLabels = headerItems.map((item, idx) => {
      if (idx === 0) return "__name__";
      const labelEl = item.querySelector(matchDetail.headerLabel);
      return labelEl ? normalizeText(labelEl.textContent) : `col_${idx}`;
    });
    const teamNameEl = headerItems[0] && headerItems[0].querySelector(matchDetail.teamNameFirstSpan);
    const teamName = teamNameEl ? normalizeText(teamNameEl.textContent) : null;

    const rows = Array.from(teamEl.querySelectorAll(matchDetail.playerRows)).map((rowEl) => {
      const columnItems = Array.from(rowEl.querySelectorAll(matchDetail.playerColumnItems));
      const nameBlock = columnItems[0];
      const usernameEl = nameBlock && nameBlock.querySelector(matchDetail.playerUsername);
      const discEl = nameBlock && nameBlock.querySelector(matchDetail.playerDiscriminator);
      const agentImg = nameBlock && nameBlock.querySelector(matchDetail.playerAgentImg);
      const playerRiotId = usernameEl
        ? `${normalizeText(usernameEl.textContent)}${discEl ? normalizeText(discEl.textContent) : ""}`
        : null;

      const stats = {};
      columnItems.forEach((col, idx) => {
        if (idx === 0) return;
        const valueEl = col.querySelector(matchDetail.columnValue);
        stats[columnLabels[idx]] = valueEl ? normalizeText(valueEl.textContent) : null;
      });

      return {
        riotId: playerRiotId,
        agent: agentImg ? normalizeText(agentImg.alt) : null,
        stats,
      };
    });

    return { teamName, rows };
  }

  function scrapeMatchDetailPage() {
    const teamEls = Array.from(document.querySelectorAll(matchDetail.teamContainers));
    if (!teamEls.length) return null;

    if (!riotId) {
      return {
        error: "RIOT_ID_NOT_SET",
        stage: "pattern_1",
        detail: "ポップアップでRiot IDを設定すると、スコアボード内の自分の行を特定できます。",
      };
    }

    const mapEl = document.querySelector(matchDetail.mapName);
    const map = mapEl ? normalizeText(mapEl.textContent) : null;

    const teamScores = Array.from(document.querySelectorAll(matchDetail.teamScoreBlocks)).map((block) => {
      const labelEl = block.querySelector(matchDetail.teamScoreLabel);
      const valueEl = block.querySelector(matchDetail.teamScoreValue);
      const scoreText = valueEl ? normalizeText(valueEl.textContent) : "";
      return {
        label: labelEl ? normalizeText(labelEl.textContent) : null,
        score: /^\d+$/.test(scoreText) ? Number(scoreText) : null,
      };
    });

    const teams = teamEls.map(parseTeamBlock);
    const normalizedSelf = riotId.replace(/\s+/g, "").toLowerCase();

    let selfEntry = null;
    let selfTeam = null;
    for (const team of teams) {
      const hit = team.rows.find(
        (r) => r.riotId && r.riotId.replace(/\s+/g, "").toLowerCase() === normalizedSelf
      );
      if (hit) {
        selfEntry = hit;
        selfTeam = team;
        break;
      }
    }

    if (!selfEntry) {
      return {
        error: "SELF_PLAYER_NOT_FOUND",
        stage: "pattern_1",
        detail: "設定されたRiot IDがこの試合の参加者と一致しませんでした。",
      };
    }

    const opponentTeam = teams.find((t) => t !== selfTeam) || null;
    const myScore = teamScores.find((s) => s.label && selfTeam.teamName && s.label.includes(selfTeam.teamName));
    const otherScore = teamScores.find((s) => s !== myScore) || null;

    let resultLabel = null;
    if (myScore && otherScore && myScore.score != null && otherScore.score != null) {
      if (myScore.score > otherScore.score) resultLabel = "Victory";
      else if (myScore.score < otherScore.score) resultLabel = "Defeat";
      else resultLabel = "Draw";
    }

    const stats = selfEntry.stats;
    const kdaAvailable = stats["K"] != null && stats["D"] != null && stats["A"] != null;

    return {
      match_info: {
        map,
        agent: selfEntry.agent,
        result:
          resultLabel && myScore && otherScore
            ? `${resultLabel} (${myScore.score}-${otherScore.score})`
            : resultLabel,
        score: stats["ACS"] || null,
        kda: kdaAvailable ? `${stats["K"]}/${stats["D"]}/${stats["A"]}` : null,
        kd_ratio: stats["K/D"] ? Number(stats["K/D"]) : null,
        adr: stats["ADR"] || null,
        hs_percent: stats["HS%"] || null,
        first_bloods: stats["FK"] || null,
        first_deaths: stats["FD"] || null,
        econ_rating: null,
      },
      team_composition: {
        allies: selfTeam.rows.map((r) => r.agent).filter(Boolean),
        opponents: opponentTeam ? opponentTeam.rows.map((r) => r.agent).filter(Boolean) : [],
      },
    };
  }

  function genericScrapePattern1() {
    const mapEl = findExactTextElements(document.body, mapNames)[0];
    if (!mapEl) return { error: "SELECTOR_NOT_FOUND", stage: "pattern_1", detail: "map name not found on page" };

    const row = findRowContainer(mapEl);
    const rowText = normalizeText(row.textContent);
    const resultMatch = rowText.match(toRegex(resultPattern));
    const scoreMatch = rowText.match(toRegex(scoreLinePattern));
    const kdaMatch = rowText.match(toRegex(kdaTripletPattern));
    const agents = findAgentNamesIn(row);
    const kills = kdaMatch ? Number(kdaMatch[1]) : null;
    const deaths = kdaMatch ? Number(kdaMatch[2]) : null;

    return {
      match_info: {
        map: normalizeText(mapEl.textContent),
        agent: agents[0] || null,
        result: resultMatch
          ? `${resultMatch[1]}${scoreMatch ? ` (${scoreMatch[1]}-${scoreMatch[2]})` : ""}`
          : null,
        score: findValueForLabel(row, statLabelPatterns.score),
        kda: kdaMatch ? `${kdaMatch[1]}/${kdaMatch[2]}/${kdaMatch[3]}` : null,
        kd_ratio: kills != null && deaths ? Number((kills / deaths).toFixed(2)) : null,
        adr: findValueForLabel(row, statLabelPatterns.adr),
        hs_percent: findValueForLabel(row, statLabelPatterns.hsPercent),
        first_bloods: findValueForLabel(row, statLabelPatterns.firstBloods),
        first_deaths: findValueForLabel(row, statLabelPatterns.firstDeaths),
        econ_rating: findValueForLabel(row, statLabelPatterns.econRating),
      },
      team_composition: {
        detected_agents: agents,
      },
    };
  }

  function scrapePattern1() {
    const specific = scrapeMatchDetailPage();
    if (specific) return specific;
    return genericScrapePattern1();
  }

  // ---- Pattern 2: profile "Matches" list page ----

  function parseStatVerBlock(block) {
    const labelEl = block.querySelector(matchesList.statLabel);
    const label = labelEl ? normalizeText(labelEl.textContent) : null;

    const statList = block.querySelector(matchesList.statList);
    if (statList) {
      const values = Array.from(statList.querySelectorAll(matchesList.statListValue)).map((el) =>
        normalizeText(el.textContent)
      );
      return { label, values };
    }

    const teamSpans = block.querySelectorAll(matchesList.teamValueSpan);
    if (teamSpans.length >= 2) {
      return { label, values: Array.from(teamSpans).map((el) => normalizeText(el.textContent)) };
    }

    const valueEl = block.querySelector(matchesList.statValue);
    return { label, values: valueEl ? [normalizeText(valueEl.textContent)] : [] };
  }

  function parseMatchRow(row) {
    const resultClass = Array.from(row.classList).find((c) => c.startsWith(matchesList.resultClassPrefix));
    const rawResult = resultClass ? resultClass.replace(matchesList.resultClassPrefix, "") : null;
    const result = { win: "Victory", loss: "Defeat", draw: "Draw" }[rawResult] || rawResult;

    const agentImg = row.querySelector(matchesList.agentImg);
    const mapEl = row.querySelector(matchesList.mapNameSpan);
    const map = mapEl ? textExcluding(mapEl, matchesList.chip) : null;

    const statBlocks = Array.from(row.querySelectorAll(matchesList.statBlock)).map(parseStatVerBlock);
    const findStat = (labelRegex) => statBlocks.find((b) => b.label && labelRegex.test(b.label));

    const scoreBlock = findStat(/^score$/i);
    const kdaBlock = findStat(/^k\/d\/a$/i);
    const kdBlock = findStat(/^k\/d$/i);
    const hsBlock = findStat(/^hs%$/i);

    return {
      map,
      agent: agentImg ? normalizeText(agentImg.alt) : null,
      result,
      score: scoreBlock && scoreBlock.values.length >= 2 ? `${scoreBlock.values[0]}-${scoreBlock.values[1]}` : null,
      kda: kdaBlock && kdaBlock.values.length >= 3 ? kdaBlock.values.slice(0, 3).join("/") : null,
      kd_ratio: kdBlock && kdBlock.values[0] ? Number(kdBlock.values[0]) : null,
      hs_percent: hsBlock && hsBlock.values[0] ? hsBlock.values[0] : null,
    };
  }

  function scrapeMatchesListPage() {
    const rows = document.querySelectorAll(matchesList.row);
    if (!rows.length) return null;

    const matches = Array.from(rows)
      .slice(0, 10)
      .map(parseMatchRow);

    const wins = matches.filter((m) => m.result === "Victory").length;
    const triples = matches.map((m) => m.kda && m.kda.split("/").map(Number)).filter(Boolean);
    const avgKda = triples.length
      ? triples
          .reduce((acc, t) => [acc[0] + t[0], acc[1] + t[1], acc[2] + t[2]], [0, 0, 0])
          .map((v) => Number((v / triples.length).toFixed(1)))
          .join("/")
      : null;

    return {
      recent_matches: matches,
      summary: {
        matches_counted: matches.length,
        win_rate_percent: matches.length ? Math.round((wins / matches.length) * 100) : null,
        avg_kda: avgKda,
      },
    };
  }

  function genericScrapePattern2() {
    const mapEls = findExactTextElements(document.body, mapNames);
    if (!mapEls.length) return { error: "SELECTOR_NOT_FOUND", stage: "pattern_2", detail: "no match rows found" };

    const seenRows = new Set();
    const matches = [];
    for (const mapEl of mapEls) {
      if (matches.length >= 10) break;
      const row = findRowContainer(mapEl);
      if (seenRows.has(row)) continue;
      seenRows.add(row);

      const rowText = normalizeText(row.textContent);
      const resultMatch = rowText.match(toRegex(resultPattern));
      const scoreMatch = rowText.match(toRegex(scoreLinePattern));
      const kdaMatch = rowText.match(toRegex(kdaTripletPattern));
      const agents = findAgentNamesIn(row);

      matches.push({
        map: normalizeText(mapEl.textContent),
        agent: agents[0] || null,
        result: resultMatch ? resultMatch[1] : null,
        score: scoreMatch ? `${scoreMatch[1]}-${scoreMatch[2]}` : null,
        kda: kdaMatch ? `${kdaMatch[1]}/${kdaMatch[2]}/${kdaMatch[3]}` : null,
        adr: findValueForLabel(row, statLabelPatterns.adr),
      });
    }

    const wins = matches.filter((m) => m.result && /victory/i.test(m.result)).length;
    const triples = matches.map((m) => m.kda && m.kda.split("/").map(Number)).filter(Boolean);
    const avgKda = triples.length
      ? triples
          .reduce((acc, t) => [acc[0] + t[0], acc[1] + t[1], acc[2] + t[2]], [0, 0, 0])
          .map((v) => Number((v / triples.length).toFixed(1)))
          .join("/")
      : null;

    return {
      recent_matches: matches,
      summary: {
        matches_counted: matches.length,
        win_rate_percent: matches.length ? Math.round((wins / matches.length) * 100) : null,
        avg_kda: avgKda,
      },
    };
  }

  function scrapePattern2() {
    const specific = scrapeMatchesListPage();
    if (specific) return specific;
    return genericScrapePattern2();
  }

  // ---- Pattern 3: profile Overview page's "Top Maps" widget ----

  function scrapeTopMapsWidget() {
    if (!topMapsWidget) return null;
    const rows = document.querySelectorAll(topMapsWidget.row);
    if (!rows.length) return null;

    const maps = [];
    rows.forEach((row) => {
      const nameEl = row.querySelector(topMapsWidget.name);
      if (!nameEl) return;
      const winRateEl = row.querySelector(topMapsWidget.winRateValue);
      const recordEl = row.querySelector(topMapsWidget.recordLabel);
      const winRateText = winRateEl ? normalizeText(winRateEl.textContent) : "";
      const recordText = recordEl ? normalizeText(recordEl.textContent) : "";
      const winRateMatch = winRateText.match(toRegex(percentPattern));
      const recordMatch = recordText.match(/(\d+)\s*w\s*-\s*(\d+)\s*l/i);
      const wins = recordMatch ? Number(recordMatch[1]) : null;
      const losses = recordMatch ? Number(recordMatch[2]) : null;

      maps.push({
        map: normalizeText(nameEl.textContent),
        matches_played: wins != null && losses != null ? wins + losses : null,
        win_rate_percent: winRateMatch ? Number(winRateMatch[1]) : null,
        record: recordText || null,
      });
    });

    return maps.length ? { map_stats: maps, source: "top_maps_widget" } : null;
  }

  function genericScrapePattern3() {
    const mapEls = findExactTextElements(document.body, mapNames);
    if (!mapEls.length) return { error: "SELECTOR_NOT_FOUND", stage: "pattern_3", detail: "no map rows found" };

    const seenMaps = new Set();
    const seenRows = new Set();
    const maps = [];
    for (const mapEl of mapEls) {
      const mapName = normalizeText(mapEl.textContent);
      if (seenMaps.has(mapName)) continue;
      const row = findRowContainer(mapEl);
      if (seenRows.has(row)) continue;
      seenRows.add(row);
      seenMaps.add(mapName);

      const rowText = normalizeText(row.textContent);
      const percentMatch = rowText.match(toRegex(percentPattern));
      const countMatch = rowText.match(toRegex(matchCountPattern));

      maps.push({
        map: mapName,
        matches_played: countMatch ? Number(countMatch[1]) : null,
        win_rate_percent: percentMatch ? Number(percentMatch[1]) : null,
        avg_adr: findValueForLabel(row, statLabelPatterns.adr),
        avg_hs_percent: findValueForLabel(row, statLabelPatterns.hsPercent),
      });
    }

    if (!maps.length) return { error: "SELECTOR_NOT_FOUND", stage: "pattern_3", detail: "map rows could not be parsed" };
    return { map_stats: maps };
  }

  function scrapePattern3() {
    const specific = scrapeTopMapsWidget();
    if (specific) return specific;
    return genericScrapePattern3();
  }

  try {
    if (pattern === "pattern_1") return scrapePattern1();
    if (pattern === "pattern_2") return scrapePattern2();
    if (pattern === "pattern_3") return scrapePattern3();
    return { error: "UNKNOWN_PATTERN", stage: "dispatch" };
  } catch (e) {
    return { error: "SCRAPE_EXCEPTION", stage: pattern, detail: String((e && e.message) || e) };
  }
}
