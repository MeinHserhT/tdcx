(() => {
	"use strict";
	// ============================================================================
	// SECTION 1: GLOBAL LIFECYCLE & TEARDOWN REGISTRY
	// ============================================================================
	const G = window.__OMNITOOL__ ||= {};
	try {
		G.teardown?.();
	} catch (e) {
		console.warn("Omnitool: previous cleanup failed", e);
	}
	const cleanups = [];
	const onTeardown = fn => cleanups.push(fn);
	G.teardown = () => {
		for (; cleanups.length;) try {
			cleanups.pop()();
		} catch (e) {
			console.warn("Omnitool: cleanup error", e);
		}
	};
	// ============================================================================
	// SECTION 2: TRUSTED TYPES SECURITY LAYER
	// ============================================================================
	const toSafeHTML = html => {
		if (!G.tt) {
			const pass = {
				createHTML: s => s
			};
			for (const name of ["omnitool", "default"]) try {
				G.tt ||= window.trustedTypes?.createPolicy?.(name, pass);
			} catch { }
			G.tt ||= window.trustedTypes?.defaultPolicy || pass;
		}
		return G.tt.createHTML(html);
	};
	// ============================================================================
	// SECTION 3: SHARED DOM & ASYNC UTILITY LIBRARY
	// ============================================================================
	const Utils = {
		sleep: ms => new Promise((resolve => setTimeout(resolve, ms))),
		$: (selector, parent = document) => parent.querySelector(selector),
		$$: (selector, parent = document) => [...parent.querySelectorAll(selector)],
		toSafeHTML,
		createEl(tag, { parent, onClick, style, text, html, ...props } = {}) {
			const el = document.createElement(tag);
			if (void 0 !== text) el.textContent = text;
			if (void 0 !== html) el.innerHTML = toSafeHTML(html);
			if (style) if ("string" === typeof style) el.style.cssText = style; else Object.assign(el.style, style);
			if (onClick) el.addEventListener("click", onClick);
			for (const [key, value] of Object.entries(props)) if (key.startsWith("data-")) el.setAttribute(key, value); else el[key] = value;
			if (parent) parent.appendChild(el);
			return el;
		},
		addStyle(id, cssText) {
			document.getElementById(id)?.remove();
			const styleEl = document.createElement("style");
			styleEl.id = id;
			styleEl.textContent = cssText;
			(document.head || document.documentElement).appendChild(styleEl);
		},
		waitForElement: (selector, timeout = 5e3) => new Promise(((resolve, reject) => {
			const existing = document.querySelector(selector);
			if (existing) return resolve(existing);
			const observer = new MutationObserver((() => {
				const found = document.querySelector(selector);
				if (found) {
					observer.disconnect();
					clearTimeout(timer);
					resolve(found);
				}
			}));
			observer.observe(document.documentElement, {
				childList: true,
				subtree: true
			});
			const timer = setTimeout((() => {
				observer.disconnect();
				reject(new Error(`Timeout waiting for: ${selector}`));
			}), timeout);
		})),
		setupCopy(element, text, successMsg = "✓ Copied!") {
			let timer;
			element.addEventListener("click", (async () => {
				try {
					await navigator.clipboard.writeText(text);
				} catch (err) {
					return console.error("Copy failed", err);
				}
				element.dataset.origText ||= element.textContent;
				element.textContent = successMsg;
				element.classList.add("is-copied");
				clearTimeout(timer);
				timer = setTimeout((() => {
					element.textContent = element.dataset.origText;
					element.classList.remove("is-copied");
				}), 1500);
			}));
		},
		escapeHtml: str => String(str ?? "").replace(/[&<>"']/g, (ch => ({
			"&": "&amp;",
			"<": "&lt;",
			">": "&gt;",
			'"': "&quot;",
			"'": "&#039;"
		}[ch]))),
		escapeRegExp: str => String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
	};
	const { $, $$ } = Utils;
	// ============================================================================
	// SECTION 4: TAG INSPECTOR MODULE (TagInspector)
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
            const tags = TagInspector.scanTags();
            $("#apple-gtag-overlay")?.remove();
            $("#ti-styles")?.remove();
            if (!$("#ti-font")) {
                const fontLink = document.createElement("link");
                fontLink.id = "ti-font";
                fontLink.rel = "stylesheet";
                fontLink.href =
                    "https://fonts.googleapis.com/css2?family=Exo+2:ital,wght@0,400;0,500;0,600;0,700;1,400&display=swap";
                (document.head || document.documentElement).appendChild(fontLink);
            }

            const host = document.createElement("ti-overlay");
            host.id = "apple-gtag-overlay";
            host.style.cssText =
                "all:initial !important;position:fixed !important;inset:0 !important;width:100vw !important;height:100vh !important;z-index:2147483647 !important;display:block !important;margin:0 !important;padding:0 !important;border:0 !important;background:transparent !important;pointer-events:auto !important;";
            (document.documentElement || document.body).appendChild(host);
            onTeardown(() => host.remove());

            const shadow = host.attachShadow({ mode: "open" });
            const styleEl = document.createElement("style");
            styleEl.textContent = `
                :host {
                    all: initial !important;
                    position: fixed !important;
                    inset: 0 !important;
                    width: 100vw !important;
                    height: 100vh !important;
                    z-index: 2147483647 !important;
                    display: block !important;
                    font-family: "Exo 2", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif !important;
                    font-size: 16px !important;
                    line-height: 1.4 !important;
                    color: #1D1D1F !important;
                    text-align: left !important;
                    direction: ltr !important;
                }
                *, *::before, *::after {
                    box-sizing: border-box !important;
                    font-family: "Exo 2", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif !important;
                }
                .ti-mask {
                    position: fixed !important;
                    inset: 0 !important;
                    width: 100vw !important;
                    height: 100vh !important;
                    margin: 0 !important;
                    padding: 16px !important;
                    background-color: rgba(0, 0, 0, 0.55) !important;
                    z-index: 2147483647 !important;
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
                    width: 90% !important;
                    max-width: 420px !important;
                    max-height: 80vh !important;
                    box-shadow: 0 12px 40px rgba(0, 0, 0, 0.08), 0 1px 3px rgba(0, 0, 0, 0.04) !important;
                    border: none !important;
                    display: flex !important;
                    flex-direction: column !important;
                    gap: 16px !important;
                }
                .ti-body {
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
                    color: #86868B !important;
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
                    color: #86868B !important;
                    vertical-align: middle !important;
                }
                td {
                    padding: 12px 16px !important;
                    vertical-align: middle !important;
                }
                th:last-child, td:last-child {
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
                    font-weight: 600 !important;
                    font-size: 12px !important;
                    line-height: 1.4 !important;
                    border-radius: 9999px !important;
                    padding: 4px 12px !important;
                    margin: 0 !important;
                    cursor: pointer !important;
                    transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1) !important;
                    white-space: nowrap !important;
                    letter-spacing: 0.3px !important;
                    text-transform: none !important;
                }
                .ti-tag:hover { transform: scale(1.02) !important; }
                .ti-tag:active { transform: scale(0.97) !important; }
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
                    transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1) !important;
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
                    transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1) !important;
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
                    transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1) !important;
                    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.02) !important;
                    white-space: nowrap !important;
                    text-transform: none !important;
                }
                .ti-close:hover {
                    background-color: #F5F5F7 !important;
                    border-color: rgba(0, 0, 0, 0.15) !important;
                }
                .ti-close:active { transform: scale(0.96) !important; }
            `;
            shadow.appendChild(styleEl);

            const overlay = Utils.createEl("div", {
                className: "ti-mask",
                parent: shadow,
                onClick: (e) => e.target === overlay && host.remove(),
            });
            const modal = Utils.createEl("div", {
                className: "ti-modal",
                parent: overlay,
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
                const table = Utils.createEl("table", {
                    parent: container,
                    html: "<thead><tr><th>Tag ID</th><th>Action</th></tr></thead>",
                });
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
                        parent: tdTag,
                        className: "ti-tag",
                        text: tag,
                        title: "Click to copy",
                        style: `color: ${meta.color} !important; background-color: ${meta.bg} !important; border: 1px solid ${meta.border} !important;`,
                    });
                    Utils.setupCopy(tagBtn, tag);
                    const tdAction = Utils.createEl("td", { parent: row });
                    Utils.createEl("button", {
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
                parent: footer,
                className: "ti-close",
                text: "Close",
                onClick: () => host.remove(),
            });
        },
    };
	// ============================================================================
	// SECTION 10: CONTEXT-AWARE ROUTER & BOOTSTRAP DISPATCHER
	// ============================================================================
	const pickFeature = () => "chrome-extension:" === location.protocol ? QPlusAutomator : location.host.includes("casemon2.corp") ? Dash : location.host.includes("cases.connect") ? CasesConnect : location.host.includes("adwords.corp") ? AdWords : TagInspector;
	const start = () => Promise.resolve().then((() => pickFeature().init())).catch((err => console.error("Omnitool error:", err)));
	"loading" === document.readyState ? document.addEventListener("DOMContentLoaded", start, {
		once: true
	}) : start();
})();
