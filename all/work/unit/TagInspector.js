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
		if (tornDown) return;
		tornDown = true;
		for (; cleanups.length; )
			try {
				cleanups.pop()();
			} catch (e) {
				console.warn("Omnitool: cleanup error", e);
			}
	};
	// ============================================================================
	// SECTION 2: DOM & CLIPBOARD HELPERS
	// ============================================================================
	const createEl = (tag, { parent, onClick, style, text, ...props } = {}) => {
		const el = document.createElement(tag);
		if (text !== undefined) el.textContent = text;
		if (style) el.style.cssText = style;
		if (onClick) el.addEventListener("click", onClick);
		for (const [key, value] of Object.entries(props)) {
			if (key.startsWith("aria-") || key === "role")
				el.setAttribute(key, value);
			else el[key] = value;
		}
		if (parent) parent.appendChild(el);
		return el;
	};
	const copyText = async (text, shadow) => {
		try {
			if (navigator.clipboard?.writeText) {
				await navigator.clipboard.writeText(text);
				return true;
			}
		} catch {}
		const activeInShadow = shadow?.activeElement;
		const ta = document.createElement("textarea");
		ta.value = text;
		ta.setAttribute("readonly", "");
		ta.style.cssText =
			"position:fixed;top:-9999px;left:-9999px;opacity:0;pointer-events:none;";
		(document.body || document.documentElement).appendChild(ta);
		let ok = false;
		try {
			ta.focus({ preventScroll: true });
			ta.select();
			ok = document.execCommand("copy");
		} catch {
			ok = false;
		} finally {
			ta.remove();
			if (
				activeInShadow?.isConnected &&
				typeof activeInShadow.focus === "function"
			) {
				try {
					activeInShadow.focus({ preventScroll: true });
				} catch {}
			}
		}
		return ok;
	};
	const setupCopy = (
		element,
		text,
		statusEl,
		shadow,
		successMsg = "✓ Copied!",
	) => {
		let timer;
		onTeardown(() => clearTimeout(timer));
		element.addEventListener("click", async () => {
			const ok = await copyText(text, shadow);
			if (tornDown) return;
			element.dataset.origText ||= element.textContent;
			const statusText = ok ? `Copied ${text}` : "Copy failed";
			if (!ok) console.error("Copy failed");
			element.textContent = ok ? successMsg : "Copy failed";
			element.classList.toggle("is-copied", ok);
			if (statusEl) statusEl.textContent = statusText;
			clearTimeout(timer);
			timer = setTimeout(() => {
				element.textContent = element.dataset.origText;
				element.classList.remove("is-copied");
				if (statusEl?.textContent === statusText)
					statusEl.textContent = "";
			}, 1500);
		});
	};
	// ============================================================================
	// SECTION 3: TAG INSPECTOR MODULE (TagInspector)
	// ============================================================================
	const CONFIG = {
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
	};
	const TAG_RE =
		/(?<![A-Za-z0-9_-])(GTM-[A-Z0-9]{4,10}|G-[A-Z0-9]{6,12}|AW-\d{7,12})(?![A-Za-z0-9_-])/g;
	const scanTags = () => {
		const set = new Set();
		const scan = (s) => s?.match(TAG_RE)?.forEach((t) => set.add(t));
		for (const s of document.scripts || []) scan(s.outerHTML);
		performance
			?.getEntriesByType?.("resource")
			?.forEach((r) => scan(r.name));
		const prio = (t) => CONFIG[t.split("-")[0]]?.prio ?? 4;
		return [...set].sort(
			(a, b) => prio(a) - prio(b) || a.localeCompare(b),
		);
	};
	const init = () => {
		window.__TDCX_FEATURE__ = "TagInspector";
		const tags = scanTags();
		const prevFocus = document.activeElement;
		document.getElementById("apple-gtag-overlay")?.remove();
		// Keep font stylesheet in Light DOM so @font-face resolves inside Shadow DOM.
		document.getElementById("ti-font")?.remove();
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
                *, *::before, *::after { box-sizing: border-box; font-family: inherit; }
                .ti-sr {
                    position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;
                    overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0;
                }
                .ti-mask {
                    position: fixed; inset: 0; width: 100%; height: 100%; margin: 0; padding: 16px;
                    background-color: rgba(0, 0, 0, 0.55);
                    display: flex; align-items: center; justify-content: center;
                }
                .ti-modal {
                    background-color: rgba(255, 255, 255, 0.85);
                    backdrop-filter: blur(25px); -webkit-backdrop-filter: blur(25px);
                    border-radius: 20px; padding: 24px; margin: 0;
                    width: 100%; max-width: 420px; max-height: 80vh;
                    box-shadow: 0 12px 40px rgba(0, 0, 0, 0.08), 0 1px 3px rgba(0, 0, 0, 0.04);
                    border: none; display: flex; flex-direction: column; gap: 16px;
                }
                .ti-modal:focus { outline: none; }
                button:focus-visible { outline: 2px solid #0071E3; outline-offset: 2px; }
                .ti-body {
                    flex: 1 1 auto; min-height: 0; overflow-y: auto; overflow-x: hidden;
                    max-height: 50vh; margin: 0; padding: 0; border-radius: 14px;
                    background-color: rgba(255, 255, 255, 0.5); border: none; box-shadow: none;
                }
                .ti-empty {
                    text-align: center; color: #6E6E73; padding: 32px 16px; margin: 0;
                    font-size: 14px; font-weight: 500; line-height: 1.4;
                }
                table, thead, tbody, tr, th, td {
                    border: none; outline: none; box-shadow: none; background-image: none;
                }
                table {
                    width: 100%; table-layout: fixed; border-collapse: collapse;
                    border-spacing: 0; margin: 0; padding: 0; text-align: left;
                }
                thead tr { background-color: rgba(250, 250, 250, 0.6); }
                th {
                    padding: 12px 16px; font-size: 11px; font-weight: 600; line-height: 1.3;
                    text-transform: uppercase; letter-spacing: 0.5px; color: #6E6E73; vertical-align: middle;
                }
                td { padding: 12px 16px; vertical-align: middle; min-width: 0; }
                th:last-child, td:last-child { width: 124px; text-align: right; }
                .ti-row { transition: background-color 0.2s cubic-bezier(0.16, 1, 0.3, 1); }
                .ti-row:hover { background-color: rgba(255, 255, 255, 0.8); }
                .ti-tag {
                    appearance: none; display: inline-flex; align-items: center; justify-content: center;
                    max-width: 100%; font-weight: 600; font-size: 12px; font-variant-numeric: tabular-nums;
                    line-height: 1.4; border-radius: 22px; padding: 4px 12px; margin: 0; cursor: pointer;
                    color: var(--tag-color, #374151);
                    background-color: var(--tag-bg, rgba(243, 244, 246, 0.6));
                    border: 1px solid var(--tag-border, rgba(229, 231, 235, 0.8));
                    transition: transform 0.2s cubic-bezier(0.16, 1, 0.3, 1), background-color 0.2s ease, border-color 0.2s ease, color 0.2s ease, box-shadow 0.2s ease;
                    white-space: normal; overflow-wrap: anywhere; text-align: left;
                    letter-spacing: 0.3px; text-transform: none;
                }
                .ti-tag:hover { transform: scale(1.02); }
                .ti-tag:active { transform: scale(0.97); }
                .ti-tag.is-copied {
                    color: #FFFFFF; background-color: #15803D; border-color: #166534;
                    box-shadow: 0 2px 8px rgba(21, 128, 61, 0.28);
                }
                .ti-btn {
                    appearance: none; display: inline-flex; align-items: center; justify-content: center;
                    width: 92px; height: 28px; padding: 0; margin: 0;
                    font-size: 11.5px; font-weight: 600; line-height: 1; white-space: nowrap;
                    cursor: pointer; border: none; border-radius: 9999px;
                    background-color: #0071E3; color: #ffffff;
                    box-shadow: 0 2px 8px rgba(0, 113, 227, 0.2);
                    transition: transform 0.2s cubic-bezier(0.16, 1, 0.3, 1), background-color 0.2s ease, box-shadow 0.2s ease;
                    text-transform: none; letter-spacing: 0.2px;
                }
                .ti-btn:hover {
                    background-color: #0077ED; box-shadow: 0 4px 12px rgba(0, 113, 227, 0.3);
                    transform: translateY(-1px);
                }
                .ti-btn:active { transform: scale(0.96); }
                .ti-footer {
                    display: flex; justify-content: space-between; align-items: center;
                    gap: 8px; flex-wrap: wrap; padding: 4px 0 0 0; margin: 0;
                }
                .ti-footer button {
                    appearance: none; display: inline-flex; align-items: center; justify-content: center;
                    height: 34px; margin: 0; font-size: 13px; font-weight: 500; line-height: 1;
                    cursor: pointer; border-radius: 9999px; color: #1D1D1F;
                    white-space: nowrap; text-transform: none;
                }
                .ti-footer button:active { transform: scale(0.96); }
                .ti-gear {
                    padding: 0 16px; border: none; background-color: rgba(0, 0, 0, 0.05);
                    transition: transform 0.2s cubic-bezier(0.16, 1, 0.3, 1), background-color 0.2s ease;
                }
                .ti-gear:hover { background-color: rgba(0, 0, 0, 0.08); }
                .ti-close {
                    padding: 0 20px; border: 1px solid rgba(0, 0, 0, 0.1);
                    background-color: #FFFFFF; box-shadow: 0 2px 6px rgba(0, 0, 0, 0.02);
                    transition: transform 0.2s cubic-bezier(0.16, 1, 0.3, 1), background-color 0.2s ease, border-color 0.2s ease;
                }
                .ti-close:hover { background-color: #F5F5F7; border-color: rgba(0, 0, 0, 0.15); }
                @media (pointer: coarse) {
                    .ti-tag { min-height: 44px; padding: 8px 14px; }
                    .ti-btn, .ti-footer button { height: 44px; }
                }
                @media (max-width: 480px) {
                    .ti-mask { padding: 12px; }
                    .ti-modal {
                        padding: 16px; gap: 12px;
                        max-height: calc(100vh - 24px); max-height: calc(100dvh - 24px);
                    }
                    th, td { padding: 10px 12px; }
                    th:last-child, td:last-child { width: 116px; }
                }
                @media (prefers-reduced-motion: reduce) {
                    *, *::before, *::after { animation: none; scroll-behavior: auto; }
                    .ti-row, .ti-tag, .ti-btn, .ti-gear, .ti-close { transition: none; }
                    .ti-tag:hover, .ti-tag:active, .ti-btn:hover, .ti-btn:active,
                    .ti-footer button:active { transform: none; }
                }
            `;
		shadow.appendChild(styleEl);

		const close = () => G.teardown();
		const overlay = createEl("div", {
			className: "ti-mask",
			parent: shadow,
			onClick: (e) => e.target === overlay && close(),
		});
		const modal = createEl("div", {
			className: "ti-modal",
			role: "dialog",
			"aria-modal": "true",
			"aria-label": "Tag Inspector",
			tabIndex: -1,
			parent: overlay,
		});
		const statusRegion = createEl("div", {
			className: "ti-sr",
			role: "status",
			"aria-live": "polite",
			"aria-atomic": "true",
			parent: modal,
		});
		const container = createEl("div", {
			className: "ti-body",
			parent: modal,
		});
		if (!tags.length)
			createEl("div", {
				className: "ti-empty",
				parent: container,
				text: "No Google Tags found on this page.",
			});
		else {
			const table = createEl("table", { parent: container });
			const thead = createEl("thead", { parent: table });
			const headRow = createEl("tr", { parent: thead });
			createEl("th", { parent: headRow, text: "Tag ID" });
			createEl("th", { parent: headRow, text: "Action" });
			const tbody = createEl("tbody", { parent: table });
			tags.forEach((tag) => {
				const prefix = tag.split("-")[0];
				const meta = CONFIG[prefix];
				const row = createEl("tr", {
					className: "ti-row",
					parent: tbody,
				});
				const tdTag = createEl("td", { parent: row });
				const tagBtn = createEl("button", {
					type: "button",
					parent: tdTag,
					className: "ti-tag",
					text: tag,
					title: "Click to copy",
					style: `--tag-color: ${meta.color}; --tag-bg: ${meta.bg}; --tag-border: ${meta.border};`,
				});
				setupCopy(tagBtn, tag, statusRegion, shadow);
				const tdAction = createEl("td", { parent: row });
				createEl("button", {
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
							"noopener,noreferrer",
						),
				});
			});
		}
		const footer = createEl("div", {
			className: "ti-footer",
			parent: modal,
		});
		createEl("button", {
			type: "button",
			parent: footer,
			className: "ti-gear",
			text: "Gearloose ↗",
			onClick: () =>
				window.open(
					`https://gearloose.corp.google.com/#/search?q=${encodeURIComponent(location.host)}&tab=merchants`,
					"_blank",
					"noopener,noreferrer",
				),
		});
		createEl("button", {
			type: "button",
			parent: footer,
			className: "ti-close",
			text: "Close",
			onClick: close,
		});

		const onKeyDown = (e) => {
			if (e.key === "Escape") {
				e.preventDefault();
				e.stopPropagation();
				close();
				return;
			}
			if (e.key !== "Tab") return;
			const focusables = [
				...shadow.querySelectorAll("button:not([disabled])"),
			];
			if (!focusables.length) return;
			const first = focusables[0];
			const last = focusables[focusables.length - 1];
			const cur = shadow.activeElement;
			if (e.shiftKey) {
				if (!cur || cur === first || cur === modal) {
					e.preventDefault();
					last.focus();
				}
			} else if (!cur || cur === last) {
				e.preventDefault();
				first.focus();
			}
		};
		document.addEventListener("keydown", onKeyDown, true);
		onTeardown(() =>
			document.removeEventListener("keydown", onKeyDown, true),
		);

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
		(document.documentElement || document.body).appendChild(host);
		modal.focus({ preventScroll: true });
	};
	// ============================================================================
	// SECTION 4: BOOTSTRAP
	// ============================================================================
	const start = () => {
		try {
			init();
		} catch (err) {
			console.error("Omnitool error:", err);
			const wasActive = !tornDown;
			G.teardown();
			if (wasActive) G.loader?.warn?.("TagInspector failed", 2500);
		}
	};
	if (document.readyState === "loading") {
		const readyTask = G.loader?.start?.("Loading TagInspector");
		const onReady = () => {
			readyTask?.stop?.();
			start();
		};
		document.addEventListener("DOMContentLoaded", onReady, { once: true });
		onTeardown(() => {
			readyTask?.stop?.();
			document.removeEventListener("DOMContentLoaded", onReady);
		});
	} else {
		start();
	}
})();
