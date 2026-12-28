(() => {
	"use strict";

	const G = (window.__OMNITOOL__ ||= {});
	try {
		G.teardown?.();
	} catch (e) {
		console.warn("Omnitool: previous cleanup failed", e);
	}

	let tornDown = false;
	const cleanups = [];
	const activeLoaders = new Set();
	const activeTimers = new Set();

	const NOOP_LOADER = {
		update() {},
		reposition() {},
		done() {},
		warn() {},
		stop() {},
	};

	const startLoader = (label) => {
		if (tornDown || !G.loader?.start) return NOOP_LOADER;
		const raw = G.loader.start(label);
		const wrap = {
			update: (m) => !tornDown && raw.update?.(m),
			reposition: () => !tornDown && raw.reposition?.(),
			done: (m, d) => {
				activeLoaders.delete(wrap);
				if (tornDown) raw.stop?.();
				else raw.done?.(m, d);
			},
			warn: (m, d) => {
				activeLoaders.delete(wrap);
				if (tornDown) raw.stop?.();
				else raw.warn?.(m, d);
			},
			stop: () => {
				activeLoaders.delete(wrap);
				raw.stop?.();
			},
		};
		activeLoaders.add(wrap);
		return wrap;
	};

	const onTeardown = (fn) => cleanups.push(fn);

	const clearAllTimers = () => {
		for (const id of activeTimers) clearTimeout(id);
		activeTimers.clear();
	};

	G.teardown = () => {
		if (tornDown) return;
		tornDown = true;
		clearAllTimers();
		for (const t of [...activeLoaders]) {
			try {
				t.stop();
			} catch {}
		}
		activeLoaders.clear();
		while (cleanups.length) {
			try {
				cleanups.pop()();
			} catch (e) {
				console.warn("Omnitool: cleanup error", e);
			}
		}
	};

	const $ = (s, p = document) => p?.querySelector(s) ?? null;
	const $$ = (s, p = document) => (p ? [...p.querySelectorAll(s)] : []);
	const mountPoint = () => document.head || document.documentElement;

	const makeWait = () => {
		let timer = null;
		let resolve = null;
		return {
			wait: (ms) => {
				if (tornDown) return Promise.resolve();
				return new Promise((r) => {
					resolve = r;
					timer = setTimeout(() => {
						timer = null;
						resolve = null;
						r();
					}, ms);
				});
			},
			cancel: () => {
				clearTimeout(timer);
				timer = null;
				resolve?.();
				resolve = null;
			},
		};
	};

	const el = (tag, { parent, onClick, text, ...props } = {}) => {
		const node = document.createElement(tag);
		if (text !== undefined) node.textContent = text;
		if (onClick) node.addEventListener("click", onClick);
		for (const [k, v] of Object.entries(props)) {
			if (k.startsWith("aria-") || k.startsWith("data-") || k === "role") {
				node.setAttribute(k, v);
			} else {
				node[k] = v;
			}
		}
		parent?.appendChild(node);
		return node;
	};

	const STYLES = [
		".aw-sr { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); clip-path: inset(50%); white-space: nowrap; border: 0; }",
		".aw-src-badge { appearance: none; -webkit-appearance: none; box-sizing: border-box; display: inline-flex; align-items: center; margin: 0; padding: 2px 6px; border-radius: 6px; font-family: -apple-system, BlinkMacSystemFont, \"Segoe UI\", Roboto, sans-serif; font-size: 11px; font-weight: 600; font-variant-numeric: tabular-nums; line-height: 1.3; text-align: left; text-transform: none; letter-spacing: normal; cursor: pointer; user-select: none; transition: background-color 0.2s ease, border-color 0.2s ease, color 0.2s ease; }",
		".aw-ga4 { background-color: #FEF3D6; color: #824F00; border: 1px solid rgba(130, 79, 0, 0.25); }",
		".aw-ads { background-color: #E2F5E9; color: #146C3E; border: 1px solid rgba(20, 108, 62, 0.22); }",
		".aw-ec-badge { background-color: #137333; color: #FFFFFF; padding: 2px 6px; border-radius: 6px; font-family: -apple-system, BlinkMacSystemFont, \"Segoe UI\", Roboto, sans-serif; font-size: 11px; font-weight: 700; font-variant-numeric: tabular-nums; line-height: 1.3; margin-left: 6px; display: inline-block; vertical-align: middle; user-select: none; box-shadow: 0 1px 3px rgba(0, 0, 0, 0.1); }",
		".aw-hide { display: none !important; }",
		".is-copied.aw-ga4, .is-copied.aw-ads { background-color: #1D4ED8 !important; color: #FFFFFF !important; border-color: transparent !important; }",
		".aw-src-cell, .aw-src-cell conversion-source-cell { display: flex !important; flex-wrap: wrap !important; align-items: center !important; gap: 4px !important; white-space: normal !important; overflow: visible !important; }",
		".aw-src-cell .aw-ads, .aw-src-cell .aw-ga4 { max-width: 100%; overflow-wrap: anywhere; }",
		".aw-src-cell .aw-ec-badge { margin-left: 0; }",
		"#gpt-aw-container { position: fixed; bottom: 20px; left: 20px; z-index: 999; display: flex; flex-direction: column; align-items: flex-start; gap: 8px; max-width: calc(100vw - 40px); box-sizing: border-box; }",
		".gpt-aw-row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; max-width: 100%; }",
		".gpt-aw-badge { appearance: none; -webkit-appearance: none; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; max-width: 100%; margin: 0; padding: 8px 14px; background-color: #161920; color: #F1F3F5; border: 1px solid #2D323F; border-radius: 8px; font-size: 12px; font-weight: 600; font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-variant-numeric: tabular-nums; line-height: 1.25; text-transform: none; overflow-wrap: anywhere; box-shadow: 0 4px 16px rgba(0, 0, 0, 0.15); cursor: pointer; transition: background-color 0.2s ease, border-color 0.2s ease, color 0.2s ease, box-shadow 0.2s ease; user-select: none; }",
		".gpt-aw-badge:hover { background-color: #2D323F; }",
		".gpt-aw-badge.is-copied, .gpt-aw-badge.is-copied:hover { background-color: #137333; color: #FFFFFF; border-color: #0D5B27; }",
		".gpt-aw-btn { appearance: none; -webkit-appearance: none; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; max-width: 100%; margin: 0; padding: 8px 12px; background-color: #0071E3; color: #FFFFFF; border: 1px solid #0071E3; border-radius: 8px; font-size: 12px; font-weight: 600; font-family: -apple-system, BlinkMacSystemFont, \"Segoe UI\", Roboto, sans-serif; line-height: 1.25; text-transform: none; overflow-wrap: anywhere; box-shadow: 0 4px 16px rgba(0, 0, 0, 0.15); cursor: pointer; transition: background-color 0.2s ease, border-color 0.2s ease, box-shadow 0.2s ease; user-select: none; }",
		".gpt-aw-btn:hover { background-color: #0062C4; border-color: #0062C4; }",
		".gpt-aw-badge:focus-visible, .gpt-aw-btn:focus-visible, .aw-src-badge:focus-visible { outline: 2px solid #0071E3; outline-offset: 2px; }",
		"@media (pointer: coarse) { #gpt-aw-container .gpt-aw-badge, #gpt-aw-container .gpt-aw-btn { min-height: 44px; min-width: 44px; padding: 10px 16px; } .aw-src-badge { min-height: 44px; min-width: 44px; padding: 8px 10px; } }",
		"@media (prefers-reduced-motion: reduce) { #gpt-aw-container, #gpt-aw-container .gpt-aw-badge, #gpt-aw-container .gpt-aw-btn, .aw-src-badge, .aw-ec-badge { transition: none !important; animation: none !important; } }",
	].join("\n");

	const initAdwords = async () => {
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
								$(".conversion-name-cell .internal", r)
									?.innerText ||
								$(".conversion-name-cell .internal", r)
									?.textContent
							)?.match(/\d+/)?.[0],
					)
					.filter(Boolean),
			),
		];

		$("#aw-styles")?.remove();
		const styleEl = el("style", {
			id: "aw-styles",
			parent: mountPoint(),
			text: STYLES,
		});

		$("#gpt-aw-container")?.remove();
		const container = el("div", {
			id: "gpt-aw-container",
			parent: document.body || document.documentElement,
		});
		// Pre-mounted off-flow live region keeps container height 0 until controls render so loader positioning stays accurate.
		const statusEl = el("span", {
			className: "aw-sr",
			role: "status",
			"aria-live": "polite",
			"aria-atomic": "true",
			parent: container,
		});

		let statusTimer = null;
		const announce = (msg) => {
			if (tornDown) return;
			if (statusTimer !== null) {
				clearTimeout(statusTimer);
				activeTimers.delete(statusTimer);
				statusTimer = null;
			}
			statusEl.textContent = msg;
			statusTimer = setTimeout(() => {
				activeTimers.delete(statusTimer);
				statusTimer = null;
				if (!tornDown && statusEl.textContent === msg) {
					statusEl.textContent = "";
				}
			}, 1500);
			activeTimers.add(statusTimer);
		};

		const setupCopy = (node, text, msg = "✓ Copied!") => {
			let timer = null;
			node.addEventListener("click", async (e) => {
				e.stopPropagation();
				if (tornDown) return;
				try {
					await navigator.clipboard.writeText(text);
				} catch (err) {
					return console.error("Copy failed", err);
				}
				if (tornDown) return;
				node.dataset.origText ||= node.textContent;
				node.textContent = msg;
				node.classList.add("is-copied");
				announce(`Copied ${text}`);
				if (timer !== null) {
					clearTimeout(timer);
					activeTimers.delete(timer);
				}
				timer = setTimeout(() => {
					activeTimers.delete(timer);
					timer = null;
					if (tornDown) return;
					node.textContent = node.dataset.origText;
					node.classList.remove("is-copied");
				}, 1500);
				activeTimers.add(timer);
			});
		};

		const modifiedSourceCells = [];
		const hiddenNodes = [];
		const loadTask = startLoader("Loading conversion data");
		const { wait, cancel: cancelWait } = makeWait();

		const stopAdwords = () => {
			cancelWait();
			loadTask.stop();
			for (const b of $$(".aw-src-badge, .aw-ec-badge")) b.remove();
			for (const c of modifiedSourceCells) {
				c.classList.remove("aw-src-cell");
				delete c.dataset.origSource;
			}
			modifiedSourceCells.length = 0;
			for (const c of $$(".aw-src-cell")) c.classList.remove("aw-src-cell");
			for (const c of $$("[data-orig-source]"))
				delete c.dataset.origSource;
			for (const n of $$(".conversion-name-cell .internal")) {
				delete n.dataset.originalText;
				delete n.dataset.originalId;
			}
			for (const n of hiddenNodes) n.classList.remove("aw-hide");
			hiddenNodes.length = 0;
			for (const n of $$(".aw-hide")) n.classList.remove("aw-hide");
			container.remove();
			styleEl.remove();
		};
		onTeardown(stopAdwords);
		window.__TDCX_FEATURE__ = "AdWords";

		const setLoading = (msg) => {
			if (tornDown) return;
			loadTask.update(msg);
		};

		const finishLoading = (state, msg, delay = 900) => {
			if (tornDown) return;
			if (!$(".gpt-aw-row", container)) {
				container.remove();
				styleEl.remove();
			}
			if (state === "warn") loadTask.warn(msg, delay);
			else loadTask.done(msg, delay);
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
				if (tornDown) return;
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
				if (tornDown) return;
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
			if (tornDown) return;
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
				if (tornDown) return;
			}
		}

		await ensure500Rows();
		if (tornDown) return;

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
				el("button", {
					type: "button",
					className: "gpt-aw-badge",
					text: `AW-${id}`,
					title: `Click to copy: ${id}`,
					parent: row,
				}),
				id,
				"Copied!",
			);
		}

		el("button", {
			type: "button",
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
						"noopener,noreferrer",
					);
				if (uniqueIds.length)
					return window.open(
						`${base}conversion_tracking_id_5nuehn:in:${uniqueIds.join(",")}`,
						"_blank",
						"noopener,noreferrer",
					);
				const msg = "No conversion IDs found";
				console.warn(
					"AdWords: no conversion rows selected and no AW tracking IDs found.",
				);
				announce(msg);
				if (!tornDown) G.loader?.warn?.(msg, 2500);
			},
		});
		loadTask.reposition();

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

		const dataMap = new Map(
			parsed[1].filter(Boolean).map((item) => [String(item[1]), item]),
		);
		const rawDiag = window.conversions_data?.CONVERSION_DIAGNOSTICS;
		const diagData =
			typeof rawDiag === "string"
				? rawDiag
				: rawDiag
					? JSON.stringify(rawDiag)
					: "";
		const diagTokens = diagData
			? new Set([
					...(diagData.match(/[A-Za-z0-9_-]+/g) || []),
					...(diagData.match(/\w+/g) || []),
				])
			: null;
		const inDiag = (id) => Boolean(id && diagTokens?.has(String(id)));

		setLoading("Formatting conversion rows...");
		if (expandBtns.length) {
			await wait(300);
			if (tornDown) return;
			let prevRows = $$(".conversion-name-cell .internal").length;
			let stable = 0;
			for (let i = 0; i < 8; i++) {
				await wait(150);
				if (tornDown) return;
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

		if (tornDown) return;
		try {
			for (const cell of $$(".conversion-name-cell .internal")) {
				const row = cell.closest(".particle-table-row");
				const sourceCell =
					row && $('[essfield="aggregated_conversion_source"]', row);
				const origSource = sourceCell
					? (sourceCell.dataset.origSource ||=
							sourceCell.textContent?.trim() || "")
					: "";

				if (row && !origSource.toLowerCase().includes("web")) {
					row.classList.add("aw-hide");
					hiddenNodes.push(row);
					continue;
				}
				const rawText = (cell.dataset.originalText ||= (
					cell.textContent || ""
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

				const hostEl =
					$("conversion-source-cell", sourceCell) ||
					sourceCell ||
					cell.parentNode ||
					cell;
				if (sourceCell) {
					sourceCell.classList.add("aw-src-cell");
					modifiedSourceCells.push(sourceCell);
				}

				if (
					type &&
					convId &&
					sourceCell &&
					!$(".aw-src-badge", hostEl)
				) {
					const badge = el("button", {
						type: "button",
						className: `aw-src-badge ${type}`,
						text: convId,
						title: `Click to copy: ${convId}`,
						parent: hostEl,
					});
					setupCopy(badge, convId);
				}
				if (
					(inDiag(convActionId) || inDiag(convId)) &&
					!$(".aw-ec-badge", hostEl)
				) {
					el("span", {
						className: "aw-ec-badge",
						text: "EC",
						title: "Enhanced Conversions Enabled",
						parent: hostEl,
					});
				}
			}
			for (const card of $$(
				"category-conversions-container-view, conversion-goal-card",
			)) {
				const hideCard = !$(".particle-table-row:not(.aw-hide)", card);
				card.classList.toggle("aw-hide", hideCard);
				if (hideCard) hiddenNodes.push(card);
			}
			finishLoading("done", "Ready", 900);
		} catch (e) {
			console.error("Adwords decorate failed", e);
			finishLoading("warn", "Failed to format rows", 2500);
		}
	};

	const onInitError = (err) => {
		console.error("AdWords: init failed", err);
		for (const t of [...activeLoaders]) {
			try {
				t.stop();
			} catch {}
		}
		if (!$("#gpt-aw-container .gpt-aw-row")) {
			$("#gpt-aw-container")?.remove();
			$("#aw-styles")?.remove();
		}
		if (!tornDown) G.loader?.warn?.("AdWords error", 2500);
	};

	const safeInit = () => {
		if (tornDown) return;
		try {
			Promise.resolve(initAdwords()).catch(onInitError);
		} catch (err) {
			onInitError(err);
		}
	};

	if (document.readyState === "loading") {
		const readyTask = startLoader("Loading AdWords");
		const onReady = () => {
			readyTask.stop();
			safeInit();
		};
		document.addEventListener("DOMContentLoaded", onReady, { once: true });
		onTeardown(() => {
			readyTask.stop();
			document.removeEventListener("DOMContentLoaded", onReady);
		});
	} else {
		safeInit();
	}
})();
