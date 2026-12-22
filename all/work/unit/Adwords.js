(() => {
    "use strict";
    const G = (window.__OMNITOOL__ ||= {});
    try {
        G.teardown?.();
    } catch (e) {
        console.warn("Omnitool: cleanup failed", e);
    }

    const $ = (s, p = document) => p.querySelector(s);
    const $$ = (s, p = document) => [...p.querySelectorAll(s)];

    const el = (tag, { parent, onClick, text, ...props } = {}) => {
        const node = Object.assign(document.createElement(tag), props);
        if (text !== undefined) node.textContent = text;
        if (onClick) node.addEventListener("click", onClick);
        parent?.appendChild(node);
        return node;
    };

    const setupCopy = (node, text, msg = "✓ Copied!") => {
        let timer;
        node.addEventListener("click", async (e) => {
            e.stopPropagation();
            try {
                await navigator.clipboard.writeText(text);
            } catch (err) {
                return console.error("Copy failed", err);
            }
            node.dataset.origText ||= node.textContent;
            node.textContent = msg;
            node.classList.add("is-copied");
            clearTimeout(timer);
            timer = setTimeout(() => {
                node.textContent = node.dataset.origText;
                node.classList.remove("is-copied");
            }, 1500);
        });
    };

    const getSelectedIds = () => [
        ...new Set(
            $$(".particle-table-row:not(.aw-hide)")
                .filter((r) => {
                    const cb = $("mat-checkbox", r);
                    return (
                        r.classList.contains("particle-row-selected") ||
                        cb?.getAttribute("aria-checked") === "true" ||
                        cb?.hasAttribute("checked") ||
                        $(".mat-checkbox-container.checked", cb)
                    );
                })
                .map(
                    (r) =>
                        (
                            $(".conversion-name-cell .internal", r)?.dataset
                                .originalId ||
                            $("a.ess-cell-link", r)?.href?.match(
                                /ctId=(\d+)/,
                            )?.[1] ||
                            $(".conversion-name-cell .internal", r)?.innerText
                        )?.match(/\d+/)?.[0],
                )
                .filter(Boolean),
        ),
    ];

    const init = async () => {
        $("#aw-styles")?.remove();
        el("style", {
            id: "aw-styles",
            parent: document.head || document.documentElement,
            text: ".aw-ga4 { background-color: #FEF3D6; color: #B07505; border: 1px solid rgba(176,117,5,0.15); padding: 2px 6px; border-radius: 6px; font-weight: 600; cursor: pointer; user-select: none; } .aw-ads { background-color: #E2F5E9; color: #1E7F4E; border: 1px solid rgba(30,127,78,0.15); padding: 2px 6px; border-radius: 6px; font-weight: 600; cursor: pointer; user-select: none; } .aw-ec-badge { background-color: #1E8E3E; color: #FFFFFF; padding: 2px 6px; border-radius: 6px; font-size: 11px; font-weight: 700; margin-left: 6px; display: inline-block; vertical-align: middle; user-select: none; box-shadow: 0 1px 3px rgba(0,0,0,0.1); } .aw-hide { display: none !important; } .is-copied.aw-ga4, .is-copied.aw-ads { background-color: #3B72E6 !important; color: white !important; border-color: transparent !important; } .aw-src-cell, .aw-src-cell conversion-source-cell { display: flex !important; flex-wrap: wrap !important; align-items: center !important; gap: 4px !important; white-space: normal !important; overflow: visible !important; } .aw-src-cell .aw-ads, .aw-src-cell .aw-ga4 { box-sizing: border-box; display: inline-block; max-width: 100%; font-size: 11px; line-height: 1.3; word-break: break-all; } .aw-src-cell .aw-ec-badge { margin-left: 0; } #gpt-aw-container { position: fixed; bottom: 20px; left: 20px; z-index: 999; display: flex; flex-direction: column; gap: 8px; } .gpt-aw-row { display: flex; gap: 6px; align-items: center; } .gpt-aw-badge { padding: 8px 14px; background: #161920; color: #F1F3F5; border: 1px solid #2D323F; border-radius: 8px; font-size: 12px; font-weight: 600; font-family: monospace; box-shadow: 0 4px 16px rgba(0,0,0,0.15); cursor: pointer; transition: all 0.2s ease; user-select: none; } .gpt-aw-badge:hover { background: #2D323F; } .gpt-aw-btn { padding: 8px 12px; background: #0071e3; color: #ffffff; border: 1px solid #0071e3; border-radius: 8px; font-size: 12px; font-weight: 600; font-family: -apple-system, BlinkMacSystemFont, sans-serif; box-shadow: 0 4px 16px rgba(0,0,0,0.15); cursor: pointer; transition: all 0.2s ease; user-select: none; } .gpt-aw-btn:hover { background: #0077ed; } .aw-load-card { background: transparent; border: none; box-shadow: none; padding: 2px 0; color: #1F2937; font-family: -apple-system, BlinkMacSystemFont, sans-serif; font-size: 12px; font-weight: 600; text-shadow: 0 1px 3px rgba(255,255,255,0.95), 0 0 6px rgba(255,255,255,0.9); transition: opacity 0.25s ease; user-select: none; } .aw-load-card.is-done { color: #1E8E3E; } .aw-load-card.is-warn { color: #D97706; } .aw-load-card.is-hiding { opacity: 0; pointer-events: none; }",
        });

        $("#gpt-aw-container")?.remove();
        const container = el("div", {
            id: "gpt-aw-container",
            parent: document.body || document.documentElement,
        });

        let cancelled = false;
        let sleepTimer = null;
        let sleepResolve = null;
        let hideTimer = null;
        let fadeTimer = null;
        const wait = (ms) =>
            new Promise((r) => {
                sleepResolve = r;
                sleepTimer = setTimeout(() => {
                    sleepResolve = null;
                    r();
                }, ms);
            });
        G.teardown = () => {
            cancelled = true;
            clearTimeout(sleepTimer);
            sleepResolve?.();
            sleepResolve = null;
            clearTimeout(hideTimer);
            clearTimeout(fadeTimer);
            container.remove();
            $("#aw-styles")?.remove();
        };
        window.__TDCX_FEATURE__ = "AdWords";

        const loadCard = el("div", {
            id: "aw-loading",
            className: "aw-load-card",
            parent: container,
        });
        loadCard.setAttribute("role", "status");
        loadCard.setAttribute("aria-live", "polite");

        const setLoading = (msg) => {
            if (cancelled) return;
            loadCard.textContent = msg;
        };

        const finishLoading = (state, msg, delay = 900) => {
            if (cancelled) return;
            loadCard.classList.remove("is-done", "is-warn");
            loadCard.classList.add(state === "warn" ? "is-warn" : "is-done");
            loadCard.textContent =
                state === "warn" ? `! ${msg}` : `✓ ${msg}`;
            clearTimeout(hideTimer);
            clearTimeout(fadeTimer);
            hideTimer = setTimeout(() => {
                if (cancelled) return;
                loadCard.classList.add("is-hiding");
                fadeTimer = setTimeout(() => {
                    if (cancelled) return;
                    loadCard.remove();
                    if (!container.children.length) {
                        container.remove();
                        $("#aw-styles")?.remove();
                    }
                }, 260);
            }, delay);
        };

        const isShown = (n) =>
            !("getBoundingClientRect" in n) ||
            n.getBoundingClientRect().width > 0;

        const findPaginationBtn = () => {
            const btns = $$(
                'pagination-bar [aria-label*="Show rows"], pagination-bar dropdown-button [buttondecorator], pagination-bar dropdown-button .button',
            );
            return btns.find(isShown) || btns[0] || null;
        };

        const ensure500Rows = async () => {
            const btn = findPaginationBtn();
            if (!btn) return;
            const curText = $(".button-text", btn)?.textContent?.trim();
            if (
                curText === "500" ||
                btn.getAttribute("aria-label")?.includes("500")
            )
                return;

            setLoading("Showing 500 rows...");
            const prevCount = $$(".particle-table-row").length;
            const prevRange =
                $("pagination-bar .selected")?.innerText?.trim() || "";
            btn.click();

            const popupId = btn.getAttribute("aria-controls");
            const findOpt = () => {
                const scope =
                    (popupId && document.getElementById(popupId)) || document;
                const items = $$(
                    'material-select-dropdown-item, [role="option"], material-list-item',
                    scope,
                );
                const all = items.length
                    ? items
                    : $$(
                          'material-select-dropdown-item, [role="option"], .acx-overlay-container material-list-item',
                      );
                const matches = all.filter(
                    (n) => n.textContent?.trim() === "500",
                );
                return matches.find(isShown) || matches[0] || null;
            };

            let opt500 = findOpt();
            for (let i = 0; i < 15 && !opt500; i++) {
                await wait(100);
                if (cancelled) return;
                opt500 = findOpt();
            }
            if (!opt500) {
                if (btn.getAttribute("aria-expanded") === "true") btn.click();
                return;
            }

            opt500.click();

            let stableTicks = 0;
            let lastCount = prevCount;
            for (let i = 0; i < 25; i++) {
                await wait(200);
                if (cancelled) return;
                const curBtn = btn.isConnected ? btn : findPaginationBtn();
                const nowBtnText =
                    curBtn && $(".button-text", curBtn)?.textContent?.trim();
                const nowCount = $$(".particle-table-row").length;
                const nowRange =
                    $("pagination-bar .selected")?.innerText?.trim() || "";
                const loadingBar = $(
                    "conversion-container-loader .progress-bar",
                )?.children.length;

                const changed =
                    nowBtnText === "500" ||
                    nowCount !== prevCount ||
                    nowRange !== prevRange;
                if (changed && !loadingBar) {
                    if (nowCount === lastCount) {
                        stableTicks++;
                        if (stableTicks >= 2) break;
                    } else {
                        stableTicks = 0;
                    }
                }
                lastCount = nowCount;
            }
        };

        const navGoals = $('[id="navigation.goals"]');
        const clickedGoals = Boolean(navGoals && !$(".selected", navGoals));
        if (clickedGoals) {
            $("a", navGoals)?.click();
            setLoading("Opening Goals & Diagnostics...");
        } else {
            setLoading("Loading conversion data...");
        }

        const maxDataPolls = clickedGoals ? 10 : 5;
        let data = window.conversions_data?.SHARED_ALL_ENABLED_CONVERSIONS;
        for (let i = 0; i < maxDataPolls && !data; i++) {
            await wait(500);
            if (cancelled) return;
            data = window.conversions_data?.SHARED_ALL_ENABLED_CONVERSIONS;
        }
        if (!data) {
            console.warn(
                "AdWords: conversions_data not available on this page.",
            );
            return finishLoading("warn", "No conversion data found", 2500);
        }

        if (!$('[id*="diagnosticsHome"]')) {
            setLoading(
                clickedGoals
                    ? "Opening Goals & Diagnostics..."
                    : "Waiting for Diagnostics view...",
            );
            for (let i = 0; i < 25 && !$('[id*="diagnosticsHome"]'); i++) {
                await wait(200);
                if (cancelled) return;
            }
        }

        await ensure500Rows();
        if (cancelled) return;

        const rawData = typeof data === "string" ? data : JSON.stringify(data);
        const uniqueIds = [
            ...new Set([...rawData.matchAll(/AW-(\d+)/g)].map((m) => m[1])),
        ];

        for (const id of uniqueIds) {
            const row = el("div", {
                className: "gpt-aw-row",
                parent: container,
            });
            setupCopy(
                el("div", {
                    className: "gpt-aw-badge",
                    text: `AW-${id}`,
                    parent: row,
                }),
                id,
                "Copied!",
            );
        }

        el("button", {
            className: "gpt-aw-btn",
            text: "EC Dashboard ↗",
            parent: el("div", { className: "gpt-aw-row", parent: container }),
            onClick: () => {
                const base =
                    "https://dashboards.corp.google.com/view/_0ded1099_6ef3_4bc9_bba0_2445840d1b69?f=";
                const sel = getSelectedIds();
                if (sel.length)
                    return window.open(
                        `${base}conversion_type_l3j54n:in:${sel.join(",")}`,
                        "_blank",
                    );
                if (uniqueIds.length)
                    return window.open(
                        `${base}conversion_tracking_id_5nuehn:in:${uniqueIds.join(",")}`,
                        "_blank",
                    );
                alert(
                    "No conversion rows selected and no AW tracking IDs found!",
                );
            },
        });

        const expandBtns = $$(".expand-more");
        expandBtns.forEach((b) => b.click());

        let parsed;
        try {
            parsed = typeof data === "string" ? JSON.parse(data) : data;
        } catch (e) {
            console.error("Adwords Data parsing failed", e);
            return finishLoading(
                "warn",
                "Failed to parse conversion data",
                2500,
            );
        }
        if (!Array.isArray(parsed?.[1])) {
            return finishLoading("warn", "Conversion list unavailable", 2500);
        }

        const dataMap = new Map(parsed[1].map((item) => [item[1], item]));
        const rawDiag = window.conversions_data?.CONVERSION_DIAGNOSTICS;
        const diagData =
            typeof rawDiag === "string"
                ? rawDiag
                : rawDiag
                  ? JSON.stringify(rawDiag)
                  : "";
        const diagCache = new Map();
        const inDiag = (id) => {
            if (!id || !diagData) return false;
            const key = String(id);
            if (diagCache.has(key)) return diagCache.get(key);
            const hit =
                diagData.includes(key) &&
                new RegExp(
                    `\\b${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`,
                ).test(diagData);
            diagCache.set(key, hit);
            return hit;
        };

        setLoading("Formatting conversion rows...");
        if (expandBtns.length) {
            await wait(300);
            if (cancelled) return;
            let prevRows = $$(".conversion-name-cell .internal").length;
            let stable = 0;
            for (let i = 0; i < 8; i++) {
                await wait(150);
                if (cancelled) return;
                const curRows = $$(".conversion-name-cell .internal").length;
                const loadingBar = $(
                    "conversion-container-loader .progress-bar",
                )?.children.length;
                if (!loadingBar && curRows === prevRows) {
                    if (++stable >= 2) break;
                } else {
                    stable = 0;
                }
                prevRows = curRows;
            }
        }

        if (cancelled) return;
        try {
            for (const cell of $$(".conversion-name-cell .internal")) {
                const row = cell.closest(".particle-table-row");
                const sourceCell =
                    row &&
                    $('[essfield="aggregated_conversion_source"]', row);
                const origSource = sourceCell
                    ? (sourceCell.dataset.origSource ||=
                          sourceCell.innerText?.trim() || "")
                    : "";

                if (row && !origSource.toLowerCase().includes("web")) {
                    row.classList.add("aw-hide");
                    continue;
                }
                const rawText = (cell.dataset.originalText ||= (
                    cell.innerText || ""
                ).trim());
                const num = rawText.match(/\d+/)?.[0];
                if (num) cell.dataset.originalId = num;
                const convActionId =
                    num ||
                    $("a.ess-cell-link", row)?.href?.match(/ctId=(\d+)/)?.[1] ||
                    "";

                const mapped =
                    dataMap.get(rawText) ||
                    (convActionId && dataMap.get(convActionId));
                if (!mapped) continue;

                const [type, convId] =
                    mapped[11] === 1
                        ? [
                              "aw-ads",
                              mapped[64]?.[2]?.[4]
                                  ?.split("'")?.[7]
                                  ?.split("/")?.[1],
                          ]
                        : mapped[11] === 32
                          ? ["aw-ga4", mapped[64]?.[1]?.[4]?.split("'")?.[3]]
                          : [];

                const host =
                    $("conversion-source-cell", sourceCell) ||
                    sourceCell ||
                    cell.parentNode ||
                    cell;
                if (sourceCell) sourceCell.classList.add("aw-src-cell");

                if (type && convId && sourceCell && !$(".aw-src-badge", host)) {
                    const badge = el("span", {
                        className: `aw-src-badge ${type}`,
                        text: convId,
                        title: `Click to copy: ${convId}`,
                        parent: host,
                    });
                    setupCopy(badge, convId);
                }
                if (
                    (inDiag(convActionId) || inDiag(convId)) &&
                    !$(".aw-ec-badge", host)
                ) {
                    el("span", {
                        className: "aw-ec-badge",
                        text: "EC",
                        title: "Enhanced Conversions Enabled",
                        parent: host,
                    });
                }
            }
            for (const card of $$(
                "category-conversions-container-view, conversion-goal-card",
            )) {
                if (!$(".particle-table-row:not(.aw-hide)", card))
                    card.style.display = "none";
            }
            finishLoading("done", "Ready", 900);
        } catch (e) {
            console.error("Adwords decorate failed", e);
            finishLoading("warn", "Failed to format rows", 2500);
        }
    };

    const start = () =>
        init().catch((e) => console.error("Omnitool error:", e));
    document.readyState === "loading"
        ? document.addEventListener("DOMContentLoaded", start, { once: true })
        : start();
})();
