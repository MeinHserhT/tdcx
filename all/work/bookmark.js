(() => {
    "use strict";

    /* ============================================================
     * SHARED CORE
     * ============================================================ */
    const host = location.hostname.toLowerCase();
    const isDashHost = host === "casemon2.corp.google.com";
    const isAdwordsHost = host === "adwords.corp.google.com";
    const isScreenshotHost = host === "screenshot.corp.google.com";

    const G = (window.__OMNITOOL__ ||= {});
    if (
        !isDashHost &&
        !isScreenshotHost &&
        G.loadingAt &&
        Date.now() - G.loadingAt < 10000
    )
        return;

    try {
        G.teardown?.();
    } catch (e) {
        console.warn("Omnitool: cleanup failed", e);
    }
    try {
        G.loader?.clear?.();
    } catch {}

    const $ = (s, p = document) => p.querySelector(s);
    const $$ = (s, p = document) => [...p.querySelectorAll(s)];
    const esc = (s) =>
        String(s ?? "").replace(
            /[&<>"']/g,
            (c) =>
                ({
                    "&": "&amp;",
                    "<": "&lt;",
                    ">": "&gt;",
                    '"': "&quot;",
                    "'": "&#039;",
                })[c],
        );
    const mountPoint = () => document.head || document.documentElement;
    const getProfileLdap = () =>
        $("[alt='profile photo']")?.src?.match(/photos\/([^/?]+)/)?.[1] || "";

    // One Trusted Types policy for BOTH innerHTML (Dash) and script src (Loader);
    // created lazily so modules that don't use HTML/script sinks never trigger trusted-types CSP checks.
    const getTT = () => {
        if (G.tt?.createHTML && G.tt?.createScriptURL) return G.tt;
        const pass = { createHTML: (s) => s, createScriptURL: (s) => s };
        let policy = null;
        if (window.trustedTypes?.createPolicy) {
            for (const name of [
                "omnitool",
                `omnitool-${Date.now()}`,
                "default",
            ]) {
                try {
                    policy = window.trustedTypes.createPolicy(name, pass);
                    break;
                } catch {}
            }
        }
        return (G.tt = policy || pass);
    };
    const toSafeHTML = (html) => getTT().createHTML(html);
    const toSafeURL = (url) => getTT().createScriptURL(url);
    const makeWait = () => {
        let timer = null;
        let resolve = null;
        return {
            wait: (ms) =>
                new Promise((r) => {
                    resolve = r;
                    timer = setTimeout(() => {
                        resolve = null;
                        r();
                    }, ms);
                }),
            cancel: () => {
                clearTimeout(timer);
                timer = null;
                resolve?.();
                resolve = null;
            },
        };
    };

    // Every module registers its own cleanup; G.teardown runs all of them
    const cleanups = [];
    G.teardown = () => {
        while (cleanups.length) {
            try {
                cleanups.pop()();
            } catch (e) {
                console.warn("Omnitool: module cleanup failed", e);
            }
        }
    };

    // Shared precision circle loader for all bookmarklet modules and loaded units (window.__OMNITOOL__.loader)
    const createLoaderUI = (
        initialLabel = "Loading",
        initialBottom = 20,
        initialMode = "loading",
    ) => {
        $("#omnitool-loader-status")?.remove();
        const SVG_NS = "http://www.w3.org/2000/svg";
        const reducedMotion = Boolean(
            window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches,
        );
        const spinAnims = [];
        const iconAnims = [];
        const rootAnims = [];

        const runAnim = (list, node, frames, opts) => {
            if (typeof node?.animate !== "function") return null;
            try {
                const a = node.animate(frames, opts);
                if (!a) return null;
                list.push(a);
                return a;
            } catch {
                return null;
            }
        };
        const stopList = (list) => {
            while (list.length) {
                try {
                    list.pop().cancel();
                } catch {}
            }
        };
        const svgEl = (tag, attrs = {}, parent) => {
            const n = document.createElementNS(SVG_NS, tag);
            for (const [k, v] of Object.entries(attrs))
                n.setAttribute(k, String(v));
            parent?.appendChild(n);
            return n;
        };
        const centerGroup = (parent, hidden = false) => {
            const g = svgEl("g", {}, parent);
            g.style.transformOrigin = "14px 14px";
            g.style.transformBox = "view-box";
            if (hidden) g.style.opacity = "0";
            return g;
        };
        const addSvg = (parent, specs) =>
            specs.map(([tag, attrs]) => svgEl(tag, attrs, parent));

        const root = document.createElement("div");
        root.id = "omnitool-loader-status";
        root.setAttribute("role", "status");
        root.setAttribute("aria-live", "polite");
        root.setAttribute("aria-label", initialLabel || "Loading");
        root.style.cssText = `all:initial;position:fixed;bottom:${initialBottom}px;left:20px;z-index:2147483647;display:block;width:36px;height:36px;pointer-events:none;user-select:none;transition:bottom 180ms cubic-bezier(0.16, 1, 0.3, 1);`;

        // Shadow DOM isolates spinner transforms from host !important CSS without injecting CSP-blocked <style> tags.
        const container =
            typeof root.attachShadow === "function"
                ? root.attachShadow({ mode: "open" })
                : root;
        const badge = document.createElement("div");
        badge.style.cssText =
            "box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;width:36px;height:36px;border-radius:50%;background-color:rgba(255,255,255,0.94);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);border:1px solid rgba(15,23,42,0.1);box-shadow:0 4px 12px rgba(15,23,42,0.12),0 1px 2px rgba(15,23,42,0.06);transition:background-color 180ms ease,border-color 180ms ease,box-shadow 180ms ease;";
        container.appendChild(badge);

        const svg = svgEl(
            "svg",
            { width: 24, height: 24, viewBox: "0 0 28 28", "aria-hidden": "true" },
            badge,
        );
        svg.style.cssText =
            "display:block;width:24px;height:24px;min-width:24px;min-height:24px;overflow:visible;";

        const spinGroup = svgEl("g", {}, svg);
        spinGroup.style.transition = "opacity 160ms ease";
        svgEl("circle", { cx: 14, cy: 14, r: 10, fill: "none", stroke: "rgba(24,24,27,0.09)", "stroke-width": 1.8 }, spinGroup);
        const outerWrap = centerGroup(spinGroup);
        const outerArc = svgEl("circle", { cx: 14, cy: 14, r: 10, fill: "none", stroke: "#18181B", "stroke-width": 2.2, "stroke-linecap": "round", "stroke-dasharray": "22 41", "stroke-dashoffset": 0 }, outerWrap);
        const innerWrap = centerGroup(spinGroup);
        svgEl("circle", { cx: 14, cy: 14, r: 5.4, fill: "none", stroke: "#71717A", "stroke-width": 1.65, "stroke-linecap": "round", "stroke-dasharray": "7.5 9.46" }, innerWrap);
        svgEl("circle", { cx: 14, cy: 14, r: 1.35, fill: "#18181B" }, spinGroup);

        const doneGroup = centerGroup(svg, true);
        addSvg(doneGroup, [
            ["circle", { cx: 14, cy: 14, r: 9.5, fill: "rgba(22,163,74,0.1)", stroke: "#16A34A", "stroke-width": 1.8 }],
            ["path", { d: "M9.8 14.3 L12.7 17.2 L18.4 11.2", fill: "none", stroke: "#15803D", "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round" }],
        ]);

        const warnGroup = centerGroup(svg, true);
        addSvg(warnGroup, [
            ["circle", { cx: 14, cy: 14, r: 9.5, fill: "rgba(217,119,6,0.1)", stroke: "#D97706", "stroke-width": 1.8 }],
            ["line", { x1: 14, y1: 9.2, x2: 14, y2: 14.8, stroke: "#B45309", "stroke-width": 2, "stroke-linecap": "round" }],
            ["circle", { cx: 14, cy: 18.2, r: 1.15, fill: "#B45309" }],
        ]);

        (document.body || document.documentElement).appendChild(root);

        if (!reducedMotion) {
            runAnim(
                rootAnims,
                badge,
                [
                    { opacity: 0, transform: "translateY(8px) scale(0.9)" },
                    { opacity: 1, transform: "translateY(0) scale(1)" },
                ],
                { duration: 200, easing: "cubic-bezier(0.16, 1, 0.3, 1)" },
            );
        }

        let mode = null;
        let removing = false;
        let exitTimer = null;

        const stopSpin = () => stopList(spinAnims);

        // Active spinner always circles (even under prefers-reduced-motion) so loading never looks stuck.
        const startSpinAnims = () => {
            if (
                spinAnims.length === 3 &&
                spinAnims.every((a) => a.playState === "running")
            )
                return;
            stopSpin();
            runAnim(
                spinAnims,
                outerWrap,
                [
                    { transform: "rotate(-90deg)" },
                    { transform: "rotate(30deg)" },
                    { transform: "rotate(150deg)" },
                    { transform: "rotate(270deg)" },
                ],
                { duration: 1800, iterations: Infinity, easing: "linear" },
            );
            runAnim(
                spinAnims,
                outerArc,
                [
                    { strokeDasharray: "6 57", strokeDashoffset: "0px" },
                    { strokeDasharray: "40 23", strokeDashoffset: "-14px", offset: 0.5 },
                    { strokeDasharray: "6 57", strokeDashoffset: "-62.83px" },
                ],
                { duration: 1350, iterations: Infinity, easing: "cubic-bezier(0.42, 0, 0.2, 1)" },
            );
            runAnim(
                spinAnims,
                innerWrap,
                [
                    { transform: "rotate(360deg)" },
                    { transform: "rotate(240deg)" },
                    { transform: "rotate(120deg)" },
                    { transform: "rotate(0deg)" },
                ],
                { duration: 1500, iterations: Infinity, easing: "cubic-bezier(0.45, 0.05, 0.55, 0.95)" },
            );
        };

        const MODES = {
            loading: {
                group: spinGroup,
                fallback: "Loading",
                bg: "rgba(255,255,255,0.94)",
                border: "rgba(15,23,42,0.1)",
                shadow: "0 4px 12px rgba(15,23,42,0.12),0 1px 2px rgba(15,23,42,0.06)",
            },
            done: {
                group: doneGroup,
                fallback: "Done",
                bg: "rgba(240,253,244,0.96)",
                border: "rgba(22,163,74,0.38)",
                shadow: "0 4px 12px rgba(21,128,61,0.16),0 1px 2px rgba(21,128,61,0.08)",
            },
            warn: {
                group: warnGroup,
                fallback: "Warning",
                bg: "rgba(255,251,235,0.96)",
                border: "rgba(217,119,6,0.4)",
                shadow: "0 4px 12px rgba(180,83,9,0.16),0 1px 2px rgba(180,83,9,0.08)",
            },
        };

        const setBottom = (px) => {
            if (!removing) root.style.bottom = `${px}px`;
        };

        const setMode = (nextMode, label) => {
            if (removing) return;
            const key = MODES[nextMode] ? nextMode : "loading";
            const cfg = MODES[key];
            root.setAttribute("aria-label", label || cfg.fallback);
            if (mode === key) return;
            const prevMode = mode;
            mode = key;
            stopList(iconAnims);
            if (key === "loading") startSpinAnims();
            else stopSpin();
            spinGroup.style.opacity = key === "loading" ? "1" : "0";
            doneGroup.style.opacity = key === "done" ? "1" : "0";
            warnGroup.style.opacity = key === "warn" ? "1" : "0";
            if (key !== "loading" && prevMode !== null && !reducedMotion) {
                runAnim(
                    iconAnims,
                    cfg.group,
                    [
                        { opacity: 0, transform: "scale(0.8)" },
                        { opacity: 1, transform: "scale(1)" },
                    ],
                    { duration: 180, easing: "cubic-bezier(0.16, 1, 0.3, 1)" },
                );
            }
            badge.style.backgroundColor = cfg.bg;
            badge.style.borderColor = cfg.border;
            badge.style.boxShadow = cfg.shadow;
        };

        setMode(initialMode, initialLabel);

        const destroyNow = () => {
            removing = true;
            clearTimeout(exitTimer);
            exitTimer = null;
            stopSpin();
            stopList(iconAnims);
            stopList(rootAnims);
            root.remove();
        };

        const remove = (onDone) => {
            if (removing) return;
            removing = true;
            root.removeAttribute("id");
            let cleaned = false;
            const finish = () => {
                if (cleaned) return;
                cleaned = true;
                destroyNow();
                onDone?.();
            };
            if (
                reducedMotion ||
                !root.isConnected ||
                typeof badge.animate !== "function"
            )
                return finish();
            stopList(rootAnims);
            const exitAnim = runAnim(
                rootAnims,
                badge,
                [
                    { opacity: 1, transform: "translateY(0) scale(1)" },
                    { opacity: 0, transform: "translateY(4px) scale(0.88)" },
                ],
                {
                    duration: 180,
                    easing: "cubic-bezier(0.4, 0, 1, 1)",
                    fill: "forwards",
                },
            );
            if (!exitAnim) return finish();
            exitAnim.onfinish = finish;
            exitTimer = setTimeout(finish, 240);
        };

        return { root, setBottom, setMode, remove, destroyNow };
    };

    const createLoaderManager = () => {
        const tasks = new Map();
        let nextToken = 1;
        let ui = null;
        let exitingUi = null;
        let dismissTimer = null;
        let terminalOwner = null;

        const computeBottom = () => {
            let bottom = 20;
            const vh =
                window.innerHeight || document.documentElement.clientHeight || 0;
            if (!vh) return bottom;
            for (const sel of ["#qm-panel", "#gpt-aw-container"]) {
                const node = $(sel);
                if (!node || !node.isConnected) continue;
                const r = node.getBoundingClientRect();
                if (r.width <= 0 || r.height <= 0 || r.top < 80) continue;
                if (r.left < 100 && r.bottom > vh - 120) {
                    bottom = Math.max(bottom, Math.round(vh - r.top + 10));
                }
            }
            return Math.min(bottom, Math.max(20, vh - 56));
        };

        const getActiveEntry = () => {
            let latest = null;
            for (const entry of tasks.values()) {
                if (entry.active) latest = entry;
            }
            return latest;
        };

        const clearDismiss = () => {
            clearTimeout(dismissTimer);
            dismissTimer = null;
            terminalOwner = null;
        };

        const hideUI = () => {
            clearDismiss();
            if (!ui) return;
            const prev = ui;
            ui = null;
            exitingUi?.destroyNow();
            exitingUi = prev;
            prev.remove(() => {
                if (exitingUi === prev) exitingUi = null;
            });
        };

        const ensureUI = (label, mode = "loading") => {
            clearDismiss();
            exitingUi?.destroyNow();
            exitingUi = null;
            const bottom = computeBottom();
            if (!ui || !ui.root.isConnected) {
                ui?.destroyNow();
                ui = createLoaderUI(label, bottom, mode);
            } else {
                ui.setBottom(bottom);
                ui.setMode(mode, label);
            }
        };

        const syncActive = () => {
            const active = getActiveEntry();
            if (active) ensureUI(active.label, "loading");
            else hideUI();
        };

        const showTerminal = (kind, label, delay, ownerToken = null) => {
            if (getActiveEntry()) {
                syncActive();
                return;
            }
            ensureUI(label, kind);
            terminalOwner = ownerToken;
            dismissTimer = setTimeout(() => {
                dismissTimer = null;
                terminalOwner = null;
                hideUI();
            }, delay);
        };

        const dropTask = (token) => {
            const entry = tasks.get(token);
            if (!entry) return null;
            tasks.delete(token);
            return entry;
        };

        const start = (label = "Loading") => {
            const token = nextToken++;
            const entry = { label: label || "Loading", active: true };
            tasks.set(token, entry);
            syncActive();

            return {
                update(nextLabel) {
                    const cur = tasks.get(token);
                    if (!cur) return;
                    if (nextLabel !== undefined) cur.label = nextLabel;
                    if (cur.active) syncActive();
                },
                pause() {
                    const cur = tasks.get(token);
                    if (!cur || !cur.active) return;
                    cur.active = false;
                    syncActive();
                },
                resume(nextLabel) {
                    const cur = tasks.get(token);
                    if (!cur) return;
                    if (nextLabel !== undefined) cur.label = nextLabel;
                    cur.active = true;
                    syncActive();
                },
                reposition() {
                    if (ui?.root?.isConnected) ui.setBottom(computeBottom());
                },
                done(msg, delay = 850) {
                    if (!dropTask(token)) return;
                    showTerminal("done", msg || entry.label, delay, token);
                },
                warn(msg, delay = 2500) {
                    if (!dropTask(token)) return;
                    showTerminal("warn", msg || entry.label, delay, token);
                },
                stop() {
                    if (dropTask(token)) {
                        syncActive();
                        return;
                    }
                    if (terminalOwner === token) hideUI();
                },
            };
        };

        const warn = (label = "Warning", delay = 2500) =>
            showTerminal("warn", label, delay);
        const clear = () => {
            tasks.clear();
            clearDismiss();
            exitingUi?.destroyNow();
            exitingUi = null;
            ui?.destroyNow();
            ui = null;
        };

        return { start, warn, clear };
    };

    const loader = (G.loader = createLoaderManager());

    /* ============================================================
     * MODULE 1: DASH (LM / BAU team status panel)
     * ============================================================ */
    const STATUS = {
        active: { prio: 1, max: 3600, color: "#1D9A43", track: "rgba(29, 154, 67, 0.22)", overAlert: false },
        video: { prio: 2, max: 2700, color: "#9333EA", track: "rgba(147, 51, 234, 0.22)", ico: "9571/9571236", overAlert: true },
        phone: { prio: 2.5, max: 2700, color: "#DC2626", track: "rgba(220, 38, 38, 0.22)", ico: "13332/13332839", overAlert: true },
        "lunch-break": { prio: 3, max: 3600, color: "#A16207", track: "rgba(161, 98, 7, 0.22)", ico: "1182/1182132", overAlert: true },
        email: { prio: 4, max: 900, color: "#0284C7", track: "rgba(2, 132, 199, 0.22)", ico: "7487/7487055", overAlert: true },
        "coffee-break": { prio: 5, max: 900, color: "#C2410C", track: "rgba(194, 65, 12, 0.22)", ico: "16108/16108931", overAlert: true },
        break: { prio: 6, max: 900, color: "#52525B", track: "rgba(82, 82, 91, 0.22)", ico: "5140/5140652", overAlert: true },
        default: { prio: 99, max: 2700, color: "#52525B", track: "rgba(82, 82, 91, 0.22)", overAlert: false },
    };

    const CHROME_ICONS = {
        warn: '<path d="M8 2.2L14 13H2L8 2.2zM8 6.4v2.8M8 11.1h.01"/>',
        close: '<path d="M4 4l8 8M12 4l-8 8"/>',
        minimize: '<path d="M3.5 8h9"/>',
        expand: '<path d="M4.5 10l3.5-3.5L11.5 10"/>',
    };

    const dashSvg = (name, size = 14) =>
        `<svg class="cm-svg" width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${CHROME_ICONS[name] || ""}</svg>`;

    const CDN = "https://cdn-icons-png.flaticon.com/512/";
    const fmtTime = (s) =>
        String(s || "")
            .replace(/(\d+)\s*([dhms])/gi, "$1 $2")
            .replace(/\s+/g, " ")
            .trim();
    const parseSecs = (s) =>
        [...String(s || "").matchAll(/(\d+)\s*([dhms])/gi)].reduce(
            (a, m) =>
                a +
                parseInt(m[1], 10) *
                    ({ d: 86400, h: 3600, m: 60, s: 1 }[m[2].toLowerCase()] ||
                        0),
            0,
        );
    const fmtLimit = (secs) =>
        secs >= 3600 && secs % 3600 === 0
            ? `${secs / 3600}h`
            : `${Math.round(secs / 60)}m`;
    const fmtClock = (d = new Date()) =>
        [d.getHours(), d.getMinutes(), d.getSeconds()]
            .map((n) => String(n).padStart(2, "0"))
            .join(":");
    const stateOf = (cell) =>
        (cell?.textContent?.match(/[a-zA-Z][a-zA-Z\s]*/)?.[0] || "")
            .trim()
            .toLowerCase()
            .replace(/\s+/g, "-");
    const txt = (cell) => cell?.textContent?.trim() || "";
    const initialsOf = (name) =>
        String(name || "?")
            .replace(/[^a-zA-Z0-9]/g, "")
            .slice(0, 2)
            .toUpperCase() || "?";

    const cardHtml = (key, title) => {
        const pill = (cls, id, tip, lbl) =>
            `<span class="cm-pill ${cls}" id="cnt-${id}-${key}" title="${tip}">${lbl}: 0</span>`;
        return `<section class="cm-card" id="cm-card-${key}" aria-labelledby="cm-title-${key}" hidden><div class="cm-head"><div class="cm-head-top"><h3 id="cm-title-${key}">${title}</h3><div class="cm-stats">${pill("badge-act", "act", "Active", "Actv")}<span class="cm-op" aria-hidden="true">+</span>${pill("badge-phn", "phn", "On Phone or Video", "Phn")}<span class="cm-op" aria-hidden="true">+</span>${pill("badge-brk", "brk", "On Break or Other", "Brk")}<span class="cm-op" aria-hidden="true">=</span>${pill("badge-tot", "tot", "Total", "Tot")}</div></div><span class="cm-warn-badge" id="cm-health-warn-${key}" role="status" aria-live="polite" title="Fewer than 20% of agents are Active" hidden>${dashSvg("warn", 12)}<span class="cm-warn-txt">Low Availability</span></span></div><div class="cm-list" id="cm-list-${key}"></div></section>`;
    };

    const DASH_CSS = `
@import url('https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@500;600;700&display=swap');
#cm-root { --cm-bg: #FFFFFF; --cm-bg-subtle: #F4F4F5; --cm-border: #D4D4D8; --cm-divider: #E4E4E7; --cm-ink: #18181B; --cm-muted: #52525B; --cm-btn-border: #71717A; --cm-focus: #2563EB; position: fixed; inset: 0; z-index: 2147483640; display: flex; flex-direction: column; align-items: flex-end; justify-content: flex-start; padding: 56px 16px 16px 16px; background-color: rgba(0, 0, 0, 0.45); pointer-events: none; font-family: "Space Grotesk", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; font-size: 12px; line-height: 1.35; color: var(--cm-ink); -webkit-font-smoothing: antialiased; transition: background-color 140ms ease; }
#cm-root.is-minimized { background-color: transparent; }
#cm-root, #cm-root * { box-sizing: border-box; font-family: inherit; }
#cm-root [hidden] { display: none !important; }
#cm-root .cm-sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
#cm-root button { cursor: pointer; color: inherit; }
#cm-root button:disabled { cursor: not-allowed; opacity: 0.6; }
#cm-root button:focus-visible { outline: 2px solid var(--cm-focus); outline-offset: -2px; }
#cm-root .cm-row:focus-visible { outline: 2px solid var(--cm-focus); outline-offset: 1px; }
#cm-root .cm-svg { display: block; flex-shrink: 0; }
#cm-root .cm-wrap { pointer-events: auto; width: fit-content; min-width: 0; max-width: min(408px, 100%); max-height: 100%; background: var(--cm-bg); border: 1px solid var(--cm-border); border-radius: 14px; box-shadow: 0 12px 32px rgba(24, 24, 27, 0.14), 0 2px 6px rgba(24, 24, 27, 0.06); display: flex; flex-direction: column; overflow: hidden; }
#cm-root .cm-wrap.cm-full { max-width: min(456px, 100%); }
#cm-root .cm-topbar { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 9px 12px; background: var(--cm-bg-subtle); border-bottom: 1px solid var(--cm-divider); flex-shrink: 0; }
#cm-root .cm-brand { display: flex; align-items: center; gap: 6px; min-width: 0; overflow: hidden; }
#cm-root .cm-live-dot { width: 8px; height: 8px; border-radius: 50%; background: #15803D; flex-shrink: 0; }
#cm-root .cm-live-dot.is-warn { background: #DC2626; }
#cm-root .cm-live-dot.is-stale { background: #C2410C; }
#cm-root .cm-live-dot.is-idle { background: #71717A; }
#cm-root .cm-title { margin: 0; font-size: 15px; font-weight: 700; color: var(--cm-ink); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
#cm-root .cm-updated { font-size: 11px; font-weight: 600; color: var(--cm-muted); font-variant-numeric: tabular-nums; white-space: nowrap; flex-shrink: 0; }
#cm-root .cm-actions { display: flex; align-items: center; gap: 5px; flex-shrink: 0; }
#cm-root .cm-seg { display: inline-flex; align-items: center; height: 28px; padding: 1px; background: #E4E4E7; border: 1px solid var(--cm-btn-border); border-radius: 7px; }
#cm-root .cm-seg-btn { display: inline-flex; align-items: center; justify-content: center; height: 24px; padding: 0 7px; border: 0; border-radius: 5px; background: transparent; color: #3F3F46; font-size: 11px; font-weight: 600; white-space: nowrap; transition: background-color 140ms ease, color 140ms ease; }
#cm-root .cm-seg-btn:hover { color: #09090B; }
#cm-root .cm-seg-btn[aria-pressed="true"] { background: #18181B; color: #FFFFFF; }
#cm-root .cm-btn, #cm-root .cm-icon-btn { display: inline-flex; align-items: center; justify-content: center; gap: 5px; height: 28px; background: var(--cm-bg); border: 1px solid var(--cm-btn-border); border-radius: 7px; color: var(--cm-ink); font-size: 11px; font-weight: 600; padding: 0 9px; white-space: nowrap; transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease; }
#cm-root .cm-icon-btn { width: 28px; padding: 0; }
#cm-root .cm-btn:hover, #cm-root .cm-icon-btn:hover { background: #E4E4E7; border-color: #3F3F46; }
#cm-root .cm-btn:active, #cm-root .cm-icon-btn:active { background: #D4D4D8; }
#cm-root .cm-close:hover { background: #FEE2E2; border-color: #DC2626; color: #991B1B; }
#cm-root .cm-banner { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 12px; background: #FEE2E2; border-bottom: 1px solid #FCA5A5; color: #991B1B; font-size: 11.5px; font-weight: 600; flex-shrink: 0; }
#cm-root .cm-body { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; background: var(--cm-bg-subtle); overflow: hidden; }
#cm-root .cm-state { display: flex; flex-direction: column; align-items: flex-start; gap: 10px; padding: 16px 14px; background: var(--cm-bg); max-width: 320px; }
#cm-root .cm-state-msg { margin: 0; font-size: 12px; font-weight: 500; color: var(--cm-muted); line-height: 1.45; }
#cm-root .cm-skel-list { display: flex; flex-direction: column; gap: 6px; width: 100%; }
#cm-root .cm-skel { height: 44px; border-radius: 10px; background: #F4F4F5; border: 1px solid var(--cm-divider); }
#cm-root .cm-teams { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; gap: 10px; padding: 10px; overflow: hidden; }
#cm-root .cm-card { display: flex; flex-direction: column; background: var(--cm-bg); border-radius: 12px; padding: 10px; border: 1px solid var(--cm-divider); min-height: 0; flex: 0 1 auto; }
#cm-root .cm-teams.has-both #cm-card-lm { max-height: 64%; }
#cm-root .cm-card.cm-warn { border-color: #DC2626; box-shadow: inset 0 0 0 1px rgba(220, 38, 38, 0.25); }
#cm-root .cm-head { display: flex; flex-direction: column; gap: 6px; margin-bottom: 8px; flex-shrink: 0; min-width: 0; }
#cm-root .cm-head-top { display: flex; flex-wrap: nowrap; align-items: center; justify-content: space-between; gap: 10px; min-width: 0; }
#cm-root .cm-head h3 { margin: 0; font-size: 11px; font-weight: 700; color: var(--cm-muted); text-transform: uppercase; letter-spacing: 0.6px; white-space: nowrap; flex-shrink: 0; }
#cm-root .cm-warn-badge { align-self: flex-start; max-width: 100%; display: inline-flex; align-items: center; gap: 4px; padding: 1px 6px; border-radius: 6px; background: #FEE2E2; border: 1px solid #FCA5A5; color: #B91C1C; font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.4px; white-space: nowrap; overflow: hidden; }
#cm-root .cm-warn-txt { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
#cm-root .cm-stats { display: flex; flex-wrap: nowrap; gap: 4px; align-items: center; flex-shrink: 0; }
#cm-root .cm-op { font-size: 11px; font-weight: 700; color: var(--cm-muted); line-height: 1; }
#cm-root .cm-pill { font-size: 10px; font-weight: 700; font-variant-numeric: tabular-nums; padding: 2px 6px; border-radius: 9999px; white-space: nowrap; line-height: 1.3; }
#cm-root .badge-act { background: #DCFCE7; color: #166534; border: 1px solid #86EFAC; }
#cm-root .badge-phn { background: #FEE2E2; color: #B91C1C; border: 1px solid #FCA5A5; }
#cm-root .badge-brk { background: #FFEDD5; color: #9A3412; border: 1px solid #FDBA74; }
#cm-root .badge-tot { background: #F4F4F5; color: #3F3F46; border: 1px solid var(--cm-border); }
#cm-root .cm-cols { display: flex; gap: 8px; align-items: center; padding: 0 0 4px 0; flex-shrink: 0; }
#cm-root .col-spacer { width: var(--cm-grp-w, 54px); flex-shrink: 0; }
#cm-root .col-grid { flex-grow: 1; display: grid; grid-template-columns: minmax(0, 1fr) 62px 62px 20px; gap: 6px; padding: 0 10px; font-size: 9.5px; font-weight: 700; color: var(--cm-muted); text-transform: uppercase; letter-spacing: 0.4px; }
#cm-root .col-grid span { text-align: center; display: flex; align-items: center; justify-content: center; }
#cm-root .col-grid span:first-child { justify-content: flex-start; }
#cm-root .cm-list { flex: 1 1 auto; overflow-y: auto; overflow-x: hidden; padding: 8px 3px 3px 3px; display: flex; flex-direction: column; gap: 8px; border-top: 1px solid var(--cm-divider); min-height: 0; scrollbar-width: thin; scrollbar-color: #A1A1AA transparent; }
#cm-root .cm-list::-webkit-scrollbar { width: 4px; }
#cm-root .cm-list::-webkit-scrollbar-track { background: transparent; }
#cm-root .cm-list::-webkit-scrollbar-thumb { background-color: #A1A1AA; border-radius: 9999px; }
#cm-root .cm-group { display: flex; gap: 8px; align-items: flex-start; }
#cm-root .grp-lbl { flex-shrink: 0; width: var(--cm-grp-w, max-content); max-width: 72px; text-align: left; font-size: 11px; font-weight: 600; line-height: 1.25; color: var(--cm-muted); letter-spacing: 0.1px; padding: 4px 2px 4px 6px; border-left: 2px solid var(--cm-border); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 2px; }
#cm-root .grp-lbl.is-me-grp { color: #0055AA; border-left-color: #0055AA; }
#cm-root .grp-stack { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
#cm-root .cm-row { appearance: none; -webkit-appearance: none; border: 0; margin: 0; text-align: left; display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 7px 10px; border-radius: 12px; position: relative; z-index: 1; width: 100%; min-width: 0; user-select: none; transition: background-color 140ms ease, box-shadow 140ms ease, transform 140ms ease; }
#cm-root .cm-row.is-full { display: grid; grid-template-columns: minmax(0, 1fr) 62px 62px 20px; gap: 6px; padding: 6px 10px; }
#cm-root .cm-row:hover { transform: translateY(-1px); box-shadow: 0 3px 10px rgba(24, 24, 27, 0.08); }
#cm-root .cm-row:active { transform: translateY(0); }
#cm-root .cm-row::before { content: ""; position: absolute; inset: 0; border-radius: 12px; padding: 1.75px; background: conic-gradient(var(--st-color) var(--progress), var(--st-track) var(--progress)); -webkit-mask: linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0); -webkit-mask-composite: xor; mask-composite: exclude; pointer-events: none; z-index: 2; }
#cm-root .row-left { position: relative; z-index: 1; display: flex; align-items: center; gap: 7px; min-width: 0; flex: 1 1 auto; }
#cm-root .row-av-wrap { position: relative; width: 24px; height: 24px; border-radius: 7px; background: #E4E4E7; color: #3F3F46; display: inline-flex; align-items: center; justify-content: center; font-size: 10.5px; font-weight: 700; overflow: hidden; border: 1px solid rgba(24, 24, 27, 0.08); flex-shrink: 0; }
#cm-root .row-avatar { position: absolute; inset: 0; width: 24px; height: 24px; object-fit: cover; display: block; }
#cm-root .row-info { display: flex; flex-direction: column; min-width: 0; max-width: 145px; overflow: hidden; justify-content: center; }
#cm-root .row-name { font-size: 12px; font-weight: 700; letter-spacing: 0.1px; color: var(--cm-ink); max-width: 145px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
#cm-root .cm-row.is-me .row-name { color: #0055AA; }
#cm-root .row-right { position: relative; z-index: 1; display: flex; align-items: center; gap: 6px; text-align: right; flex-shrink: 0; }
#cm-root .row-meta { display: flex; flex-direction: column; align-items: flex-end; text-align: right; }
#cm-root .row-time-line { display: inline-flex; align-items: baseline; justify-content: flex-end; gap: 4px; white-space: nowrap; }
#cm-root .row-col { position: relative; z-index: 1; display: flex; flex-direction: column; justify-content: center; text-align: center; min-width: 0; }
#cm-root .row-time, #cm-root .row-subtime { font-size: 11.5px; font-weight: 600; color: var(--cm-ink); font-variant-numeric: tabular-nums; letter-spacing: -0.2px; line-height: 1.25; white-space: nowrap; }
#cm-root .row-subtime { font-size: 10px; font-weight: 500; color: var(--cm-muted); }
#cm-root .cm-row.is-over .row-time-main { color: #B91C1C; font-weight: 700; }
#cm-root .row-status-line { display: inline-flex; align-items: center; gap: 4px; margin-top: 1px; min-width: 0; max-width: 100%; }
#cm-root .row-status { font-size: 10px; font-weight: 700; letter-spacing: 0.15px; line-height: 1.2; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--cm-muted); }
#cm-root .row-over-tag { display: inline-flex; align-items: center; padding: 0 4px; border-radius: 4px; background: #FEE2E2; color: #991B1B; font-size: 9.5px; font-weight: 700; line-height: 1.35; white-space: nowrap; flex-shrink: 0; }
#cm-root .row-right img, #cm-root .row-ico img { width: 16px; height: 16px; object-fit: contain; display: block; flex-shrink: 0; }
#cm-root .row-ico { position: relative; z-index: 1; display: flex; align-items: center; justify-content: center; gap: 4px; min-width: 20px; flex-shrink: 0; }
#cm-root .tag-copied { position: absolute; right: 10px; top: 50%; transform: translateY(-50%); z-index: 4; padding: 2px 7px; border-radius: 5px; background: #18181B; color: #FFFFFF; font-size: 10.5px; font-weight: 600; box-shadow: 0 2px 8px rgba(24, 24, 27, 0.22); pointer-events: none; }
#cm-root .st-active { background: #EAF9EE; } #cm-root .st-active:hover { background: #DCFCE7; } #cm-root .st-active .row-status { color: #166534; }
#cm-root .st-phone { background: #FEF0F0; } #cm-root .st-phone:hover { background: #FEE2E2; } #cm-root .st-phone .row-status { color: #B91C1C; }
#cm-root .st-video { background: #F6EEFF; } #cm-root .st-video:hover { background: #EDE9FE; } #cm-root .st-video .row-status { color: #6B21A8; }
#cm-root .st-email { background: #EBF5FF; } #cm-root .st-email:hover { background: #DBEAFE; } #cm-root .st-email .row-status { color: #0369A1; }
#cm-root .st-coffee-break { background: #FFF4E6; } #cm-root .st-coffee-break:hover { background: #FFEDD5; } #cm-root .st-coffee-break .row-status { color: #9A3412; }
#cm-root .st-lunch-break { background: #FEFCE8; } #cm-root .st-lunch-break:hover { background: #FEF9C3; } #cm-root .st-lunch-break .row-status { color: #854D0E; }
#cm-root .st-break { background: #F4F4F5; } #cm-root .st-break:hover { background: #E4E4E7; } #cm-root .st-break .row-status { color: #3F3F46; }
#cm-root .cm-wrap.cm-drop-1 .cm-stats { display: none; }
#cm-root .cm-wrap.cm-drop-2 .grp-lbl, #cm-root .cm-wrap.cm-drop-2 .col-spacer { display: none; }
#cm-root .cm-wrap.cm-drop-3 .row-name { display: none; }
#cm-root .cm-wrap.cm-drop-3 .row-left { flex: 0 0 auto; }
#cm-root .cm-wrap.cm-drop-3 .row-right { flex: 1 1 auto; min-width: 0; justify-content: flex-end; }
#cm-root .cm-wrap.cm-drop-3 .row-meta { min-width: 0; overflow: hidden; }
#cm-root .cm-wrap.cm-drop-4 .row-subtime { display: none; }
#cm-root .cm-wrap.cm-tb-noseg #cm-layout-seg { display: none; }
#cm-root .cm-wrap.cm-tb-noclock .cm-updated { display: none; }
#cm-root .cm-wrap.cm-tb-notitle .cm-title { display: none; }
#cm-root .cm-mini { position: fixed; right: 16px; bottom: 16px; z-index: 2147483641; pointer-events: auto; display: inline-flex; align-items: center; gap: 7px; height: 36px; padding: 0 12px; background: var(--cm-bg); border: 1px solid var(--cm-btn-border); border-radius: 9999px; box-shadow: 0 8px 24px rgba(24, 24, 27, 0.14), 0 1px 3px rgba(24, 24, 27, 0.08); color: var(--cm-ink); font-size: 12px; font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; }
#cm-root .cm-mini:hover { background: #F4F4F5; border-color: #3F3F46; }
#cm-root .cm-mini:active { background: #E4E4E7; }
#cm-root .cm-mini-dot { width: 8px; height: 8px; border-radius: 50%; background: #15803D; flex-shrink: 0; }
#cm-root .cm-mini-alert { display: inline-flex; align-items: center; gap: 3px; padding: 1px 6px; border-radius: 9999px; background: #FEE2E2; color: #991B1B; font-size: 11px; font-weight: 700; }
#cm-root .cm-mini-alert.is-stale { background: #FFEDD5; color: #9A3412; }
#cm-root .cm-mini-exp { color: var(--cm-muted); }
@media (max-height: 540px) { #cm-root .cm-body { overflow-y: auto; } #cm-root .cm-teams { overflow: visible; flex: 0 0 auto; } #cm-root .cm-teams.has-both #cm-card-lm { max-height: none; } #cm-root .cm-list { max-height: 220px; } }
@media (max-width: 768px) and (min-width: 481px) { #cm-root { padding: 48px 12px 12px 12px; } }
@media (max-width: 480px) { #cm-root { padding: 10px; } #cm-root .cm-teams { padding: 8px; gap: 8px; } #cm-root .cm-card { padding: 9px; } #cm-root .cm-mini { right: 10px; bottom: 10px; } }
@media (max-width: 280px) { #cm-root { padding: 6px; } #cm-root .cm-topbar { padding: 7px 8px; gap: 6px; } #cm-root .cm-teams { padding: 6px; gap: 6px; } #cm-root .cm-card { padding: 7px; } #cm-root .cm-row { padding: 6px 8px; gap: 8px; } }
@media (pointer: coarse) { #cm-root .cm-actions { gap: 6px; } #cm-root .cm-btn, #cm-root .cm-icon-btn, #cm-root .cm-seg { height: 44px; } #cm-root .cm-seg-btn { height: 40px; padding: 0 10px; } #cm-root .cm-icon-btn { width: 44px; } #cm-root .cm-row { min-height: 44px; } #cm-root .cm-mini { height: 44px; padding: 0 14px; } }
@media (prefers-reduced-motion: reduce) { #cm-root, #cm-root * { animation: none !important; transition: none !important; } }
`;

    const initDash = async () => {
        const LAYOUT_KEY = "omnitool_dash_layout";
        const MAX_RERUNS = 3;
        let cancelled = false;
        const { wait, cancel: cancelWait } = makeWait();
        let isLocating = false;
        let refreshTimer = null;
        let announceTimer = null;
        let activeTask = null;

        let meKey = "";
        let isVongoc = false;
        let full = true;
        const isMeAgent = (a) => Boolean(meKey) && a.ldap.toLowerCase() === meKey;
        const syncProfile = () => {
            if (meKey) return false;
            const ldap = getProfileLdap();
            if (!ldap) return false;
            meKey = ldap.toLowerCase();
            if (meKey === "vongoc") {
                isVongoc = true;
                full = false;
                try {
                    const saved = localStorage.getItem(LAYOUT_KEY);
                    if (saved === "full") full = true;
                    else if (saved === "compact") full = false;
                } catch {}
            }
            return true;
        };
        syncProfile();

        let minimized = false;
        let stale = false;
        let target = null;
        let observer = null;
        let timer = null;
        let heartbeat = null;
        let videoToggleClicked = false;
        let styleEl = null;
        let root = null;
        let onViewportChange = null;
        let onKeyDown = null;
        let forceCompact = false;
        let resizeObs = null;
        let fitRaf = 0;
        let fitDepth = 0;
        const copyTimers = new Map();
        const poolSummary = {
            lm: { act: 0, tot: 0, low: false },
            bau: { act: 0, tot: 0, low: false },
        };
        const metrics = {
            ready: false,
            headNeedW: 0,
            grpW: 54,
            minNameW: 60,
            rightFullW: 0,
            titleW: 84,
            clockW: 36,
            segW: 0,
        };

        const isFullView = () => !forceCompact && (!isVongoc || full);

        const stopDash = () => {
            cancelled = true;
            cancelWait();
            clearTimeout(refreshTimer);
            clearTimeout(announceTimer);
            for (const id of copyTimers.values()) clearTimeout(id);
            copyTimers.clear();
            clearInterval(heartbeat);
            heartbeat = null;
            observer?.disconnect();
            observer = null;
            resizeObs?.disconnect();
            resizeObs = null;
            cancelAnimationFrame(fitRaf);
            fitRaf = 0;
            clearTimeout(timer);
            timer = null;
            if (onKeyDown) window.removeEventListener("keydown", onKeyDown);
            if (onViewportChange)
                window.removeEventListener("resize", onViewportChange);
            activeTask?.stop();
            activeTask = null;
            root?.remove();
            styleEl?.remove();
        };
        cleanups.push(stopDash);

        const clickVideoToggle = () => {
            if (videoToggleClicked) return true;
            const btn = $('[aria-selected="false"]:not(#cm-root *)');
            if (!btn) return false;
            btn.click();
            videoToggleClicked = true;
            return true;
        };

        $("#cm-styles")?.remove();
        styleEl = document.createElement("style");
        styleEl.id = "cm-styles";
        styleEl.textContent = DASH_CSS;
        mountPoint().appendChild(styleEl);

        $("#cm-root")?.remove();
        root = document.createElement("div");
        root.id = "cm-root";
        root.innerHTML = toSafeHTML(`
            <aside class="cm-wrap" id="cm-wrap-shell" role="complementary" aria-label="Team Status Dashboard">
                <header class="cm-topbar">
                    <div class="cm-brand">
                        <span class="cm-live-dot is-idle" id="cm-live-dot" role="img" aria-label="Status: waiting for agent table" title="Waiting for CaseMon2 agent table"></span>
                        <h2 class="cm-title">Team Status</h2>
                        <span class="cm-updated" id="cm-updated-at" title="Last refreshed">--:--</span>
                    </div>
                    <div class="cm-actions">
                        <div class="cm-seg" id="cm-layout-seg" role="group" aria-label="Layout density" hidden>
                            <button type="button" class="cm-seg-btn" data-layout="compact" aria-pressed="false" title="Compact view (v)">Compact</button>
                            <button type="button" class="cm-seg-btn" data-layout="full" aria-pressed="false" title="Detailed view (v)">Detailed</button>
                        </div>
                        <button type="button" class="cm-icon-btn" id="cm-minimize" aria-label="Minimize dashboard" title="Minimize (Esc)">${dashSvg("minimize", 14)}</button>
                        <button type="button" class="cm-icon-btn cm-close" id="cm-close" aria-label="Close dashboard" title="Close Dash">${dashSvg("close", 14)}</button>
                    </div>
                </header>
                <div class="cm-banner" id="cm-banner" role="alert" hidden>
                    <span id="cm-banner-msg"></span>
                    <button type="button" class="cm-btn" id="cm-banner-retry">Refresh</button>
                </div>
                <div class="cm-body" id="cm-body">
                    <div class="cm-state" id="cm-state">
                        <p class="cm-state-msg" id="cm-state-msg">Loading CaseMon2 agent data...</p>
                        <div class="cm-skel-list" id="cm-skel" aria-hidden="true">
                            <div class="cm-skel"></div>
                            <div class="cm-skel"></div>
                            <div class="cm-skel"></div>
                        </div>
                        <button type="button" class="cm-btn" id="cm-refresh-btn" hidden>Retry</button>
                    </div>
                    <div class="cm-teams" id="cm-teams" hidden>
                        ${cardHtml("lm", "LM Status")}
                        ${cardHtml("bau", "BAU Status")}
                    </div>
                </div>
            </aside>
            <button type="button" class="cm-mini" id="cm-mini-pill" aria-label="Expand Team Status Dashboard" title="Expand Team Status (m)" hidden>
                <span class="cm-mini-dot" id="cm-mini-dot" aria-hidden="true"></span>
                <span class="cm-mini-alert" id="cm-mini-alert" hidden>${dashSvg("warn", 12)}<span id="cm-mini-alert-txt">Low</span></span>
                <span id="cm-mini-text">Team Status</span>
                <span class="cm-mini-exp" aria-hidden="true">${dashSvg("expand", 13)}</span>
            </button>
            <span class="cm-sr-only" id="cm-announce" role="status" aria-live="polite"></span>
        `);
        document.body.appendChild(root);

        const q = (s) => $(s, root);
        const img = (id, alt) =>
            `<img src="${CDN}${id}.png" width="16" height="16" alt="${esc(alt)}" title="${esc(alt)}" loading="lazy" referrerpolicy="no-referrer" />`;
        const isOnCall = (k) => k === "phone" || k === "video";
        const capFirst = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
        const groupLabelOf = (a) =>
            isMeAgent(a)
                ? "You"
                : isOnCall(a.statusKey)
                  ? "On Call"
                  : a.statusKey.includes("break")
                    ? capFirst(a.statusKey.split("-")[0])
                    : a.displayStatus;
        // Pin me above all status groups; share priority 2 across video/phone inside "On Call".
        const groupPrio = (a) =>
            isMeAgent(a) ? 0 : isOnCall(a.statusKey) ? 2 : a.st.prio;

        const announce = (msg) => {
            const node = q("#cm-announce");
            if (!node) return;
            clearTimeout(announceTimer);
            node.textContent = "";
            announceTimer = setTimeout(() => {
                if (node.isConnected) node.textContent = msg;
            }, 20);
        };
        const setBanner = (msg = "") => {
            const b = q("#cm-banner");
            if (!msg) {
                b.hidden = true;
                return;
            }
            q("#cm-banner-msg").textContent = msg;
            b.hidden = false;
        };
        const setState = (msg = "", btnText = "", loading = false) => {
            const box = q("#cm-state");
            const teams = q("#cm-teams");
            const seg = q("#cm-layout-seg");
            const skel = q("#cm-skel");
            if (!msg) {
                box.hidden = true;
                skel.hidden = true;
                teams.hidden = false;
                if (seg) seg.hidden = !isVongoc;
                return;
            }
            q("#cm-state-msg").textContent = msg;
            skel.hidden = !loading;
            teams.hidden = true;
            if (seg) seg.hidden = true;
            const btn = q("#cm-refresh-btn");
            btn.hidden = !btnText;
            if (btnText) btn.textContent = btnText;
            box.hidden = false;
        };
        const syncChrome = () => {
            const anyLow = poolSummary.lm.low || poolSummary.bau.low;
            const hasAgents = poolSummary.lm.tot + poolSummary.bau.tot > 0;
            const isIdle = !stale && !anyLow && !hasAgents;
            const liveDot = q("#cm-live-dot");
            liveDot.classList.toggle("is-warn", anyLow && !stale);
            liveDot.classList.toggle("is-stale", stale);
            liveDot.classList.toggle("is-idle", isIdle);
            const dotDesc = stale
                ? "Connection stale"
                : anyLow
                  ? "Low availability warning (fewer than 20% active)"
                  : isIdle
                    ? "No LM or BAU agents loaded"
                    : "Live monitoring active";
            liveDot.setAttribute("aria-label", `Status: ${dotDesc}`);
            liveDot.title = dotDesc;

            const miniDot = q("#cm-mini-dot");
            const miniAlert = q("#cm-mini-alert");
            const miniAlertTxt = q("#cm-mini-alert-txt");
            if (stale || anyLow) {
                miniDot.hidden = true;
                miniAlert.hidden = false;
                miniAlert.classList.toggle("is-stale", stale);
                miniAlertTxt.textContent = stale ? "Stale" : "Low";
            } else {
                miniDot.hidden = false;
                miniAlert.hidden = true;
            }

            const parts = [];
            if (poolSummary.lm.tot)
                parts.push(`LM ${poolSummary.lm.act}/${poolSummary.lm.tot}`);
            if (poolSummary.bau.tot)
                parts.push(`BAU ${poolSummary.bau.act}/${poolSummary.bau.tot}`);
            const summary = parts.length ? parts.join(" · ") : "Team Status";
            q("#cm-mini-text").textContent = summary;
            const statusSuffix = stale
                ? ", connection stale"
                : anyLow
                  ? ", low availability warning"
                  : "";
            q("#cm-mini-pill").setAttribute(
                "aria-label",
                `Expand Team Status Dashboard: ${summary}${statusSuffix}`,
            );
        };
        const syncLayoutBtn = () => {
            q("#cm-wrap-shell").classList.toggle("cm-full", isFullView());
            for (const btn of $$(".cm-seg-btn", root)) {
                btn.setAttribute(
                    "aria-pressed",
                    btn.dataset.layout === (full ? "full" : "compact")
                        ? "true"
                        : "false",
                );
            }
        };
        const setLayout = (nextFull) => {
            if (!isVongoc || full === Boolean(nextFull)) return;
            full = Boolean(nextFull);
            try {
                localStorage.setItem(LAYOUT_KEY, full ? "full" : "compact");
            } catch {}
            syncLayoutBtn();
            update();
            announce(`Switched to ${full ? "Detailed" : "Compact"} view`);
        };
        const setMinimized = (next) => {
            minimized = Boolean(next);
            root.classList.toggle("is-minimized", minimized);
            q("#cm-wrap-shell").hidden = minimized;
            q("#cm-mini-pill").hidden = !minimized;
            if (!minimized) syncFit(true);
            (minimized ? q("#cm-mini-pill") : q("#cm-minimize"))?.focus?.();
        };

        const rowAriaLabel = (a, isMe) =>
            [
                a.ldap,
                isMe ? "You" : "",
                a.displayStatus,
                `last change ${a.lastChange || "unknown"}`,
                `in state ${a.inState || "unknown"}`,
                `limit ${fmtLimit(a.st.max)}`,
                a.isOver ? "overtime" : "",
                "click to copy LDAP",
            ]
                .filter(Boolean)
                .join(", ");

        const rowTitle = (a) =>
            `${a.ldap} - ${a.displayStatus} (${a.lastChange || "0s"} / ${fmtLimit(a.st.max)} limit). Click to copy LDAP`;

        const renderSection = (agents, suffix) => {
            let act = 0;
            let phn = 0;
            const groups = [];
            for (const a of agents) {
                if (a.statusKey === "active") act++;
                else if (isOnCall(a.statusKey)) phn++;
                const isMe = isMeAgent(a);
                const label = groupLabelOf(a);
                if (
                    groups.at(-1)?.label !== label ||
                    groups.at(-1)?.isMe !== isMe
                )
                    groups.push({ label, isMe, rows: [] });
                groups.at(-1).rows.push(a);
            }

            const tot = agents.length;
            const low = tot > 0 && act / tot < 0.2;
            poolSummary[suffix] = { act, tot, low };

            q(`#cnt-act-${suffix}`).textContent = `Actv: ${act}`;
            q(`#cnt-phn-${suffix}`).textContent = `Phn: ${phn}`;
            q(`#cnt-brk-${suffix}`).textContent = `Brk: ${tot - act - phn}`;
            q(`#cnt-tot-${suffix}`).textContent = `Tot: ${tot}`;

            const card = q(`#cm-card-${suffix}`);
            card.classList.toggle("cm-warn", low);
            card.hidden = !tot;
            q(`#cm-health-warn-${suffix}`).hidden = !low;

            const useFull = isFullView();
            const listEl = q(`#cm-list-${suffix}`);
            const structKey = `${useFull ? 1 : 0}|${groups
                .map(
                    (g) =>
                        `${g.isMe ? 1 : 0}:${g.label}:${g.rows
                            .map(
                                (a) =>
                                    `${a.ldap}\0${a.statusKey}\0${a.displayStatus}\0${a.s1}\0${a.s2}\0${a.img}\0${a.isOver ? 1 : 0}`,
                            )
                            .join("\x1f")}`,
                )
                .join("\x1e")}`;

            // Patch timers and progress in place so avatars and focus stay steady.
            if (listEl.dataset.structKey === structKey) {
                const rowEls = $$(".cm-row", listEl);
                if (rowEls.length === agents.length) {
                    for (let i = 0; i < agents.length; i++) {
                        const a = agents[i];
                        const rowEl = rowEls[i];
                        const pct = `${Math.min((a.secs / a.st.max) * 100, 100).toFixed(1)}%`;
                        if (rowEl.style.getPropertyValue("--progress") !== pct)
                            rowEl.style.setProperty("--progress", pct);
                        let timeChanged = false;
                        if (useFull) {
                            const times = $$(".row-time", rowEl);
                            const v0 = a.lastChange || "-";
                            const v1 = a.inState || "-";
                            if (times[0] && times[0].textContent !== v0) {
                                times[0].textContent = v0;
                                timeChanged = true;
                            }
                            if (times[1] && times[1].textContent !== v1) {
                                times[1].textContent = v1;
                                timeChanged = true;
                            }
                        } else {
                            const timeEl = $(".row-time-main", rowEl);
                            const subEl = $(".row-subtime", rowEl);
                            const v0 = a.lastChange || "-";
                            const v1 = `(${a.inState || "-"})`;
                            if (timeEl && timeEl.textContent !== v0) {
                                timeEl.textContent = v0;
                                timeChanged = true;
                            }
                            if (subEl && subEl.textContent !== v1) {
                                subEl.textContent = v1;
                                timeChanged = true;
                            }
                        }
                        if (timeChanged) {
                            rowEl.setAttribute(
                                "aria-label",
                                rowAriaLabel(a, isMeAgent(a)),
                            );
                            rowEl.title = rowTitle(a);
                        }
                    }
                    return;
                }
            }

            let html = useFull
                ? '<div class="cm-cols" aria-hidden="true"><div class="col-spacer"></div><div class="col-grid"><span>Agent</span><span>Last Change</span><span>In State</span><span></span></div></div>'
                : "";

            for (const g of groups) {
                const rowsHtml = g.rows
                    .map((a) => {
                        const pct = Math.min(
                            (a.secs / a.st.max) * 100,
                            100,
                        ).toFixed(1);
                        const isMe = isMeAgent(a);
                        const isAct = a.statusKey === "active";
                        const icons =
                            (a.st.ico ? img(a.st.ico, a.displayStatus) : "") +
                            (isAct && a.s1 === "busy"
                                ? img("17720/17720299", "Phone busy")
                                : "") +
                            (isAct && a.s2 === "busy"
                                ? img("11305/11305490", "Video busy")
                                : "");
                        const avImg = a.img
                            ? `<img class="row-avatar" src="${esc(a.img)}" width="24" height="24" alt="" loading="lazy" />`
                            : "";
                        const av = `<span class="row-av-wrap" aria-hidden="true">${esc(initialsOf(a.ldap))}${avImg}</span>`;
                        const nm = `<span class="row-name">${esc(a.ldap)}</span>`;
                        const overBadge = a.isOver
                            ? '<span class="row-over-tag">Over</span>'
                            : "";
                        const ds = `<span class="row-status-line"><span class="row-status">${esc(a.displayStatus)}</span>${overBadge}</span>`;
                        const inner = useFull
                            ? `<span class="row-left">${av}<span class="row-info">${nm}${ds}</span></span><span class="row-col"><span class="row-time row-time-main">${esc(a.lastChange || "-")}</span></span><span class="row-col"><span class="row-time">${esc(a.inState || "-")}</span></span><span class="row-ico">${icons}</span>`
                            : `<span class="row-left">${av}${nm}</span><span class="row-right"><span class="row-meta"><span class="row-time-line"><span class="row-time row-time-main">${esc(a.lastChange || "-")}</span><span class="row-subtime">(${esc(a.inState || "-")})</span></span>${ds}</span>${icons}</span>`;
                        return `<button type="button" class="cm-row st-${a.statusKey}${a.isOver ? " is-over" : ""}${isMe ? " is-me" : ""}${useFull ? " is-full" : ""}" style="--progress: ${pct}%; --st-color: ${a.st.color}; --st-track: ${a.st.track};" data-ldap="${esc(a.ldap)}" aria-label="${esc(rowAriaLabel(a, isMe))}" title="${esc(rowTitle(a))}">${inner}</button>`;
                    })
                    .join("");
                html += `<div class="cm-group"><div class="grp-lbl${g.isMe ? " is-me-grp" : ""}">${esc(g.label)}</div><div class="grp-stack">${rowsHtml}</div></div>`;
            }

            listEl.innerHTML = toSafeHTML(html);
            listEl.dataset.structKey = structKey;
        };

        const attachObserver = (node) => {
            observer?.disconnect();
            observer = new MutationObserver(() => {
                if (isLocating || timer) return;
                timer = setTimeout(() => {
                    timer = null;
                    if (!isLocating) update();
                }, 150);
            });
            observer.observe(node, {
                childList: true,
                subtree: true,
                characterData: true,
            });
        };

        const syncTarget = () => {
            if (target?.isConnected) return true;
            const next = $(".agent-table-container");
            if (!next) return false;
            target = next;
            attachObserver(target);
            return true;
        };

        const update = (silentEmpty = false) => {
            if (!root.isConnected || !syncTarget()) return -1;
            if (syncProfile()) syncLayoutBtn();
            try {
                const agents = $$("tbody tr", target)
                    .map((row) => {
                        const c = row.querySelectorAll("td");
                        if (c.length < 11) return null;
                        const p = `${txt(c[10])},${txt(c[13])}`;
                        const pool =
                            p.includes("3028872") || p.includes("3014937")
                                ? "LM"
                                : p.includes("3004773")
                                  ? "BAU"
                                  : "";
                        if (!pool) return null;
                        const s1 = stateOf(c[5]);
                        const s2 = stateOf(c[8]);
                        let displayStatus = txt(c[3]);
                        if (
                            displayStatus === "Active" &&
                            s1 === "busy" &&
                            s2 === "busy"
                        )
                            displayStatus = "Break";
                        const statusKey = displayStatus
                            .toLowerCase()
                            .replace(/\s+/g, "-")
                            .replace(/[^a-z0-9-]/g, "");
                        const rawLast = txt(c[9]);
                        const secs = parseSecs(rawLast);
                        const st = Object.hasOwn(STATUS, statusKey)
                            ? STATUS[statusKey]
                            : STATUS.default;
                        return {
                            img: $("img", row)?.src || "",
                            ldap: txt(c[1]),
                            inState: fmtTime(txt(c[4])),
                            lastChange: fmtTime(rawLast),
                            displayStatus,
                            statusKey,
                            secs,
                            st,
                            isOver: Boolean(st.overAlert && secs >= st.max),
                            pool,
                            s1,
                            s2,
                        };
                    })
                    .filter(Boolean)
                    .sort(
                        (a, b) =>
                            groupPrio(a) - groupPrio(b) ||
                            groupLabelOf(a).localeCompare(groupLabelOf(b)) ||
                            a.st.prio - b.st.prio ||
                            b.secs - a.secs,
                    );

                renderSection(
                    agents.filter((a) => a.pool === "LM"),
                    "lm",
                );
                renderSection(
                    agents.filter((a) => a.pool === "BAU"),
                    "bau",
                );
                q("#cm-teams").classList.toggle(
                    "has-both",
                    poolSummary.lm.tot > 0 && poolSummary.bau.tot > 0,
                );
                stale = false;
                setBanner("");
                const nowClock = fmtClock();
                const clockEl = q("#cm-updated-at");
                clockEl.textContent = nowClock.slice(0, 5);
                clockEl.title = `Last refreshed ${nowClock}`;
                syncChrome();
                if (!agents.length) {
                    if (!silentEmpty) {
                        setState(
                            "No LM or BAU agents found in the current CaseMon2 table. Check any active queue filters, then refresh.",
                            "Refresh",
                            false,
                        );
                        syncFit(true);
                    }
                    return 0;
                }
                setState("");
                syncFit(true);
                return agents.length;
            } catch (e) {
                console.error("Dash render error:", e);
                stale = true;
                syncChrome();
                if (!silentEmpty) setBanner("Could not refresh agent table.");
                return -2;
            }
        };

        const MIN_NAME_W = 60;
        const MAX_GRP_W = 72;
        const DETAIL_FIXED_W = 62 + 62 + 20 + 6 * 3 + 20 + 24 + 7;
        const FIT_CLASSES = [
            "cm-drop-1",
            "cm-drop-2",
            "cm-drop-3",
            "cm-drop-4",
            "cm-tb-noseg",
            "cm-tb-noclock",
            "cm-tb-notitle",
        ];
        const numPx = (v) => parseFloat(v) || 0;

        const measureMetrics = () => {
            const wrap = q("#cm-wrap-shell");
            const teams = q("#cm-teams");
            if (!wrap || wrap.hidden || !teams) return;

            const saved = FIT_CLASSES.filter((c) => wrap.classList.contains(c));
            if (saved.length) wrap.classList.remove(...saved);

            const titleEl = q(".cm-title");
            const clockEl = q("#cm-updated-at");
            const segEl = q("#cm-layout-seg");
            if (titleEl) metrics.titleW = Math.ceil(titleEl.scrollWidth);
            if (clockEl) metrics.clockW = Math.ceil(clockEl.scrollWidth);
            metrics.segW =
                segEl && !segEl.hidden ? Math.ceil(segEl.scrollWidth) : 0;

            if (!teams.hidden) {
                let headNeedW = 0;
                for (const card of $$(".cm-card", root)) {
                    if (card.hidden) continue;
                    const h3 = $("h3", card);
                    const stats = $(".cm-stats", card);
                    if (h3 && stats) {
                        headNeedW = Math.max(
                            headNeedW,
                            Math.ceil(
                                h3.getBoundingClientRect().width +
                                    10 +
                                    stats.getBoundingClientRect().width,
                            ),
                        );
                    }
                }
                metrics.headNeedW = headNeedW;

                teams.style.removeProperty("--cm-grp-w");
                let maxGrpW = 0;
                for (const lbl of $$(".grp-lbl", root)) {
                    if (lbl.closest(".cm-card")?.hidden) continue;
                    maxGrpW = Math.max(
                        maxGrpW,
                        Math.min(
                            MAX_GRP_W,
                            Math.ceil(lbl.getBoundingClientRect().width) + 1,
                        ),
                    );
                }
                if (maxGrpW) {
                    metrics.grpW = maxGrpW;
                    teams.style.setProperty("--cm-grp-w", `${maxGrpW}px`);
                }

                let maxNameW = 0;
                let maxStatusW = 0;
                for (const nm of $$(".row-name", root)) {
                    if (nm.closest(".cm-card")?.hidden) continue;
                    maxNameW = Math.max(maxNameW, Math.ceil(nm.scrollWidth));
                }
                for (const st of $$(".row-status-line", root)) {
                    if (st.closest(".cm-card")?.hidden) continue;
                    maxStatusW = Math.max(
                        maxStatusW,
                        Math.ceil(st.scrollWidth),
                    );
                }
                metrics.minNameW = maxNameW
                    ? Math.min(maxNameW, MIN_NAME_W)
                    : MIN_NAME_W;
                metrics.minStatusW = maxStatusW
                    ? Math.min(maxStatusW, MIN_NAME_W)
                    : MIN_NAME_W;

                const compactRows = $$(".cm-row:not(.is-full)", root);
                if (compactRows.length) {
                    let maxRightW = 0;
                    for (const r of compactRows) {
                        if (r.closest(".cm-card")?.hidden) continue;
                        const timeLine = $(".row-time-line", r);
                        const statusLine = $(".row-status-line", r);
                        const right = $(".row-right", r);
                        const visibleIcons = right
                            ? $$("img", right).filter(
                                  (im) => im.style.display !== "none",
                              ).length
                            : 0;
                        const icoW = visibleIcons ? visibleIcons * 22 : 0;
                        const metaW = Math.max(
                            timeLine?.scrollWidth || 0,
                            statusLine?.scrollWidth || 0,
                        );
                        maxRightW = Math.max(
                            maxRightW,
                            Math.ceil(metaW + icoW),
                        );
                    }
                    metrics.rightFullW = maxRightW;
                }
                metrics.ready = true;
            }

            if (saved.length) wrap.classList.add(...saved);
        };

        const applyFit = () => {
            const wrap = q("#cm-wrap-shell");
            const teams = q("#cm-teams");
            if (!wrap || wrap.hidden || !root?.isConnected) return;

            const rootCs = getComputedStyle(root);
            const availWrapW = Math.max(
                0,
                root.clientWidth -
                    numPx(rootCs.paddingLeft) -
                    numPx(rootCs.paddingRight),
            );
            if (!availWrapW) return;

            const wrapCs = getComputedStyle(wrap);
            const wrapBorder =
                numPx(wrapCs.borderLeftWidth) + numPx(wrapCs.borderRightWidth);

            const topbar = q(".cm-topbar");
            const tbCs = getComputedStyle(topbar);
            const tbPad =
                numPx(tbCs.paddingLeft) +
                numPx(tbCs.paddingRight) +
                numPx(tbCs.columnGap || tbCs.gap);
            const actCs = getComputedStyle(q(".cm-actions"));
            const actGap = numPx(actCs.columnGap || actCs.gap) || 5;
            const dotW = (q("#cm-live-dot")?.offsetWidth || 8) + 6;
            const actionsBaseW =
                (q("#cm-minimize")?.offsetWidth || 28) +
                (q("#cm-close")?.offsetWidth || 28) +
                actGap;
            const tbBaseW = Math.ceil(wrapBorder + tbPad + dotW + actionsBaseW);
            const needTopTitle = tbBaseW + metrics.titleW;
            const needTopClock =
                needTopTitle + (metrics.clockW ? metrics.clockW + 6 : 0);
            const needTopSeg =
                needTopClock + (metrics.segW ? metrics.segW + actGap : 0);

            if (!teams || teams.hidden || !metrics.ready) {
                wrap.classList.toggle("cm-tb-noseg", availWrapW < needTopSeg);
                wrap.classList.toggle(
                    "cm-tb-noclock",
                    availWrapW < needTopClock,
                );
                wrap.classList.toggle(
                    "cm-tb-notitle",
                    availWrapW < needTopTitle,
                );
                return;
            }

            const tsCs = getComputedStyle(teams);
            const card = $(".cm-card:not([hidden])", root) || $(".cm-card", root);
            const cardCs = card ? getComputedStyle(card) : null;
            const cardExtra =
                wrapBorder +
                numPx(tsCs.paddingLeft) +
                numPx(tsCs.paddingRight) +
                (cardCs
                    ? numPx(cardCs.paddingLeft) +
                      numPx(cardCs.paddingRight) +
                      numPx(cardCs.borderLeftWidth) +
                      numPx(cardCs.borderRightWidth)
                    : 22);

            let scrollbarW = 0;
            for (const list of $$(".cm-list", root)) {
                if (!list.closest(".cm-card")?.hidden) {
                    scrollbarW = Math.max(
                        scrollbarW,
                        list.offsetWidth - list.clientWidth,
                    );
                }
            }
            const listExtra = cardExtra + 6 + scrollbarW;

            const grpTotal = metrics.grpW ? metrics.grpW + 8 : 0;
            const detailCol1Min = Math.max(
                metrics.minNameW,
                metrics.minStatusW || MIN_NAME_W,
            );
            const needDetailedW = Math.max(
                metrics.headNeedW + cardExtra,
                grpTotal + DETAIL_FIXED_W + detailCol1Min + listExtra,
            );

            const nextForceCompact = availWrapW < needDetailedW;
            if (nextForceCompact !== forceCompact && fitDepth < 2) {
                forceCompact = nextForceCompact;
                syncLayoutBtn();
                if (target?.isConnected) {
                    fitDepth++;
                    try {
                        update();
                    } finally {
                        fitDepth--;
                    }
                    return;
                }
            }

            let level = 0;
            if (!isFullView()) {
                const sampleRow = $(".cm-row:not(.is-full)", root);
                const rCs = sampleRow ? getComputedStyle(sampleRow) : null;
                const rowPad = rCs
                    ? numPx(rCs.paddingLeft) + numPx(rCs.paddingRight)
                    : 20;
                const rowGap = rCs
                    ? numPx(rCs.columnGap || rCs.gap) || 12
                    : 12;
                const avW = 24;

                const needStep0Head = metrics.headNeedW + cardExtra;
                const needWithGrp =
                    grpTotal +
                    rowPad +
                    avW +
                    7 +
                    metrics.minNameW +
                    rowGap +
                    metrics.rightFullW +
                    listExtra;
                const needWithName =
                    rowPad +
                    avW +
                    7 +
                    metrics.minNameW +
                    rowGap +
                    metrics.rightFullW +
                    listExtra;
                const needWithSub =
                    rowPad + avW + rowGap + metrics.rightFullW + listExtra;

                if (availWrapW < needWithSub) level = 4;
                else if (availWrapW < needWithName) level = 3;
                else if (availWrapW < needWithGrp) level = 2;
                else if (availWrapW < needStep0Head) level = 1;
            }

            wrap.classList.toggle("cm-drop-1", level >= 1);
            wrap.classList.toggle("cm-drop-2", level >= 2);
            wrap.classList.toggle("cm-drop-3", level >= 3);
            wrap.classList.toggle("cm-drop-4", level >= 4);
            wrap.classList.toggle(
                "cm-tb-noseg",
                forceCompact || availWrapW < needTopSeg,
            );
            wrap.classList.toggle("cm-tb-noclock", availWrapW < needTopClock);
            wrap.classList.toggle("cm-tb-notitle", availWrapW < needTopTitle);
        };

        const syncFit = (remeasure = false) => {
            if (!root?.isConnected || minimized) return;
            if (remeasure || !metrics.ready) measureMetrics();
            applyFit();
        };

        const scheduleFit = (remeasure = false) => {
            if (cancelled || !root?.isConnected || minimized) return;
            if (fitRaf) cancelAnimationFrame(fitRaf);
            fitRaf = requestAnimationFrame(() => {
                fitRaf = 0;
                syncFit(remeasure);
            });
        };

        // Retry up to 3 times if CaseMon2 has not rendered the table or LM/BAU rows yet.
        const locateTable = async () => {
            if (isLocating) return false;
            isLocating = true;
            activeTask?.stop();
            const task = (activeTask = loader.start("Loading Dash"));
            const finishTask = (warnMsg) => {
                if (activeTask === task) activeTask = null;
                if (warnMsg && !cancelled) task.warn(warnMsg, 2500);
                else task.stop();
            };
            const refreshBtn = q("#cm-refresh-btn");
            const bannerRetry = q("#cm-banner-retry");
            if (refreshBtn) refreshBtn.disabled = true;
            if (bannerRetry) bannerRetry.disabled = true;
            try {
                setBanner("");
                for (let attempt = 0; attempt <= MAX_RERUNS; attempt++) {
                    if (cancelled) return false;
                    const suffix = attempt
                        ? ` (retry ${attempt}/${MAX_RERUNS})`
                        : "";
                    setState(`Loading CaseMon2 agent data${suffix}...`, "", true);
                    task.update(
                        attempt
                            ? `Retrying Dash (${attempt}/${MAX_RERUNS})`
                            : "Loading Dash",
                    );

                    videoToggleClicked = false;
                    clickVideoToggle();
                    target = $(".agent-table-container");
                    for (let i = 0; i < 16 && !target; i++) {
                        await wait(150);
                        if (cancelled) return false;
                        clickVideoToggle();
                        target = $(".agent-table-container");
                    }

                    if (target) {
                        attachObserver(target);
                        let renderErr = false;
                        for (let i = 0; i < 15; i++) {
                            if (cancelled) return false;
                            if (i < 14) clickVideoToggle();
                            const n = update(true);
                            if (n > 0) {
                                finishTask();
                                return true;
                            }
                            if (n === -2) {
                                renderErr = true;
                                break;
                            }
                            if (i < 14) await wait(150);
                        }
                        if (renderErr) {
                            if (!cancelled) {
                                setBanner("Could not refresh agent table.");
                                setState(
                                    "Could not refresh agent table.",
                                    "Retry",
                                    false,
                                );
                                finishTask("Could not refresh agent table");
                            }
                            return false;
                        }
                    }

                    if (attempt < MAX_RERUNS) await wait(800);
                }

                if (cancelled) return false;
                if (!target) {
                    console.warn(
                        "Dash: .agent-table-container not found after 3 retries.",
                    );
                    stale = true;
                    syncChrome();
                    setState(
                        "Agent table not found after 3 retries. Open the CaseMon2 Agents tab, then click Retry.",
                        "Retry",
                        false,
                    );
                    finishTask("Agent table not found");
                    return false;
                }
                const n = update(false);
                if (n > 0) {
                    finishTask();
                    return true;
                }
                finishTask(
                    n === -2
                        ? "Could not refresh agent table"
                        : "No LM/BAU agent data found",
                );
                return false;
            } finally {
                isLocating = false;
                if (activeTask === task) {
                    activeTask = null;
                    task.stop();
                }
                if (refreshBtn?.isConnected) refreshBtn.disabled = false;
                if (bannerRetry?.isConnected) bannerRetry.disabled = false;
            }
        };

        const copyText = async (val) => {
            if (navigator.clipboard?.writeText) {
                try {
                    await navigator.clipboard.writeText(val);
                    return true;
                } catch {}
            }
            const prevFocus = document.activeElement;
            let ta = null;
            try {
                ta = document.createElement("textarea");
                ta.value = val;
                ta.setAttribute("readonly", "");
                ta.style.cssText =
                    "position:fixed;opacity:0;pointer-events:none;";
                document.body.appendChild(ta);
                ta.select();
                return document.execCommand("copy");
            } catch {
                return false;
            } finally {
                ta?.remove();
                if (prevFocus?.isConnected) prevFocus.focus?.();
            }
        };

        const activateRow = async (rowEl) => {
            const ldap = rowEl?.dataset?.ldap;
            if (!ldap) return;
            const ok = await copyText(ldap);
            if (!root.isConnected || !rowEl.isConnected) return;
            if (ok) {
                let badge = $(".tag-copied", rowEl);
                if (!badge) {
                    badge = document.createElement("span");
                    badge.className = "tag-copied";
                    badge.setAttribute("aria-hidden", "true");
                    badge.textContent = "Copied";
                    rowEl.appendChild(badge);
                }
                clearTimeout(copyTimers.get(rowEl));
                copyTimers.set(
                    rowEl,
                    setTimeout(() => {
                        copyTimers.delete(rowEl);
                        badge?.remove();
                    }, 1400),
                );
                announce(`Copied ${ldap}`);
            } else {
                announce(`Could not copy ${ldap}`);
            }
            if (target?.isConnected) {
                const srcRow = $$("tbody tr", target).find(
                    (r) => txt(r.querySelectorAll("td")[1]) === ldap,
                );
                const reduced = window.matchMedia?.(
                    "(prefers-reduced-motion: reduce)",
                )?.matches;
                srcRow?.scrollIntoView?.({
                    block: "center",
                    behavior: reduced ? "auto" : "smooth",
                });
            }
        };

        onViewportChange = () => scheduleFit(false);
        if (typeof ResizeObserver === "function") {
            resizeObs = new ResizeObserver(() => scheduleFit(false));
            resizeObs.observe(root);
        } else {
            window.addEventListener("resize", onViewportChange);
        }

        onKeyDown = (e) => {
            if (!root.isConnected || e.ctrlKey || e.metaKey || e.altKey) return;
            const ae = document.activeElement;
            const insideDash = Boolean(ae && root.contains(ae));
            const isInput = Boolean(
                ae?.isContentEditable ||
                    ae?.matches?.("input, textarea, select"),
            );
            if (e.key === "Escape") {
                if (minimized) return;
                if (
                    !insideDash &&
                    (isInput ||
                        $(
                            '[role="dialog"]:not(#cm-root *), dialog[open]:not(#cm-root *), [role="menu"]:not(#cm-root *), [role="listbox"]:not(#cm-root *)',
                        ))
                )
                    return;
                e.preventDefault();
                setMinimized(true);
                announce("Team Status minimized");
                return;
            }
            if (!insideDash || isInput) return;
            if (e.key === "m" || e.key === "M") {
                e.preventDefault();
                setMinimized(!minimized);
                announce(
                    minimized
                        ? "Team Status minimized"
                        : "Team Status expanded",
                );
            } else if (
                isVongoc &&
                (e.key === "v" || e.key === "V") &&
                !minimized &&
                Boolean(q("#cm-layout-seg")?.offsetParent)
            ) {
                e.preventDefault();
                setLayout(!full);
            }
        };
        window.addEventListener("keydown", onKeyDown);

        heartbeat = setInterval(() => {
            if (cancelled || isLocating) return;
            if (!root.isConnected) {
                stopDash();
                return;
            }
            if (!target || !target.isConnected) {
                const next = $(".agent-table-container");
                if (next) {
                    target = next;
                    attachObserver(target);
                    update();
                } else if (!stale) {
                    stale = true;
                    syncChrome();
                    setBanner("Agent table disconnected.");
                }
            }
        }, 5000);

        root.addEventListener(
            "error",
            (e) => {
                if (
                    e.target?.matches?.(
                        ".row-avatar, .row-ico img, .row-right img",
                    )
                ) {
                    e.target.style.display = "none";
                    if (e.target.matches(".row-right img")) scheduleFit(true);
                }
            },
            true,
        );

        root.addEventListener("click", (e) => {
            if (e.target.closest("#cm-close")) return G.teardown();
            if (e.target.closest("#cm-minimize")) return setMinimized(true);
            if (e.target.closest("#cm-mini-pill")) return setMinimized(false);
            const segBtn = e.target.closest(".cm-seg-btn");
            if (segBtn) {
                setLayout(segBtn.dataset.layout === "full");
                return;
            }
            if (
                e.target.closest("#cm-refresh-btn") ||
                e.target.closest("#cm-banner-retry")
            ) {
                if (!target || !target.isConnected) {
                    locateTable();
                } else {
                    videoToggleClicked = false;
                    clickVideoToggle();
                    update();
                    announce(`Refreshed at ${fmtClock()}`);
                    const btn = q("#cm-refresh-btn");
                    if (btn && !btn.hidden) {
                        clearTimeout(refreshTimer);
                        btn.textContent = `Checked ${fmtClock()}`;
                        refreshTimer = setTimeout(() => {
                            if (
                                btn.isConnected &&
                                !btn.hidden &&
                                btn.textContent.startsWith("Checked ")
                            )
                                btn.textContent = "Refresh";
                        }, 1500);
                    }
                }
                return;
            }
            const rowEl = e.target.closest(".cm-row");
            if (rowEl) activateRow(rowEl);
        });

        window.__TDCX_FEATURE__ = "Dash";
        syncLayoutBtn();
        syncFit(true);
        document.fonts?.ready?.then(() => scheduleFit(true));
        await locateTable();
    };

    /* ============================================================
     * MODULE 2: TDCX LOADER (GitHub jsDelivr + Apps Script fallback)
     * ============================================================ */
    const initLoader = () => {
        const GH_UNIT_BASE =
            "https://cdn.jsdelivr.net/gh/MeinHserhT/tdcx@main/all/work/unit/";
        const APP_ID =
            "AKfycbxrNdEKHtfIT6JvM7rFj6RcrEaP-6XRF7IiY1Frx4YUIjSe3j_Q9ZZLVBbkVEL4r5_d1g";
        const APPS_SCRIPT_URL =
            `https://script.google.com/a/macros/google.com/s/${APP_ID}/exec`;
        const hostQ = `host=${encodeURIComponent(location.host)}`;
        const targetUnit =
            location.protocol === "chrome-extension:"
                ? { name: "QPlusAutomator", file: "QPlusAutomator.js" }
                : host.includes("cases.connect") && host.endsWith(".google.com")
                  ? { name: "CaseConnect", file: "CaseConnect.js" }
                  : isAdwordsHost
                    ? { name: "AdWords", file: "Adwords.js", noPopup: true }
                    : { name: "TagInspector", file: "TagInspector.js" };

        const getLdap = () => {
            try {
                let p =
                    localStorage.getItem("toolytics_profile") ||
                    localStorage.getItem("TOOLYTICS_PROFILE");
                if (!p) {
                    const k = Object.keys(localStorage).find(
                        (key) => key.toLowerCase() === "toolytics_profile",
                    );
                    if (k) p = localStorage.getItem(k);
                }
                if (p?.trim()) return p.replace(/['"]+/g, "").trim();
            } catch {}
            return getProfileLdap() || "Unknown";
        };

        let settled = false;
        let loaderScript = null;
        let attemptTimer = null;
        const loadTask = loader.start(`Loading ${targetUnit.name}`);

        const detachAttempt = () => {
            clearTimeout(attemptTimer);
            attemptTimer = null;
            if (loaderScript) {
                loaderScript.onload = loaderScript.onerror = null;
                loaderScript.remove();
                loaderScript = null;
            }
        };

        const finishAttempt = () => {
            settled = true;
            G.loadingAt = 0;
            detachAttempt();
        };

        // Unit IIFEs invoke G.teardown() synchronously before <script>.onload, so settling here keeps late onload a no-op.
        const clearLoader = () => {
            if (!settled) finishAttempt();
            loadTask.stop();
        };

        const launchFallback = () => {
            if (settled) return;
            finishAttempt();
            if (targetUnit.noPopup) {
                console.warn(
                    `TDCX: ${targetUnit.name} loader failed; standalone popup skipped.`,
                );
                loadTask.warn(`${targetUnit.name} loader failed`);
                return;
            }
            let popup = null;
            try {
                popup = window.open(
                    `${APPS_SCRIPT_URL}?page=standalone&${hostQ}&user=${encodeURIComponent(getLdap())}&from=${encodeURIComponent(location.href)}`,
                    "TDCXHub",
                    "width=450,height=850,scrollbars=yes,resizable=yes",
                );
            } catch {}
            console.warn(
                popup
                    ? "TDCX: loader failed. Opened standalone fallback."
                    : "TDCX: loader failed and fallback popup was blocked.",
            );
            loadTask.warn(popup ? "Fallback opened" : "Loader failed");
        };

        const loadScript = (url, timeoutMs, onFail, requireHandOff = false) => {
            if (settled) return;
            detachAttempt();
            $("#omnitool-tdcx-loader")?.remove();
            delete window.__TDCX_FEATURE__;
            G.loadingAt = Date.now();
            const s = document.createElement("script");
            loaderScript = s;
            s.id = "omnitool-tdcx-loader";
            const fail = () => {
                if (settled || loaderScript !== s) return;
                detachAttempt();
                onFail();
            };
            s.onerror = fail;
            s.onload = () => {
                if (settled || loaderScript !== s) return;
                if (requireHandOff) return fail();
                clearLoader();
                console.log(
                    `TDCX: loaded ${window.__TDCX_FEATURE__ || targetUnit.name}`,
                );
            };
            try {
                s.src = toSafeURL(url);
                attemptTimer = setTimeout(fail, timeoutMs);
                mountPoint().appendChild(s);
            } catch {
                fail();
            }
        };

        cleanups.push(clearLoader);
        loadScript(
            `${GH_UNIT_BASE}${targetUnit.file}`,
            8000,
            () => {
                console.warn(
                    `TDCX: ${targetUnit.name} jsDelivr failed, retrying via Apps Script.`,
                );
                loadTask.update("Retrying via Apps Script");
                loadScript(
                    `${APPS_SCRIPT_URL}?page=loader&${hostQ}&t=${Date.now()}`,
                    10000,
                    launchFallback,
                );
            },
            true,
        );
    };

    /* ============================================================
     * MODULE 3: SCREENSHOT DOWNLOADER (original bytes redirect)
     * ============================================================ */
    const initScreenshotDownload = () => {
        const id = location.pathname.split("/").filter(Boolean)[0];
        if (!id) {
            console.warn(
                "Screenshot: no image ID found in URL pathname.",
            );
            loader.warn("No screenshot image ID found", 2500);
            return;
        }

        window.__TDCX_FEATURE__ = "Screenshot";
        const loadTask = loader.start("Downloading original screenshot");
        let doneTimer = null;
        const cleanup = () => {
            clearTimeout(doneTimer);
            doneTimer = null;
            window.removeEventListener("pagehide", cleanup);
            loadTask.stop();
        };
        window.addEventListener("pagehide", cleanup, { once: true });
        cleanups.push(cleanup);

        location.href = `https://screenshot.usercontent.corp.google.com/download/v1/images/${encodeURIComponent(id)}:download?alt=media&contentDispositionAttachment=true&originalBytes=true`;
        doneTimer = setTimeout(() => {
            doneTimer = null;
            window.removeEventListener("pagehide", cleanup);
            loadTask.done("Download started", 900);
        }, 1200);
    };

    /* ============================================================
     * BOOT: route by hostname
     * ============================================================ */
    const safeRun = (name, fn) => {
        const onErr = (e) => {
            console.error(`Omnitool: ${name} failed`, e);
            try {
                G.teardown?.();
            } catch {}
            loader.clear();
            loader.warn(`${name} failed`, 2500);
        };
        try {
            Promise.resolve(fn()).catch(onErr);
        } catch (e) {
            onErr(e);
        }
    };

    const runOnReady = (name, fn) => {
        if (document.readyState !== "loading") return safeRun(name, fn);
        const readyTask = loader.start(`Waiting for page (${name})`);
        const onReady = () => {
            readyTask.stop();
            safeRun(name, fn);
        };
        document.addEventListener("DOMContentLoaded", onReady, { once: true });
        cleanups.push(() => {
            readyTask.stop();
            document.removeEventListener("DOMContentLoaded", onReady);
        });
    };

    if (isDashHost) {
        runOnReady("dash", initDash);
    } else if (isScreenshotHost) {
        safeRun("screenshot", initScreenshotDownload);
    } else {
        safeRun("loader", initLoader);
    }
})();
