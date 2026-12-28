(() => {
	"use strict";
	// ============================================================================
	// SECTION 1: GLOBAL LIFECYCLE & TEARDOWN REGISTRY
	// ============================================================================
	const G = (window.__OMNITOOL__ ||= {});
	try {
		G.teardown?.();
	} catch (e) {
		console.warn("Omnitool: previous cleanup failed", e);
	}
	let tornDown = false;
	const cleanups = [];
	const onTeardown = (fn) => cleanups.push(fn);
	G.teardown = () => {
		tornDown = true;
		for (; cleanups.length; )
			try {
				cleanups.pop()();
			} catch (e) {
				console.warn("Omnitool: cleanup error", e);
			}
	};
	// ============================================================================
	// SECTION 2: SHARED DOM UTILITY LIBRARY
	// ============================================================================
	const Utils = {
		$: (selector, parent = document) => parent.querySelector(selector),
		createEl(tag, { parent, onClick, style, text, ...props } = {}) {
			const el = document.createElement(tag);
			if (void 0 !== text) el.textContent = text;
			if (style)
				if ("string" === typeof style) el.style.cssText = style;
				else Object.assign(el.style, style);
			if (onClick) el.addEventListener("click", onClick);
			for (const [key, value] of Object.entries(props))
				if (
					key.startsWith("data-") ||
					key.startsWith("aria-") ||
					key === "role"
				)
					el.setAttribute(key, value);
				else el[key] = value;
			if (parent) parent.appendChild(el);
			return el;
		},
		setupCopy(element, text, statusEl, successMsg = "✓ Copied!") {
			let timer;
			onTeardown(() => clearTimeout(timer));
			element.addEventListener("click", async () => {
				try {
					await navigator.clipboard.writeText(text);
				} catch (err) {
					return console.error("Copy failed", err);
				}
				if (tornDown) return;
				element.dataset.origText ||= element.textContent;
				element.textContent = successMsg;
				element.classList.add("is-copied");
				if (statusEl) statusEl.textContent = `Copied ${text}`;
				clearTimeout(timer);
				timer = setTimeout(() => {
					element.textContent = element.dataset.origText;
					element.classList.remove("is-copied");
					if (statusEl?.textContent === `Copied ${text}`)
						statusEl.textContent = "";
				}, 1500);
			});
		},
	};
	const { $ } = Utils;
	// ============================================================================
	// SECTION 3: TAG INSPECTOR MODULE (TagInspector)
	// ============================================================================
	const TagInspector = {
		CONFIG: {
			GTM: {
				prio: 1,
				label: "GTM ICS ↗",
				bg: "rgba(224, 242, 254, 0.6)",
				border: "rgba(186, 230, 253, 0.8)",
				color: "#0369a1",
			},
			G: {
				prio: 2,
				label: "GA4 ICS ↗",
				bg: "rgba(254, 249, 195, 0.6)",
				border: "rgba(254, 240, 138, 0.8)",
				color: "#854d0e",
			},
			AW: {
				prio: 3,
				label: "ADS ICS ↗",
				bg: "rgba(220, 252, 231, 0.6)",
				border: "rgba(187, 247, 208, 0.8)",
				color: "#166534",
			},
			DEF: {
				prio: 4,
				label: "Open ↗",
				bg: "rgba(243, 244, 246, 0.6)",
				border: "rgba(229, 231, 235, 0.8)",
				color: "#374151",
			},
		},
		scanTags() {
			const set = new Set();
			const scan = (s) =>
				s
					?.match(/\b(GTM-[A-Z0-9]{4,10}|G-[A-Z0-9]{6,12}|AW-\d+)\b/g)
					?.forEach((t) => set.add(t));
			for (const s of document.scripts) scan(s.outerHTML);
			performance
				?.getEntriesByType?.("resource")
				.forEach((r) => scan(r.name));
			const prio = (t) => TagInspector.CONFIG[t.split("-")[0]]?.prio ?? 4;
			return [...set].sort(
				(a, b) => prio(a) - prio(b) || a.localeCompare(b),
			);
		},
		init() {
			window.__TDCX_FEATURE__ = "TagInspector";
			const tags = TagInspector.scanTags();
			const prevFocus = document.activeElement;
			$("#apple-gtag-overlay")?.remove();
			// Keep font stylesheet in Light DOM so @font-face resolves inside Shadow DOM.
			$("#ti-font")?.remove();
			const fontLink = document.createElement("link");
			fontLink.id = "ti-font";
			fontLink.rel = "stylesheet";
			fontLink.href =
				"https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@500;600&display=swap";
			(document.head || document.documentElement).appendChild(fontLink);
			onTeardown(() => fontLink.remove());

			const host = document.createElement("ti-overlay");
			host.id = "apple-gtag-overlay";
			// Stay one layer under bookmark.js's #omnitool-loader-status (2147483647).
			host.style.cssText =
				"all:initial !important;position:fixed !important;inset:0 !important;width:100% !important;height:100% !important;z-index:2147483646 !important;display:block !important;margin:0 !important;padding:0 !important;border:0 !important;background:transparent !important;pointer-events:auto !important;";
			(document.documentElement || document.body).appendChild(host);
			onTeardown(() => {
				host.remove();
				if (
					prevFocus &&
					prevFocus !== document.body &&
					prevFocus.isConnected &&
					typeof prevFocus.focus === "function"
				) {
					try {
						prevFocus.focus({ preventScroll: true });
					} catch {}
				}
			});

			const shadow = host.attachShadow({ mode: "open" });
			const styleEl = document.createElement("style");
			styleEl.textContent = `
                :host {
                    all: initial !important;
                    position: fixed !important;
                    inset: 0 !important;
                    width: 100% !important;
                    height: 100% !important;
                    z-index: 2147483646 !important;
                    display: block !important;
                    font-family: "Space Grotesk", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif !important;
                    font-size: 16px !important;
                    font-weight: 500 !important;
                    line-height: 1.4 !important;
                    color: #1D1D1F !important;
                    text-align: left !important;
                    direction: ltr !important;
                }
                *, *::before, *::after {
                    box-sizing: border-box !important;
                    font-family: "Space Grotesk", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif !important;
                }
                .ti-sr {
                    position: absolute !important;
                    width: 1px !important;
                    height: 1px !important;
                    padding: 0 !important;
                    margin: -1px !important;
                    overflow: hidden !important;
                    clip: rect(0, 0, 0, 0) !important;
                    white-space: nowrap !important;
                    border: 0 !important;
                }
                .ti-mask {
                    position: fixed !important;
                    inset: 0 !important;
                    width: 100% !important;
                    height: 100% !important;
                    margin: 0 !important;
                    padding: 16px !important;
                    background-color: rgba(0, 0, 0, 0.55) !important;
                    z-index: 2147483646 !important;
                    display: flex !important;
                    align-items: center !important;
                    justify-content: center !important;
                }
                .ti-modal {
                    background-color: rgba(255, 255, 255, 0.85) !important;
                    backdrop-filter: blur(25px) !important;
                    -webkit-backdrop-filter: blur(25px) !important;
                    border-radius: 20px !important;
                    padding: 24px !important;
                    margin: 0 !important;
                    width: 100% !important;
                    max-width: 420px !important;
                    max-height: 80vh !important;
                    box-shadow: 0 12px 40px rgba(0, 0, 0, 0.08), 0 1px 3px rgba(0, 0, 0, 0.04) !important;
                    border: none !important;
                    display: flex !important;
                    flex-direction: column !important;
                    gap: 16px !important;
                }
                .ti-modal:focus {
                    outline: none !important;
                }
                button:focus-visible {
                    outline: 2px solid #0071E3 !important;
                    outline-offset: 2px !important;
                }
                .ti-body {
                    flex: 1 1 auto !important;
                    min-height: 0 !important;
                    overflow-y: auto !important;
                    overflow-x: hidden !important;
                    max-height: 50vh !important;
                    margin: 0 !important;
                    padding: 0 !important;
                    border-radius: 14px !important;
                    background-color: rgba(255, 255, 255, 0.5) !important;
                    backdrop-filter: blur(10px) !important;
                    -webkit-backdrop-filter: blur(10px) !important;
                    border: none !important;
                    box-shadow: none !important;
                }
                .ti-empty {
                    text-align: center !important;
                    color: #6E6E73 !important;
                    padding: 32px 16px !important;
                    margin: 0 !important;
                    font-size: 14px !important;
                    font-weight: 500 !important;
                    line-height: 1.4 !important;
                }
                table, thead, tbody, tr, th, td {
                    border: none !important;
                    outline: none !important;
                    box-shadow: none !important;
                    background-image: none !important;
                }
                table {
                    width: 100% !important;
                    table-layout: fixed !important;
                    border-collapse: collapse !important;
                    border-spacing: 0 !important;
                    margin: 0 !important;
                    padding: 0 !important;
                    text-align: left !important;
                }
                thead tr {
                    background-color: rgba(250, 250, 250, 0.6) !important;
                }
                th {
                    padding: 12px 16px !important;
                    font-size: 11px !important;
                    font-weight: 600 !important;
                    line-height: 1.3 !important;
                    text-transform: uppercase !important;
                    letter-spacing: 0.5px !important;
                    color: #6E6E73 !important;
                    vertical-align: middle !important;
                }
                td {
                    padding: 12px 16px !important;
                    vertical-align: middle !important;
                    min-width: 0 !important;
                }
                th:last-child, td:last-child {
                    width: 124px !important;
                    text-align: right !important;
                }
                .ti-row {
                    transition: background-color 0.2s cubic-bezier(0.16, 1, 0.3, 1) !important;
                }
                .ti-row:hover {
                    background-color: rgba(255, 255, 255, 0.8) !important;
                }
                .ti-tag {
                    appearance: none !important;
                    display: inline-flex !important;
                    align-items: center !important;
                    justify-content: center !important;
                    max-width: 100% !important;
                    font-weight: 600 !important;
                    font-size: 12px !important;
                    font-variant-numeric: tabular-nums !important;
                    line-height: 1.4 !important;
                    border-radius: 22px !important;
                    padding: 4px 12px !important;
                    margin: 0 !important;
                    cursor: pointer !important;
                    color: var(--tag-color, #374151) !important;
                    background-color: var(--tag-bg, rgba(243, 244, 246, 0.6)) !important;
                    border: 1px solid var(--tag-border, rgba(229, 231, 235, 0.8)) !important;
                    transition: transform 0.2s cubic-bezier(0.16, 1, 0.3, 1), background-color 0.2s ease, border-color 0.2s ease, color 0.2s ease, box-shadow 0.2s ease !important;
                    white-space: normal !important;
                    overflow-wrap: anywhere !important;
                    text-align: left !important;
                    letter-spacing: 0.3px !important;
                    text-transform: none !important;
                }
                .ti-tag:hover { transform: scale(1.02) !important; }
                .ti-tag:active { transform: scale(0.97) !important; }
                .ti-tag.is-copied {
                    color: #FFFFFF !important;
                    background-color: #15803D !important;
                    border-color: #166534 !important;
                    box-shadow: 0 2px 8px rgba(21, 128, 61, 0.28) !important;
                }
                .ti-btn {
                    appearance: none !important;
                    display: inline-flex !important;
                    align-items: center !important;
                    justify-content: center !important;
                    width: 92px !important;
                    min-width: 92px !important;
                    max-width: 92px !important;
                    height: 28px !important;
                    min-height: 28px !important;
                    max-height: 28px !important;
                    padding: 0 !important;
                    margin: 0 !important;
                    font-size: 11.5px !important;
                    font-weight: 600 !important;
                    line-height: 1 !important;
                    white-space: nowrap !important;
                    cursor: pointer !important;
                    border: none !important;
                    border-radius: 9999px !important;
                    background-color: #0071E3 !important;
                    color: #ffffff !important;
                    box-shadow: 0 2px 8px rgba(0, 113, 227, 0.2) !important;
                    transition: transform 0.2s cubic-bezier(0.16, 1, 0.3, 1), background-color 0.2s ease, box-shadow 0.2s ease !important;
                    text-transform: none !important;
                    letter-spacing: 0.2px !important;
                }
                .ti-btn:hover {
                    background-color: #0077ED !important;
                    box-shadow: 0 4px 12px rgba(0, 113, 227, 0.3) !important;
                    transform: translateY(-1px) !important;
                }
                .ti-btn:active { transform: scale(0.96) !important; }
                .ti-footer {
                    display: flex !important;
                    justify-content: space-between !important;
                    align-items: center !important;
                    gap: 8px !important;
                    flex-wrap: wrap !important;
                    padding: 4px 0 0 0 !important;
                    margin: 0 !important;
                }
                .ti-gear {
                    appearance: none !important;
                    display: inline-flex !important;
                    align-items: center !important;
                    justify-content: center !important;
                    height: 34px !important;
                    min-height: 34px !important;
                    padding: 0 16px !important;
                    margin: 0 !important;
                    font-size: 13px !important;
                    font-weight: 500 !important;
                    line-height: 1 !important;
                    cursor: pointer !important;
                    border: none !important;
                    border-radius: 9999px !important;
                    background-color: rgba(0, 0, 0, 0.05) !important;
                    color: #1D1D1F !important;
                    transition: transform 0.2s cubic-bezier(0.16, 1, 0.3, 1), background-color 0.2s ease !important;
                    white-space: nowrap !important;
                    text-transform: none !important;
                }
                .ti-gear:hover { background-color: rgba(0, 0, 0, 0.08) !important; }
                .ti-gear:active { transform: scale(0.96) !important; }
                .ti-close {
                    appearance: none !important;
                    display: inline-flex !important;
                    align-items: center !important;
                    justify-content: center !important;
                    height: 34px !important;
                    min-height: 34px !important;
                    padding: 0 20px !important;
                    margin: 0 !important;
                    font-size: 13px !important;
                    font-weight: 500 !important;
                    line-height: 1 !important;
                    cursor: pointer !important;
                    border: 1px solid rgba(0, 0, 0, 0.1) !important;
                    border-radius: 9999px !important;
                    background-color: #FFFFFF !important;
                    color: #1D1D1F !important;
                    transition: transform 0.2s cubic-bezier(0.16, 1, 0.3, 1), background-color 0.2s ease, border-color 0.2s ease !important;
                    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.02) !important;
                    white-space: nowrap !important;
                    text-transform: none !important;
                }
                .ti-close:hover {
                    background-color: #F5F5F7 !important;
                    border-color: rgba(0, 0, 0, 0.15) !important;
                }
                .ti-close:active { transform: scale(0.96) !important; }
                @media (pointer: coarse) {
                    .ti-tag {
                        min-height: 44px !important;
                        padding: 8px 14px !important;
                    }
                    .ti-btn {
                        height: 44px !important;
                        min-height: 44px !important;
                        max-height: none !important;
                    }
                    .ti-gear, .ti-close {
                        height: 44px !important;
                        min-height: 44px !important;
                    }
                }
                @media (max-width: 480px) {
                    .ti-mask {
                        padding: 12px !important;
                    }
                    .ti-modal {
                        padding: 16px !important;
                        gap: 12px !important;
                        max-height: calc(100vh - 24px) !important;
                        max-height: calc(100dvh - 24px) !important;
                    }
                    th, td {
                        padding: 10px 12px !important;
                    }
                    th:last-child, td:last-child {
                        width: 116px !important;
                    }
                }
                @media (prefers-reduced-motion: reduce) {
                    *, *::before, *::after {
                        animation: none !important;
                        scroll-behavior: auto !important;
                    }
                    .ti-row, .ti-tag, .ti-btn, .ti-gear, .ti-close {
                        transition: none !important;
                    }
                    .ti-tag:hover, .ti-tag:active,
                    .ti-btn:hover, .ti-btn:active,
                    .ti-gear:active, .ti-close:active {
                        transform: none !important;
                    }
                }
            `;
			shadow.appendChild(styleEl);

			const close = () => G.teardown();
			const onKeyDown = (e) => {
				if (e.key !== "Escape") return;
				e.preventDefault();
				e.stopPropagation();
				close();
			};
			document.addEventListener("keydown", onKeyDown, true);
			onTeardown(() =>
				document.removeEventListener("keydown", onKeyDown, true),
			);

			const overlay = Utils.createEl("div", {
				className: "ti-mask",
				parent: shadow,
				onClick: (e) => e.target === overlay && close(),
			});
			const modal = Utils.createEl("div", {
				className: "ti-modal",
				role: "dialog",
				"aria-modal": "true",
				"aria-label": "Tag Inspector",
				tabIndex: -1,
				parent: overlay,
			});
			const statusRegion = Utils.createEl("div", {
				className: "ti-sr",
				role: "status",
				"aria-live": "polite",
				"aria-atomic": "true",
				parent: modal,
			});
			const container = Utils.createEl("div", {
				className: "ti-body",
				parent: modal,
			});
			if (!tags.length)
				Utils.createEl("div", {
					className: "ti-empty",
					parent: container,
					text: "No Google Tags found on this page.",
				});
			else {
				const table = Utils.createEl("table", { parent: container });
				const thead = Utils.createEl("thead", { parent: table });
				const headRow = Utils.createEl("tr", { parent: thead });
				Utils.createEl("th", { parent: headRow, text: "Tag ID" });
				Utils.createEl("th", { parent: headRow, text: "Action" });
				const tbody = Utils.createEl("tbody", { parent: table });
				tags.forEach((tag) => {
					const prefix = tag.split("-")[0];
					const meta =
						TagInspector.CONFIG[prefix] || TagInspector.CONFIG.DEF;
					const row = Utils.createEl("tr", {
						className: "ti-row",
						parent: tbody,
					});
					const tdTag = Utils.createEl("td", { parent: row });
					const tagBtn = Utils.createEl("button", {
						type: "button",
						parent: tdTag,
						className: "ti-tag",
						text: tag,
						title: "Click to copy",
						style: `--tag-color: ${meta.color}; --tag-bg: ${meta.bg}; --tag-border: ${meta.border};`,
					});
					Utils.setupCopy(tagBtn, tag, statusRegion);
					const tdAction = Utils.createEl("td", { parent: row });
					Utils.createEl("button", {
						type: "button",
						parent: tdAction,
						className: "ti-btn",
						text: meta.label,
						onClick: () =>
							window.open(
								prefix === "AW"
									? `https://adwords.corp.google.com/aw_internalops/go?conversiontrackingid=${tag.slice(3)}`
									: `https://tagmanager-ics.corp.google.com/home?q=${encodeURIComponent(tag)}`,
								"_blank",
							),
					});
				});
			}
			const footer = Utils.createEl("div", {
				className: "ti-footer",
				parent: modal,
			});
			Utils.createEl("button", {
				type: "button",
				parent: footer,
				className: "ti-gear",
				text: "Gearloose ↗",
				onClick: () =>
					window.open(
						`https://gearloose.corp.google.com/#/search?q=${encodeURIComponent(location.host)}&tab=merchants`,
						"_blank",
					),
			});
			Utils.createEl("button", {
				type: "button",
				parent: footer,
				className: "ti-close",
				text: "Close",
				onClick: close,
			});
			modal.focus({ preventScroll: true });
		},
	};
	// ============================================================================
	// SECTION 4: BOOTSTRAP
	// ============================================================================
	const start = () => {
		try {
			TagInspector.init();
		} catch (err) {
			console.error("Omnitool error:", err);
			if (!tornDown) G.loader?.warn?.("TagInspector failed", 2500);
		}
	};
	if (document.readyState === "loading") {
		const readyTask = G.loader?.start?.("Loading TagInspector");
		const onReady = () => {
			readyTask?.stop();
			start();
		};
		document.addEventListener("DOMContentLoaded", onReady, { once: true });
		onTeardown(() => {
			readyTask?.stop();
			document.removeEventListener("DOMContentLoaded", onReady);
		});
	} else {
		start();
	}
})();
