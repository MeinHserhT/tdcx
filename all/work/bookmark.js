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
        !isAdwordsHost &&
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
        const def = window.trustedTypes?.defaultPolicy;
        const prev = G.tt;
        return (G.tt = policy || {
            createHTML: (s) =>
                prev?.createHTML
                    ? prev.createHTML(s)
                    : def?.createHTML
                      ? def.createHTML(s)
                      : s,
            createScriptURL: (s) =>
                prev?.createScriptURL
                    ? prev.createScriptURL(s)
                    : def?.createScriptURL
                      ? def.createScriptURL(s)
                      : s,
        });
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

        const root = document.createElement("div");
        root.id = "omnitool-loader-status";
        root.setAttribute("role", "status");
        root.setAttribute("aria-live", "polite");
        root.setAttribute("aria-label", initialLabel || "Loading");
        root.style.cssText = `all:initial;position:fixed;bottom:${initialBottom}px;left:20px;z-index:2147483647;box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;width:36px;height:36px;border-radius:50%;background-color:rgba(255,255,255,0.94);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);border:1px solid rgba(15,23,42,0.1);box-shadow:0 4px 12px rgba(15,23,42,0.12),0 1px 2px rgba(15,23,42,0.06);pointer-events:none;user-select:none;transition:bottom 180ms cubic-bezier(0.16, 1, 0.3, 1),background-color 180ms ease,border-color 180ms ease,box-shadow 180ms ease;`;

        const svg = svgEl(
            "svg",
            {
                width: 24,
                height: 24,
                viewBox: "0 0 28 28",
                "aria-hidden": "true",
            },
            root,
        );
        svg.style.cssText =
            "display:block;width:24px;height:24px;min-width:24px;min-height:24px;overflow:visible;";

        const spinGroup = svgEl("g", {}, svg);
        spinGroup.style.transition = "opacity 160ms ease";

        // Subtle hairline track
        svgEl(
            "circle",
            {
                cx: 14,
                cy: 14,
                r: 10,
                fill: "none",
                stroke: "rgba(24,24,27,0.09)",
                "stroke-width": 1.8,
            },
            spinGroup,
        );

        // Outer elastic sweeping arc (clockwise, circumference 2*pi*10 ≈ 62.83)
        const outerWrap = svgEl("g", {}, spinGroup);
        outerWrap.style.transformOrigin = "14px 14px";
        outerWrap.style.transformBox = "view-box";
        const outerArc = svgEl(
            "circle",
            {
                cx: 14,
                cy: 14,
                r: 10,
                fill: "none",
                stroke: "#18181B",
                "stroke-width": 2.2,
                "stroke-linecap": "round",
                "stroke-dasharray": "22 41",
                "stroke-dashoffset": 0,
            },
            outerWrap,
        );

        // Inner counter-rotating symmetrical dual-arc reticle (r=5.4, circumference ≈ 33.93)
        const innerWrap = svgEl("g", {}, spinGroup);
        innerWrap.style.transformOrigin = "14px 14px";
        innerWrap.style.transformBox = "view-box";
        svgEl(
            "circle",
            {
                cx: 14,
                cy: 14,
                r: 5.4,
                fill: "none",
                stroke: "#71717A",
                "stroke-width": 1.65,
                "stroke-linecap": "round",
                "stroke-dasharray": "7.5 9.46",
            },
            innerWrap,
        );

        // Center anchor dot
        svgEl(
            "circle",
            { cx: 14, cy: 14, r: 1.35, fill: "#18181B" },
            spinGroup,
        );

        // Success checkmark icon
        const doneGroup = svgEl("g", {}, svg);
        doneGroup.style.transformOrigin = "14px 14px";
        doneGroup.style.transformBox = "view-box";
        doneGroup.style.opacity = "0";
        svgEl(
            "circle",
            {
                cx: 14,
                cy: 14,
                r: 9.5,
                fill: "rgba(22,163,74,0.1)",
                stroke: "#16A34A",
                "stroke-width": 1.8,
            },
            doneGroup,
        );
        svgEl(
            "path",
            {
                d: "M9.8 14.3 L12.7 17.2 L18.4 11.2",
                fill: "none",
                stroke: "#15803D",
                "stroke-width": 2,
                "stroke-linecap": "round",
                "stroke-linejoin": "round",
            },
            doneGroup,
        );

        // Warning / timeout icon
        const warnGroup = svgEl("g", {}, svg);
        warnGroup.style.transformOrigin = "14px 14px";
        warnGroup.style.transformBox = "view-box";
        warnGroup.style.opacity = "0";
        svgEl(
            "circle",
            {
                cx: 14,
                cy: 14,
                r: 9.5,
                fill: "rgba(217,119,6,0.1)",
                stroke: "#D97706",
                "stroke-width": 1.8,
            },
            warnGroup,
        );
        svgEl(
            "line",
            {
                x1: 14,
                y1: 9.2,
                x2: 14,
                y2: 14.8,
                stroke: "#B45309",
                "stroke-width": 2,
                "stroke-linecap": "round",
            },
            warnGroup,
        );
        svgEl(
            "circle",
            { cx: 14, cy: 18.2, r: 1.15, fill: "#B45309" },
            warnGroup,
        );

        (document.body || document.documentElement).appendChild(root);

        if (!reducedMotion) {
            runAnim(
                rootAnims,
                root,
                [
                    { opacity: 0, transform: "translateY(8px) scale(0.9)" },
                    { opacity: 1, transform: "translateY(0) scale(1)" },
                ],
                { duration: 200, easing: "cubic-bezier(0.16, 1, 0.3, 1)" },
            );
        }

        const startSpinAnims = () => {
            if (reducedMotion || spinAnims.length) return;
            runAnim(
                spinAnims,
                outerWrap,
                [
                    { transform: "rotate(-90deg)" },
                    { transform: "rotate(270deg)" },
                ],
                { duration: 1800, iterations: Infinity, easing: "linear" },
            );
            runAnim(
                spinAnims,
                outerArc,
                [
                    { strokeDasharray: "6 57", strokeDashoffset: 0 },
                    {
                        strokeDasharray: "40 23",
                        strokeDashoffset: -14,
                        offset: 0.5,
                    },
                    { strokeDasharray: "6 57", strokeDashoffset: -62.83 },
                ],
                {
                    duration: 1350,
                    iterations: Infinity,
                    easing: "cubic-bezier(0.4, 0, 0.2, 1)",
                },
            );
            runAnim(
                spinAnims,
                innerWrap,
                [
                    { transform: "rotate(360deg)" },
                    { transform: "rotate(0deg)" },
                ],
                {
                    duration: 1500,
                    iterations: Infinity,
                    easing: "cubic-bezier(0.45, 0.05, 0.55, 0.95)",
                },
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

        let mode = null;
        let removing = false;
        let exitTimer = null;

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
            else stopList(spinAnims);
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
            root.style.backgroundColor = cfg.bg;
            root.style.borderColor = cfg.border;
            root.style.boxShadow = cfg.shadow;
        };

        setMode(initialMode, initialLabel);

        const destroyNow = () => {
            removing = true;
            clearTimeout(exitTimer);
            exitTimer = null;
            stopList(spinAnims);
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
                typeof root.animate !== "function"
            )
                return finish();
            stopList(rootAnims);
            const exitAnim = runAnim(
                rootAnims,
                root,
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
            for (const sel of [
                "#qm-panel",
                "#gpt-aw-container",
                "#cm-wrap-shell",
                "#cm-mini-pill",
            ]) {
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

        const showTerminal = (
            kind,
            label,
            delay,
            ownerToken = null,
            onDismiss = null,
        ) => {
            if (getActiveEntry()) {
                syncActive();
                if (onDismiss) setTimeout(onDismiss, delay);
                return;
            }
            ensureUI(label, kind);
            terminalOwner = ownerToken;
            dismissTimer = setTimeout(() => {
                dismissTimer = null;
                terminalOwner = null;
                hideUI();
                onDismiss?.();
            }, delay);
        };

        const dropTask = (token) => {
            const entry = tasks.get(token);
            if (!entry) return null;
            clearTimeout(entry.timeoutId);
            entry.timeoutId = null;
            tasks.delete(token);
            return entry;
        };

        const start = (label = "Loading", opts = {}) => {
            const token = nextToken++;
            const entry = {
                label: label || "Loading",
                active: true,
                timeoutId: null,
            };

            if (opts.timeout > 0) {
                entry.timeoutId = setTimeout(() => {
                    if (!tasks.has(token)) return;
                    dropTask(token);
                    opts.onTimeout?.();
                    showTerminal(
                        "warn",
                        opts.timeoutLabel || `${entry.label} timed out`,
                        opts.timeoutDelay ?? 2500,
                        token,
                        opts.onTimeoutEnd,
                    );
                }, opts.timeout);
            }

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
            for (const entry of tasks.values()) clearTimeout(entry.timeoutId);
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
        active: {
            prio: 1,
            max: 3600,
            label: "Active",
            bar: "#15803D",
            track: "#D4D4D8",
            ico: "active",
            overAlert: false,
        },
        video: {
            prio: 2,
            max: 2700,
            label: "Video",
            bar: "#7E22CE",
            track: "#D4D4D8",
            ico: "video",
            overAlert: true,
        },
        phone: {
            prio: 2.5,
            max: 2700,
            label: "Phone",
            bar: "#B91C1C",
            track: "#D4D4D8",
            ico: "phone",
            overAlert: true,
        },
        "lunch-break": {
            prio: 4,
            max: 3600,
            label: "Lunch Break",
            bar: "#A16207",
            track: "#D4D4D8",
            ico: "lunch",
            overAlert: true,
        },
        email: {
            prio: 3,
            max: 900,
            label: "Email",
            bar: "#0369A1",
            track: "#D4D4D8",
            ico: "email",
            overAlert: true,
        },
        "coffee-break": {
            prio: 5,
            max: 900,
            label: "Coffee Break",
            bar: "#C2410C",
            track: "#D4D4D8",
            ico: "coffee",
            overAlert: true,
        },
        break: {
            prio: 6,
            max: 900,
            label: "Break",
            bar: "#52525B",
            track: "#D4D4D8",
            ico: "break",
            overAlert: true,
        },
        default: {
            prio: 99,
            max: 2700,
            label: "Other",
            bar: "#52525B",
            track: "#D4D4D8",
            ico: "break",
            overAlert: false,
        },
    };

    const DASH_ICONS = {
        active: '<circle cx="8" cy="8" r="5.8"/><path d="M5.4 8.2l1.8 1.8 3.5-3.8"/>',
        video: '<rect x="1.5" y="4" width="9" height="8" rx="1.5"/><path d="M10.5 6.8l4-2.3v7l-4-2.3"/>',
        phone: '<path d="M3.2 2.5h2.4l1.1 2.8-1.5 1.1a8.2 8.2 0 0 0 4.4 4.4l1.1-1.5 2.8 1.1v2.4a1.2 1.2 0 0 1-1.2 1.2A10.8 10.8 0 0 1 2 3.7a1.2 1.2 0 0 1 1.2-1.2z"/>',
        lunch: '<path d="M4.5 2v5.5M3 2v3.2a1.5 1.5 0 0 0 3 0V2M4.5 7.5V14M11.5 2v12M11.5 2c1.4 0 2.5 1.2 2.5 3.2 0 1.4-.6 2.3-2.5 2.3"/>',
        email: '<rect x="2" y="3.2" width="12" height="9.6" rx="1.5"/><path d="M2.5 4.2L8 8.5l5.5-4.3"/>',
        coffee: '<path d="M3 6h7.5v4.2a3.3 3.3 0 0 1-3.3 3.3H6.3A3.3 3.3 0 0 1 3 10.2V6zM10.5 6.8h1.3a1.7 1.7 0 0 1 0 3.4h-1.3M5 2.5v1.5M8 2.5v1.5"/>',
        break: '<circle cx="8" cy="8" r="5.8"/><path d="M6.4 5.7v4.6M9.6 5.7v4.6"/>',
        warn: '<path d="M8 2.2L14 13H2L8 2.2zM8 6.4v2.8M8 11.1h.01"/>',
        close: '<path d="M4 4l8 8M12 4l-8 8"/>',
        minimize: '<path d="M3.5 8h9"/>',
        expand: '<path d="M4.5 10l3.5-3.5L11.5 10"/>',
        chevron: '<path d="M4.5 6l3.5 3.5L11.5 6"/>',
    };

    const dashSvg = (name, size = 14) =>
        `<svg class="cm-svg" width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${DASH_ICONS[name] || DASH_ICONS.break}</svg>`;

    const fmtTime = (s) =>
        String(s || "")
            .replace(/(\d+)\s*([hms])/gi, (_, n, u) => `${n}${u.toLowerCase()}`)
            .replace(/\s+/g, " ")
            .trim();
    const parseSecs = (s) =>
        [...String(s || "").matchAll(/(\d+)\s*([hms])/gi)].reduce(
            (a, m) =>
                a +
                parseInt(m[1], 10) *
                    ({ h: 3600, m: 60, s: 1 }[m[2].toLowerCase()] || 0),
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
        (cell?.textContent?.match(/[a-zA-Z\s]+/)?.[0] || "")
            .trim()
            .toLowerCase()
            .replace(/\s+/g, "-");
    const txt = (cell) => cell?.textContent?.trim() || "";
    const initialsOf = (name) =>
        String(name || "?")
            .replace(/[^a-zA-Z0-9]/g, "")
            .slice(0, 2)
            .toUpperCase() || "?";

    const sectionHtml = (key, title) => {
        const pill = (cls, id, filter, tip, lbl, hide = false, pressed = false) =>
            `<button type="button" class="cm-pill ${cls}" id="cnt-${id}-${key}" data-sec="${key}" data-filter="${filter}" aria-pressed="${pressed ? "true" : "false"}" title="${tip}"${hide ? " hidden" : ""}>${lbl} 0</button>`;
        return `
        <section class="cm-section" id="cm-card-${key}" aria-labelledby="cm-title-${key}" hidden>
            <div class="cm-sec-head">
                <div class="cm-sec-top">
                    <h3 class="cm-sec-title" id="cm-title-${key}">
                        <button type="button" class="cm-sec-toggle" data-sec="${key}" aria-expanded="true" aria-controls="cm-list-${key}">
                            ${dashSvg("chevron", 13)}
                            <span>${title}</span>
                        </button>
                    </h3>
                    <span class="cm-warn-badge" id="cm-health-warn-${key}" role="status" aria-live="polite" aria-label="${title}: low availability, fewer than 20% active" title="Fewer than 20% of agents are Active" hidden>${dashSvg("warn", 12)}Low (&lt;20%)</span>
                </div>
                <div class="cm-stats" role="group" aria-label="Filter ${title} by status">
                    ${pill("pill-act", "act", "active", "Filter: Active and available", "Active")}
                    ${pill("pill-call", "phn", "call", "Filter: On Phone or Video call", "Call")}
                    ${pill("pill-email", "eml", "email", "Filter: Handling Email", "Email", true)}
                    ${pill("pill-brk", "brk", "break", "Filter: On Break, Lunch, or Coffee", "Break")}
                    ${pill("pill-oth", "oth", "other", "Filter: Other status", "Other", true)}
                    ${pill("pill-tot", "tot", "all", "Show all agents in this pool", "All", false, true)}
                </div>
                <div class="cm-cols" id="cm-cols-${key}" aria-hidden="true">
                    <span class="col-agent">Agent</span>
                    <span class="col-num col-last-full">Last Change</span>
                    <span class="col-num col-last-compact">Last / State</span>
                    <span class="col-num col-instate">In State</span>
                    <span class="col-ico"></span>
                </div>
            </div>
            <div class="cm-list" id="cm-list-${key}"></div>
        </section>`;
    };

    const DASH_CSS = `
#cm-root {
    --cm-bg: #FFFFFF;
    --cm-bg-subtle: #F4F4F5;
    --cm-bg-group: #FAFAFA;
    --cm-border: #D4D4D8;
    --cm-divider: #E4E4E7;
    --cm-ink: #18181B;
    --cm-muted: #52525B;
    --cm-btn-border: #71717A;
    --cm-focus: #2563EB;
    --cm-full-grid: minmax(0, 1fr) 84px 76px 24px;
    --cm-compact-grid: minmax(0, 1fr) 82px 24px;
    position: fixed;
    top: 56px;
    right: 16px;
    bottom: 16px;
    z-index: 2147483640;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    justify-content: flex-start;
    max-width: calc(100vw - 24px);
    pointer-events: none;
    font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    font-size: 12px;
    line-height: 1.35;
    color: var(--cm-ink);
    -webkit-font-smoothing: antialiased;
}
#cm-root, #cm-root * { box-sizing: border-box; }
#cm-root [hidden] { display: none !important; }
#cm-root .cm-sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
}
#cm-root button {
    font-family: inherit;
    cursor: pointer;
    color: inherit;
}
#cm-root button:disabled {
    cursor: not-allowed;
    opacity: 0.6;
}
#cm-root button:focus-visible {
    outline: 2px solid var(--cm-focus);
    outline-offset: -2px;
}
#cm-root .cm-row:focus-visible {
    outline: 2px solid var(--cm-focus);
    outline-offset: 2px;
}
#cm-root .cm-svg { display: block; flex-shrink: 0; }

#cm-root .cm-wrap {
    pointer-events: auto;
    width: min(408px, calc(100vw - 24px));
    max-height: 100%;
    background: var(--cm-bg);
    border: 1px solid var(--cm-border);
    border-radius: 14px;
    box-shadow: 0 12px 32px rgba(24, 24, 27, 0.14), 0 2px 6px rgba(24, 24, 27, 0.06);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    transition: width 180ms cubic-bezier(0.16, 1, 0.3, 1);
}
#cm-root .cm-wrap.cm-full {
    width: min(452px, calc(100vw - 24px));
}

#cm-root .cm-topbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding: 9px 12px;
    background: var(--cm-bg-subtle);
    border-bottom: 1px solid var(--cm-divider);
    flex-shrink: 0;
}
#cm-root .cm-brand {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    overflow: hidden;
}
#cm-root .cm-live-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: #15803D;
    flex-shrink: 0;
}
#cm-root .cm-live-dot.is-warn { background: #DC2626; }
#cm-root .cm-live-dot.is-stale { background: #C2410C; }
#cm-root .cm-live-dot.is-idle { background: #71717A; }
#cm-root .cm-title {
    margin: 0;
    font-size: 15px;
    font-weight: 600;
    color: var(--cm-ink);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}
#cm-root .cm-updated {
    font-size: 11px;
    font-weight: 500;
    color: var(--cm-muted);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    flex-shrink: 0;
}
#cm-root .cm-actions {
    display: flex;
    align-items: center;
    gap: 5px;
    flex-shrink: 0;
}
#cm-root .cm-seg {
    display: inline-flex;
    align-items: center;
    height: 28px;
    padding: 1px;
    background: #E4E4E7;
    border: 1px solid var(--cm-btn-border);
    border-radius: 7px;
}
#cm-root .cm-seg-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 24px;
    padding: 0 6px;
    border: 0;
    border-radius: 5px;
    background: transparent;
    color: #3F3F46;
    font-size: 11px;
    font-weight: 600;
    white-space: nowrap;
    transition: background-color 140ms ease, color 140ms ease;
}
#cm-root .cm-seg-btn:hover {
    color: #09090B;
}
#cm-root .cm-seg-btn[aria-pressed="true"] {
    background: #18181B;
    color: #FFFFFF;
}
#cm-root .cm-btn,
#cm-root .cm-icon-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    height: 28px;
    background: var(--cm-bg);
    border: 1px solid var(--cm-btn-border);
    border-radius: 7px;
    color: var(--cm-ink);
    font-size: 11px;
    font-weight: 600;
    padding: 0 9px;
    white-space: nowrap;
    transition: background-color 140ms ease, border-color 140ms ease;
}
#cm-root .cm-icon-btn {
    width: 28px;
    padding: 0;
}
#cm-root .cm-btn:hover,
#cm-root .cm-icon-btn:hover {
    background: #E4E4E7;
    border-color: #3F3F46;
}
#cm-root .cm-btn:active,
#cm-root .cm-icon-btn:active {
    background: #D4D4D8;
}
#cm-root .cm-close:hover {
    background: #FEE2E2;
    border-color: #DC2626;
    color: #991B1B;
}

#cm-root .cm-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 12px;
    background: #FEE2E2;
    border-bottom: 1px solid #FCA5A5;
    color: #991B1B;
    font-size: 11.5px;
    font-weight: 500;
    flex-shrink: 0;
}

#cm-root .cm-body {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
    scrollbar-width: thin;
    scrollbar-color: #71717A transparent;
}
#cm-root .cm-body::-webkit-scrollbar { width: 6px; }
#cm-root .cm-body::-webkit-scrollbar-track { background: transparent; }
#cm-root .cm-body::-webkit-scrollbar-thumb { background: #71717A; border-radius: 9999px; }

#cm-root .cm-state {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 10px;
    padding: 16px 14px;
}
#cm-root .cm-state-msg {
    margin: 0;
    font-size: 12px;
    font-weight: 500;
    color: var(--cm-muted);
    line-height: 1.45;
}
#cm-root .cm-skel-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
    width: 100%;
}
#cm-root .cm-skel {
    height: 44px;
    border-radius: 10px;
    background: #F4F4F5;
    border: 1px solid #E4E4E7;
}

#cm-root .cm-section {
    display: flex;
    flex-direction: column;
    border-top: 1px solid var(--cm-divider);
}
#cm-root .cm-section:first-of-type {
    border-top: 0;
}
#cm-root .cm-sec-head {
    position: sticky;
    top: 0;
    z-index: 3;
    background: var(--cm-bg-group);
    border-bottom: 1px solid var(--cm-divider);
    padding: 8px 12px 0 12px;
    display: flex;
    flex-direction: column;
    gap: 6px;
}
#cm-root .cm-sec-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
}
#cm-root .cm-sec-title {
    margin: 0;
    font-size: 12px;
    font-weight: 600;
}
#cm-root .cm-sec-toggle {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    background: transparent;
    border: 0;
    padding: 3px 6px;
    margin-left: -6px;
    border-radius: 5px;
    font-size: 12px;
    font-weight: 600;
    color: var(--cm-ink);
    min-height: 24px;
    transition: background-color 140ms ease, color 140ms ease;
}
#cm-root .cm-sec-toggle:hover {
    color: #09090B;
    background: #E4E4E7;
}
#cm-root .cm-sec-toggle .cm-svg {
    color: var(--cm-muted);
    transition: transform 150ms ease;
}
#cm-root .cm-section.is-collapsed .cm-sec-toggle .cm-svg {
    transform: rotate(-90deg);
}
#cm-root .cm-wrap .cm-section.is-collapsed .cm-cols,
#cm-root .cm-wrap .cm-section.is-collapsed .cm-list {
    display: none;
}
#cm-root .cm-warn-badge {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 7px;
    border-radius: 6px;
    background: #FEE2E2;
    border: 1px solid #DC2626;
    color: #991B1B;
    font-size: 11px;
    font-weight: 600;
    white-space: nowrap;
}
#cm-root .cm-stats {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 5px;
    padding-bottom: 8px;
}
#cm-root .cm-pill {
    display: inline-flex;
    align-items: center;
    min-height: 24px;
    padding: 0 8px;
    border: 1px solid #D4D4D8;
    border-radius: 6px;
    font-size: 11px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    transition: box-shadow 140ms ease, border-color 140ms ease, filter 140ms ease;
}
#cm-root .cm-pill:hover:not(:disabled) {
    filter: brightness(0.96);
    border-color: currentColor;
}
#cm-root .cm-pill:disabled {
    opacity: 0.72;
    cursor: default;
}
#cm-root .cm-pill[aria-pressed="true"] {
    border-color: currentColor;
    box-shadow: inset 0 0 0 1px currentColor;
}
#cm-root .pill-tot[aria-pressed="true"] {
    border-color: #71717A;
    box-shadow: none;
}
#cm-root .pill-act { background: #DCFCE7; color: #166534; border-color: #86EFAC; }
#cm-root .pill-call { background: #FEE2E2; color: #991B1B; border-color: #FCA5A5; }
#cm-root .pill-email { background: #E0F2FE; color: #075985; border-color: #7DD3FC; }
#cm-root .pill-brk { background: #FFEDD5; color: #9A3412; border-color: #FDBA74; }
#cm-root .pill-oth { background: #F4F4F5; color: #3F3F46; border-color: #D4D4D8; }
#cm-root .pill-tot { background: #F4F4F5; color: #3F3F46; border-color: #D4D4D8; }

#cm-root .cm-cols {
    display: grid;
    grid-template-columns: var(--cm-compact-grid);
    gap: 8px;
    align-items: center;
    margin: 0 -12px;
    padding: 5px 20px;
    background: var(--cm-bg-subtle);
    border-top: 1px solid var(--cm-divider);
    font-size: 11px;
    font-weight: 600;
    color: var(--cm-muted);
}
#cm-root .cm-cols .col-last-full,
#cm-root .cm-cols .col-instate {
    display: none;
}
#cm-root .cm-cols .col-last-compact {
    display: block;
}
#cm-root .cm-wrap.cm-full .cm-cols {
    grid-template-columns: var(--cm-full-grid);
}
#cm-root .cm-wrap.cm-full .cm-cols .col-last-full,
#cm-root .cm-wrap.cm-full .cm-cols .col-instate {
    display: block;
}
#cm-root .cm-wrap.cm-full .cm-cols .col-last-compact {
    display: none;
}
#cm-root .cm-cols .col-agent { text-align: left; }
#cm-root .cm-cols .col-num { text-align: right; white-space: nowrap; }

#cm-root .cm-list {
    display: flex;
    flex-direction: column;
    padding-bottom: 4px;
}
#cm-root .cm-group-hdr {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 4px 12px;
    background: var(--cm-bg-group);
    border-top: 1px solid var(--cm-divider);
    border-bottom: 1px solid var(--cm-divider);
    font-size: 11px;
    font-weight: 600;
    color: var(--cm-muted);
}
#cm-root .cm-group-hdr:first-child {
    border-top: 0;
}
#cm-root .cm-group-cnt {
    font-variant-numeric: tabular-nums;
}
#cm-root .cm-group-rows {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 6px 10px 8px 10px;
}
#cm-root .cm-pinned-rows {
    padding: 8px 10px 6px 10px;
}

#cm-root .cm-row {
    position: relative;
    z-index: 1;
    display: grid;
    grid-template-columns: var(--cm-compact-grid);
    gap: 8px;
    align-items: center;
    padding: 8px 10px;
    border-radius: 10px;
    background: var(--cm-bg);
    cursor: pointer;
    user-select: none;
    transition: background-color 140ms ease;
}
#cm-root .cm-wrap.cm-full .cm-row {
    grid-template-columns: var(--cm-full-grid);
}
#cm-root .cm-row:hover {
    background: #F4F4F5;
}
#cm-root .cm-row.is-me {
    background: #EFF6FF;
}
#cm-root .cm-row.is-me:hover {
    background: #DBEAFE;
}
#cm-root .cm-row.is-over {
    background: #FFF1F2;
}
#cm-root .cm-row.is-over:hover {
    background: #FFE4E6;
}

#cm-root .row-ring {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
    overflow: visible;
    z-index: 2;
}
#cm-root .row-ring rect {
    width: calc(100% - 2px);
    height: calc(100% - 2px);
    fill: none;
    stroke-width: 2;
}
#cm-root .ring-track {
    stroke: var(--st-track, #D4D4D8);
}
#cm-root .ring-fill {
    stroke: var(--st-bar, #52525B);
    stroke-dasharray: var(--pct, 0) 105;
    stroke-dashoffset: 0;
    stroke-linecap: butt;
    transition: stroke-dasharray 200ms ease;
}
#cm-root .cm-row.is-full-ring .ring-fill {
    stroke-dasharray: 105 0;
}

#cm-root .row-left {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
}
#cm-root .row-av-wrap {
    position: relative;
    width: 24px;
    height: 24px;
    border-radius: 6px;
    background: #E4E4E7;
    color: #3F3F46;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 11px;
    font-weight: 600;
    overflow: hidden;
    flex-shrink: 0;
}
#cm-root .row-avatar {
    position: absolute;
    inset: 0;
    width: 24px;
    height: 24px;
    object-fit: cover;
    display: block;
}
#cm-root .row-info {
    display: flex;
    flex-direction: column;
    min-width: 0;
    gap: 1px;
}
#cm-root .row-name-line {
    display: flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
}
#cm-root .row-name {
    font-size: 12.5px;
    font-weight: 600;
    color: var(--cm-ink);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}
#cm-root .row-tag {
    display: inline-flex;
    align-items: center;
    padding: 0 5px;
    border-radius: 4px;
    font-size: 11px;
    font-weight: 600;
    line-height: 1.4;
    white-space: nowrap;
    flex-shrink: 0;
}
#cm-root .tag-you { background: #DBEAFE; color: #1D4ED8; }
#cm-root .cm-row.is-me:hover .tag-you { background: #FFFFFF; box-shadow: inset 0 0 0 1px #2563EB; }
#cm-root .tag-over { background: #FEE2E2; color: #991B1B; }
#cm-root .tag-copied {
    position: absolute;
    right: 10px;
    top: 50%;
    transform: translateY(-50%);
    z-index: 4;
    padding: 2px 7px;
    border-radius: 5px;
    background: #18181B;
    color: #FFFFFF;
    box-shadow: 0 2px 8px rgba(24, 24, 27, 0.22);
    pointer-events: none;
}

#cm-root .row-meta-line {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 5px;
    min-width: 0;
}
#cm-root .row-status {
    font-size: 11px;
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    color: var(--cm-muted);
}
#cm-root .st-active .row-status { color: #166534; }
#cm-root .st-phone .row-status { color: #B91C1C; }
#cm-root .st-video .row-status { color: #6B21A8; }
#cm-root .st-email .row-status { color: #0369A1; }
#cm-root .st-coffee-break .row-status { color: #9A3412; }
#cm-root .st-lunch-break .row-status { color: #854D0E; }
#cm-root .st-break .row-status { color: #52525B; }

#cm-root .row-cap {
    display: inline-flex;
    align-items: center;
    padding: 0 5px;
    border-radius: 4px;
    background: #FFEDD5;
    color: #9A3412;
    font-size: 11px;
    font-weight: 600;
    white-space: nowrap;
}

#cm-root .row-col {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    justify-content: center;
    text-align: right;
    min-width: 0;
}
#cm-root .row-time {
    font-size: 12px;
    font-weight: 500;
    color: var(--cm-ink);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}
#cm-root .cm-row.is-over .row-time-main {
    color: #B91C1C;
    font-weight: 600;
}
#cm-root .row-subtime {
    font-size: 11px;
    font-weight: 500;
    color: var(--cm-muted);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}
#cm-root .cm-row.is-me .row-subtime { color: #3F3F46; }

#cm-root .row-ico {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    border-radius: 6px;
    color: #52525B;
    background: #F4F4F5;
    flex-shrink: 0;
}
#cm-root .st-active .row-ico { color: #166534; background: #DCFCE7; }
#cm-root .st-phone .row-ico { color: #991B1B; background: #FEE2E2; }
#cm-root .st-video .row-ico { color: #6B21A8; background: #F3E8FF; }
#cm-root .st-email .row-ico { color: #075985; background: #E0F2FE; }
#cm-root .st-coffee-break .row-ico { color: #9A3412; background: #FFEDD5; }
#cm-root .st-lunch-break .row-ico { color: #854D0E; background: #FEF9C3; }
#cm-root .st-break .row-ico { color: #3F3F46; background: #F4F4F5; }

#cm-root .cm-footer {
    padding: 6px 12px;
    background: var(--cm-bg-group);
    border-top: 1px solid var(--cm-divider);
    font-size: 11px;
    font-weight: 500;
    color: var(--cm-muted);
    line-height: 1.35;
    flex-shrink: 0;
}

#cm-root .cm-mini {
    position: fixed;
    right: 16px;
    bottom: 16px;
    z-index: 2147483641;
    pointer-events: auto;
    display: inline-flex;
    align-items: center;
    gap: 7px;
    height: 36px;
    padding: 0 12px;
    background: var(--cm-bg);
    border: 1px solid var(--cm-btn-border);
    border-radius: 9999px;
    box-shadow: 0 8px 24px rgba(24, 24, 27, 0.14), 0 1px 3px rgba(24, 24, 27, 0.08);
    color: var(--cm-ink);
    font-size: 12px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}
#cm-root .cm-mini:hover {
    background: #F4F4F5;
    border-color: #3F3F46;
}
#cm-root .cm-mini-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: #15803D;
    flex-shrink: 0;
}
#cm-root .cm-mini-alert {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 1px 6px;
    border-radius: 9999px;
    background: #FEE2E2;
    color: #991B1B;
    font-size: 11px;
    font-weight: 600;
}
#cm-root .cm-mini-alert.is-stale {
    background: #FFEDD5;
    color: #9A3412;
}
#cm-root .cm-mini-exp {
    color: var(--cm-muted);
}

@media (max-width: 440px) {
    #cm-root {
        top: 10px;
        right: 10px;
        bottom: 10px;
        left: 10px;
        max-width: none;
        align-items: center;
    }
    #cm-root .cm-wrap,
    #cm-root .cm-wrap.cm-full {
        width: 100%;
    }
    #cm-root #cm-layout-seg {
        display: none;
    }
    #cm-root .cm-wrap.cm-full .cm-cols,
    #cm-root .cm-wrap.cm-full .cm-row {
        grid-template-columns: var(--cm-compact-grid);
    }
    #cm-root .cm-wrap.cm-full .cm-cols .col-last-full,
    #cm-root .cm-wrap.cm-full .cm-cols .col-instate,
    #cm-root .cm-wrap.cm-full .row-col-instate {
        display: none;
    }
    #cm-root .cm-wrap.cm-full .cm-cols .col-last-compact,
    #cm-root .cm-wrap.cm-full .row-subtime-narrow {
        display: block;
    }
    #cm-root .cm-btn,
    #cm-root .cm-icon-btn {
        height: 36px;
    }
    #cm-root .cm-icon-btn {
        width: 36px;
    }
    #cm-root .cm-sec-toggle {
        min-height: 32px;
    }
    #cm-root .cm-stats {
        gap: 4px;
    }
    #cm-root .cm-pill {
        padding: 0 6px;
    }
    #cm-root .cm-mini {
        right: 10px;
        bottom: 10px;
    }
}
@media (max-width: 390px) {
    #cm-root .cm-updated {
        display: none;
    }
}
@media (max-width: 360px) {
    #cm-root {
        --cm-compact-grid: minmax(0, 1fr) 74px;
    }
    #cm-root .col-ico,
    #cm-root .row-ico {
        display: none;
    }
    #cm-root .cm-cols {
        padding: 5px 18px;
    }
    #cm-root .cm-group-rows,
    #cm-root .cm-pinned-rows {
        padding-left: 8px;
        padding-right: 8px;
    }
}
@media (pointer: coarse) {
    #cm-root .cm-btn,
    #cm-root .cm-icon-btn,
    #cm-root .cm-seg {
        height: 36px;
    }
    #cm-root .cm-seg-btn {
        height: 32px;
    }
    #cm-root .cm-icon-btn {
        width: 36px;
    }
    #cm-root .cm-sec-toggle,
    #cm-root .cm-pill {
        min-height: 36px;
    }
}
@media (min-width: 441px) {
    #cm-root .cm-wrap.cm-full .row-subtime-narrow {
        display: none;
    }
}
@media (prefers-reduced-motion: reduce) {
    #cm-root, #cm-root * {
        animation: none !important;
        transition: none !important;
    }
}
`;

    const initDash = async () => {
        const LAYOUT_KEY = "omnitool_dash_layout";
        const COLLAPSED_KEY = "omnitool_dash_collapsed";
        const BUCKET_LABELS = {
            active: "Active",
            call: "On Call",
            email: "Email",
            break: "On Break",
            other: "Other",
        };
        const BUCKET_PRIO = {
            active: 1,
            call: 2,
            email: 3,
            break: 4,
            other: 5,
        };
        const loadTask = loader.start("Loading Dash");
        let cancelled = false;
        const { wait, cancel: cancelWait } = makeWait();
        let isLocating = false;
        let refreshTimer = null;
        let announceTimer = null;

        const me =
            $("[alt='profile photo']")?.src?.match(/photos\/([^/?]+)/)?.[1] ??
            "Unknown";
        const isAdmin = me.toLowerCase() === "vongoc";
        let full = !isAdmin;
        try {
            const saved = localStorage.getItem(LAYOUT_KEY);
            if (saved === "full") full = true;
            else if (saved === "compact") full = false;
        } catch {}

        const collapsed = { lm: false, bau: false };
        try {
            const savedCollapsed = JSON.parse(
                localStorage.getItem(COLLAPSED_KEY) || "{}",
            );
            if (typeof savedCollapsed?.lm === "boolean")
                collapsed.lm = savedCollapsed.lm;
            if (typeof savedCollapsed?.bau === "boolean")
                collapsed.bau = savedCollapsed.bau;
        } catch {}
        const saveCollapsed = () => {
            try {
                localStorage.setItem(COLLAPSED_KEY, JSON.stringify(collapsed));
            } catch {}
        };

        const filters = { lm: "all", bau: "all" };
        let minimized = false;
        let stale = false;
        let target = null;
        let observer = null;
        let timer = null;
        let heartbeat = null;
        const copyTimers = new WeakMap();
        const poolSummary = {
            lm: { act: 0, tot: 0, low: false },
            bau: { act: 0, tot: 0, low: false },
        };

        $("#cm-styles")?.remove();
        const styleEl = document.createElement("style");
        styleEl.id = "cm-styles";
        styleEl.textContent = DASH_CSS;
        mountPoint().appendChild(styleEl);

        $("#cm-root")?.remove();
        const root = document.createElement("div");
        root.id = "cm-root";
        root.innerHTML = toSafeHTML(`
            <aside class="cm-wrap ${full ? "cm-full" : ""}" id="cm-wrap-shell" role="complementary" aria-label="Team Status Dashboard">
                <header class="cm-topbar">
                    <div class="cm-brand">
                        <span class="cm-live-dot is-idle" id="cm-live-dot" role="img" aria-label="Status: waiting for agent table" title="Waiting for CaseMon2 agent table"></span>
                        <h2 class="cm-title">Team Status</h2>
                        <span class="cm-updated" id="cm-updated-at" title="Last refreshed">--:--</span>
                    </div>
                    <div class="cm-actions">
                        <div class="cm-seg" id="cm-layout-seg" role="group" aria-label="Layout density" hidden>
                            <button type="button" class="cm-seg-btn" data-layout="compact" aria-pressed="${!full ? "true" : "false"}" title="Compact view (v)">Compact</button>
                            <button type="button" class="cm-seg-btn" data-layout="full" aria-pressed="${full ? "true" : "false"}" title="Detailed view (v)">Detailed</button>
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
                        <p class="cm-state-msg" id="cm-state-msg">Waiting for CaseMon2 agent table...</p>
                        <div class="cm-skel-list" id="cm-skel" aria-hidden="true">
                            <div class="cm-skel"></div>
                            <div class="cm-skel"></div>
                            <div class="cm-skel"></div>
                        </div>
                        <button type="button" class="cm-btn" id="cm-refresh-btn" hidden>Retry</button>
                    </div>
                    ${sectionHtml("lm", "LM Team")}
                    ${sectionHtml("bau", "BAU Team")}
                </div>
                <footer class="cm-footer" id="cm-footer" hidden>Click row to copy · Ring: Active/Lunch&nbsp;60m, Call&nbsp;45m, Email/Break&nbsp;15m · Keys: Esc,&nbsp;v,&nbsp;m</footer>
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
            const seg = q("#cm-layout-seg");
            const skel = q("#cm-skel");
            const footer = q("#cm-footer");
            if (!msg) {
                box.hidden = true;
                skel.hidden = true;
                seg.hidden = false;
                footer.hidden = false;
                return;
            }
            q("#cm-state-msg").textContent = msg;
            skel.hidden = !loading;
            seg.hidden = true;
            footer.hidden = true;
            const btn = q("#cm-refresh-btn");
            if (btnText) {
                btn.textContent = btnText;
                btn.hidden = false;
            } else {
                btn.hidden = true;
            }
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
            q("#cm-wrap-shell").classList.toggle("cm-full", full);
            for (const btn of $$(".cm-seg-btn", root)) {
                const active =
                    btn.dataset.layout === (full ? "full" : "compact");
                btn.setAttribute("aria-pressed", active ? "true" : "false");
            }
        };
        const setLayout = (nextFull) => {
            if (full === Boolean(nextFull)) return;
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
            q("#cm-wrap-shell").hidden = minimized;
            q("#cm-mini-pill").hidden = !minimized;
            (minimized ? q("#cm-mini-pill") : q("#cm-minimize"))?.focus?.();
            loadTask.reposition();
        };

        const bucketOf = (a) => {
            if (a.statusKey === "active") return "active";
            if (a.statusKey === "phone" || a.statusKey === "video")
                return "call";
            if (a.statusKey === "email") return "email";
            if (
                a.statusKey === "break" ||
                a.statusKey === "lunch-break" ||
                a.statusKey === "coffee-break"
            )
                return "break";
            return "other";
        };

        const rowMeta = (a, st, isUser, isFullRing, isOver) => {
            const isAct = a.statusKey === "active";
            const capList = [];
            if (isAct && a.s1 === "busy") capList.push("Phone unavailable");
            if (isAct && a.s2 === "busy") capList.push("Video unavailable");
            const statusTip = a.derivedBreak
                ? "Active in CaseMon2 (Phone & Video busy)"
                : `${a.displayStatus} (${a.lastChange || "0s"} / ${fmtLimit(st.max)} limit)`;
            const aria = [
                a.ldap,
                isUser ? "You" : "",
                a.derivedBreak
                    ? "Break, active in CaseMon2 with phone and video busy"
                    : a.displayStatus,
                capList.join(", "),
                `last change ${a.lastChange || "unknown"}`,
                `in state ${a.inState || "unknown"}`,
                `limit ${fmtLimit(st.max)}`,
                isOver ? "overtime" : isFullRing ? "limit reached" : "",
                "click to copy LDAP",
            ]
                .filter(Boolean)
                .join(", ");
            const tip = `${a.ldap} · ${statusTip} · Click to copy LDAP`;
            return { aria, tip };
        };

        const renderRowHtml = (a) => {
            const st = STATUS[a.statusKey] || STATUS.default;
            const pct = Math.min((a.secs / st.max) * 100, 100).toFixed(1);
            const isFullRing = a.secs >= st.max;
            const isOver = Boolean(st.overAlert && isFullRing);
            const isUser = a.ldap === me;
            const isAct = a.statusKey === "active";
            const caps =
                (a.derivedBreak
                    ? '<span class="row-cap" title="Active in CaseMon2 with Phone &amp; Video busy">Busy</span>'
                    : "") +
                (isAct && a.s1 === "busy"
                    ? '<span class="row-cap" title="Phone unavailable">No Phone</span>'
                    : "") +
                (isAct && a.s2 === "busy"
                    ? '<span class="row-cap" title="Video unavailable">No Video</span>'
                    : "");
            const statusLabel = a.derivedBreak ? "Break" : a.displayStatus;
            const av = a.img
                ? `<span class="row-av-wrap"><span aria-hidden="true">${esc(initialsOf(a.ldap))}</span><img class="row-avatar" src="${esc(a.img)}" alt="" loading="lazy" /></span>`
                : `<span class="row-av-wrap" aria-hidden="true">${esc(initialsOf(a.ldap))}</span>`;
            const metaTags =
                (isUser ? '<span class="row-tag tag-you">You</span>' : "") +
                (isOver
                    ? `<span class="row-tag tag-over" title="Exceeded ${fmtLimit(st.max)} limit">Over</span>`
                    : "");
            const lastTxt = esc(a.lastChange || "-");
            const inTxt = esc(a.inState || "-");
            const timeCols = full
                ? `<div class="row-col"><span class="row-time row-time-main" title="Last Change">${lastTxt}</span><span class="row-subtime row-subtime-narrow" title="In State">${inTxt}</span></div><div class="row-col row-col-instate"><span class="row-time row-time-sub" title="In State">${inTxt}</span></div>`
                : `<div class="row-col"><span class="row-time row-time-main" title="Last Change">${lastTxt}</span><span class="row-subtime row-time-sub" title="In State">${inTxt}</span></div>`;
            const meta = rowMeta(a, st, isUser, isFullRing, isOver);
            return `<div class="cm-row st-${a.statusKey}${isUser ? " is-me" : ""}${isOver ? " is-over" : ""}${isFullRing ? " is-full-ring" : ""}" role="button" tabindex="0" aria-label="${esc(meta.aria)}" title="${esc(meta.tip)}" style="--pct:${pct};--st-bar:${st.bar};--st-track:${st.track};" data-ldap="${esc(a.ldap)}">
                <svg class="row-ring" aria-hidden="true"><rect class="ring-track" x="1" y="1" rx="9" ry="9"/><rect class="ring-fill" x="1" y="1" rx="9" ry="9" pathLength="100"/></svg>
                <div class="row-left">
                    ${av}
                    <div class="row-info">
                        <div class="row-name-line"><span class="row-name">${esc(a.ldap)}</span></div>
                        <div class="row-meta-line"><span class="row-status">${esc(statusLabel)}</span>${metaTags}${caps}</div>
                    </div>
                </div>
                ${timeCols}
                <div class="row-ico" aria-hidden="true">${dashSvg(st.ico, 14)}</div>
                <span class="row-tag tag-copied" hidden>Copied</span>
            </div>`;
        };

        const renderSection = (agents, suffix) => {
            const counts = {
                active: 0,
                call: 0,
                email: 0,
                break: 0,
                other: 0,
            };
            for (const a of agents) counts[bucketOf(a)]++;

            const tot = agents.length;
            const low = tot > 0 && counts.active / tot < 0.2;
            poolSummary[suffix] = { act: counts.active, tot, low };

            if (filters[suffix] !== "all" && !counts[filters[suffix]]) {
                filters[suffix] = "all";
            }
            const activeFilter = filters[suffix];

            const setPill = (id, label, count, hideWhenZero = false) => {
                const el = q(`#cnt-${id}-${suffix}`);
                el.textContent = `${label} ${count}`;
                if (hideWhenZero) el.hidden = count === 0;
                const isAll = el.dataset.filter === "all";
                el.disabled = !isAll && count === 0;
                el.setAttribute(
                    "aria-pressed",
                    el.dataset.filter === activeFilter ? "true" : "false",
                );
            };
            setPill("act", "Active", counts.active);
            setPill("phn", "Call", counts.call);
            setPill("eml", "Email", counts.email, true);
            setPill("brk", "Break", counts.break);
            setPill("oth", "Other", counts.other, true);
            setPill("tot", "All", tot);

            const card = q(`#cm-card-${suffix}`);
            card.hidden = tot === 0;
            card.classList.toggle("is-collapsed", Boolean(collapsed[suffix]));
            q(`#cm-card-${suffix} .cm-sec-toggle`)?.setAttribute(
                "aria-expanded",
                collapsed[suffix] ? "false" : "true",
            );
            q(`#cm-health-warn-${suffix}`).hidden = !low;

            const listEl = q(`#cm-list-${suffix}`);
            if (!tot) {
                listEl.innerHTML = toSafeHTML("");
                listEl.dataset.structKey = "";
                return;
            }

            const visibleAgents =
                activeFilter === "all"
                    ? agents
                    : agents.filter((a) => bucketOf(a) === activeFilter);

            const pinnedRows = [];
            const groups = [];
            if (activeFilter === "all") {
                for (const a of visibleAgents) {
                    if (a.ldap === me) {
                        pinnedRows.push(a);
                        continue;
                    }
                    const label = BUCKET_LABELS[bucketOf(a)] || "Other";
                    if (groups.at(-1)?.label !== label)
                        groups.push({ label, rows: [] });
                    groups.at(-1).rows.push(a);
                }
            }

            const rowKey = (a) => {
                const st = STATUS[a.statusKey] || STATUS.default;
                const isOver = st.overAlert && a.secs >= st.max;
                return `${a.ldap}\0${a.statusKey}\0${a.displayStatus}\0${a.derivedBreak ? 1 : 0}\0${a.s1}\0${a.s2}\0${a.img}\0${isOver ? 1 : 0}`;
            };
            const structKey = `${full ? 1 : 0}|${activeFilter}|${pinnedRows.map(rowKey).join("\x1f")}|${
                activeFilter === "all"
                    ? groups
                          .map(
                              (g) =>
                                  `${g.label}:${g.rows.map(rowKey).join("\x1f")}`,
                          )
                          .join("\x1e")
                    : visibleAgents.map(rowKey).join("\x1f")
            }`;

            // Fast path: patch timers, SVG ring progress, and accessibility metadata in place.
            if (listEl.dataset.structKey === structKey) {
                const rowEls = $$(".cm-row", listEl);
                if (rowEls.length === visibleAgents.length) {
                    for (let i = 0; i < visibleAgents.length; i++) {
                        const a = visibleAgents[i];
                        const rowEl = rowEls[i];
                        const st = STATUS[a.statusKey] || STATUS.default;
                        const pct = Math.min(
                            (a.secs / st.max) * 100,
                            100,
                        ).toFixed(1);
                        const isFullRing = a.secs >= st.max;
                        const isOver = Boolean(st.overAlert && isFullRing);
                        const isUser = a.ldap === me;
                        if (rowEl.style.getPropertyValue("--pct") !== pct)
                            rowEl.style.setProperty("--pct", pct);
                        rowEl.classList.toggle("is-full-ring", isFullRing);
                        const mainTime = $(".row-time-main", rowEl);
                        const subTime = $(".row-time-sub", rowEl);
                        const narrowSub = $(".row-subtime-narrow", rowEl);
                        const vLast = a.lastChange || "-";
                        const vIn = a.inState || "-";
                        if (mainTime && mainTime.textContent !== vLast)
                            mainTime.textContent = vLast;
                        if (subTime && subTime.textContent !== vIn)
                            subTime.textContent = vIn;
                        if (narrowSub && narrowSub.textContent !== vIn)
                            narrowSub.textContent = vIn;
                        const meta = rowMeta(a, st, isUser, isFullRing, isOver);
                        if (rowEl.getAttribute("aria-label") !== meta.aria)
                            rowEl.setAttribute("aria-label", meta.aria);
                        if (rowEl.title !== meta.tip) rowEl.title = meta.tip;
                    }
                    return;
                }
            }

            let html = "";
            if (activeFilter !== "all") {
                html += `<div class="cm-group-rows cm-pinned-rows">${visibleAgents.map(renderRowHtml).join("")}</div>`;
            } else {
                if (pinnedRows.length) {
                    html += `<div class="cm-group-rows cm-pinned-rows">${pinnedRows.map(renderRowHtml).join("")}</div>`;
                }
                for (const g of groups) {
                    html += `<div class="cm-group-hdr"><span>${esc(g.label)}</span><span class="cm-group-cnt">${g.rows.length}</span></div><div class="cm-group-rows">${g.rows.map(renderRowHtml).join("")}</div>`;
                }
            }

            listEl.innerHTML = toSafeHTML(html);
            listEl.dataset.structKey = structKey;
        };

        const update = () => {
            if (!root.isConnected || !target) return;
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
                        let derivedBreak = false;
                        if (
                            displayStatus === "Active" &&
                            s1 === "busy" &&
                            s2 === "busy"
                        ) {
                            displayStatus = "Break";
                            derivedBreak = true;
                        }
                        const statusKey = displayStatus
                            .toLowerCase()
                            .replace(/\s+/g, "-")
                            .replace(/[^a-z0-9-]/g, "");
                        const rawLast = txt(c[9]);
                        const secs = parseSecs(rawLast);
                        const st = STATUS[statusKey] || STATUS.default;
                        return {
                            img: $("img", row)?.src || "",
                            ldap: txt(c[1]),
                            inState: fmtTime(txt(c[4])),
                            lastChange: fmtTime(rawLast),
                            displayStatus,
                            derivedBreak,
                            statusKey,
                            secs,
                            pct: secs / st.max,
                            isOver: st.overAlert && secs >= st.max ? 1 : 0,
                            pool,
                            s1,
                            s2,
                        };
                    })
                    .filter(Boolean)
                    .sort(
                        (a, b) =>
                            (b.ldap === me) - (a.ldap === me) ||
                            BUCKET_PRIO[bucketOf(a)] - BUCKET_PRIO[bucketOf(b)] ||
                            b.isOver - a.isOver ||
                            b.pct - a.pct ||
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
                stale = false;
                setBanner("");
                const nowClock = fmtClock();
                const clockEl = q("#cm-updated-at");
                clockEl.textContent = nowClock.slice(0, 5);
                clockEl.title = `Last refreshed ${nowClock}`;
                syncChrome();
                if (!agents.length) {
                    setState(
                        "No LM or BAU agents found in the current CaseMon2 table. Check any active queue filters, then refresh.",
                        "Refresh",
                        false,
                    );
                } else {
                    setState("");
                }
            } catch (e) {
                console.error("Dash render error:", e);
                stale = true;
                syncChrome();
                setBanner("Could not refresh agent table.");
            }
        };

        const attachObserver = (node) => {
            observer?.disconnect();
            observer = new MutationObserver(() => {
                clearTimeout(timer);
                timer = setTimeout(update, 150);
            });
            observer.observe(node, {
                childList: true,
                subtree: true,
                characterData: true,
            });
        };

        const locateTable = async () => {
            if (isLocating) return false;
            isLocating = true;
            const refreshBtn = q("#cm-refresh-btn");
            const bannerRetry = q("#cm-banner-retry");
            if (refreshBtn) refreshBtn.disabled = true;
            if (bannerRetry) bannerRetry.disabled = true;
            try {
                setBanner("");
                setState("Waiting for CaseMon2 agent table...", "", true);
                target = $(".agent-table-container");
                if (!target) {
                    const tabs = $$('[role="tab"][aria-selected="false"]');
                    (
                        tabs.find((t) => /agent/i.test(t.textContent || "")) ||
                        tabs[0] ||
                        $('[aria-selected="false"]')
                    )?.click();
                    for (let i = 0; i < 34 && !target; i++) {
                        await wait(150);
                        if (cancelled) return false;
                        target = $(".agent-table-container");
                    }
                }
                if (!target) {
                    console.warn(
                        "Dash: .agent-table-container not found on this page.",
                    );
                    stale = true;
                    setBanner("");
                    syncChrome();
                    setState(
                        "Agent table not found on this page. Open the CaseMon2 Agents tab, then click Retry.",
                        "Retry",
                        false,
                    );
                    loadTask.warn("Agent table not found", 2500);
                    return false;
                }
                attachObserver(target);
                update();
                if (!$$("tbody tr", target).length) {
                    setState("Waiting for agent rows to load...", "", true);
                    loadTask.update("Waiting for agent data");
                    for (
                        let i = 0;
                        i < 20 && !$$("tbody tr", target).length;
                        i++
                    ) {
                        await wait(150);
                        if (cancelled) return false;
                    }
                    if (!cancelled) update();
                }
                return true;
            } finally {
                isLocating = false;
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
                if (prevFocus && prevFocus.isConnected)
                    prevFocus.focus({ preventScroll: true });
            }
        };

        const activateRow = async (rowEl) => {
            const ldap = rowEl?.dataset?.ldap;
            if (!ldap) return;
            const ok = await copyText(ldap);
            const badge = $(".tag-copied", rowEl);
            if (badge) {
                badge.textContent = ok ? "Copied" : "Copy failed";
                badge.hidden = false;
                clearTimeout(copyTimers.get(rowEl));
                copyTimers.set(
                    rowEl,
                    setTimeout(() => {
                        badge.hidden = true;
                        badge.textContent = "Copied";
                    }, 1200),
                );
            }
            announce(ok ? `Copied ${ldap}` : `Could not copy ${ldap}`);
            if (target) {
                const srcRow = $$("tbody tr", target).find(
                    (tr) => txt(tr.querySelectorAll("td")[1]) === ldap,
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

        const onKeyDown = (e) => {
            if (!root.isConnected || e.ctrlKey || e.metaKey || e.altKey) return;
            const ae = document.activeElement;
            const insideDash = Boolean(ae && root.contains(ae));
            const isInput = Boolean(
                ae?.matches?.(
                    'input, textarea, select, [contenteditable="true"]',
                ),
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
                (e.key === "v" || e.key === "V") &&
                !minimized &&
                q("#cm-layout-seg")?.offsetParent !== null
            ) {
                e.preventDefault();
                setLayout(!full);
            }
        };
        window.addEventListener("keydown", onKeyDown);

        heartbeat = setInterval(() => {
            if (cancelled || !root.isConnected || isLocating) return;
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

        const stopDash = () => {
            cancelled = true;
            cancelWait();
            clearTimeout(refreshTimer);
            clearTimeout(announceTimer);
            clearInterval(heartbeat);
            heartbeat = null;
            observer?.disconnect();
            clearTimeout(timer);
            window.removeEventListener("keydown", onKeyDown);
            loadTask.stop();
            root.remove();
            styleEl.remove();
        };
        cleanups.push(stopDash);

        root.addEventListener(
            "error",
            (e) => {
                if (e.target?.matches?.(".row-avatar")) {
                    e.target.style.display = "none";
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
            const pillBtn = e.target.closest(".cm-pill");
            if (pillBtn && !pillBtn.disabled) {
                const sec = pillBtn.dataset.sec;
                const next = pillBtn.dataset.filter;
                filters[sec] =
                    next === "all" || filters[sec] === next ? "all" : next;
                if (collapsed[sec]) {
                    collapsed[sec] = false;
                    saveCollapsed();
                }
                update();
                const label =
                    filters[sec] === "all"
                        ? "all agents"
                        : BUCKET_LABELS[filters[sec]] || filters[sec];
                announce(`${sec.toUpperCase()} Team showing ${label}`);
                return;
            }
            const secBtn = e.target.closest(".cm-sec-toggle");
            if (secBtn) {
                const key = secBtn.dataset.sec;
                collapsed[key] = !collapsed[key];
                saveCollapsed();
                q(`#cm-card-${key}`).classList.toggle(
                    "is-collapsed",
                    collapsed[key],
                );
                secBtn.setAttribute(
                    "aria-expanded",
                    collapsed[key] ? "false" : "true",
                );
                return;
            }
            if (
                e.target.closest("#cm-refresh-btn") ||
                e.target.closest("#cm-banner-retry")
            ) {
                if (!target || !target.isConnected) {
                    locateTable();
                } else {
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

        root.addEventListener("keydown", (e) => {
            if (e.key !== "Enter" && e.key !== " ") return;
            const rowEl = e.target.closest(".cm-row");
            if (rowEl) {
                e.preventDefault();
                activateRow(rowEl);
            }
        });

        window.__TDCX_FEATURE__ = "Dash";
        loadTask.reposition();
        const found = await locateTable();
        if (found && !cancelled) loadTask.stop();
    };

    /* ============================================================
     * MODULE 2: TDCX LOADER (Apps Script hub)
     * ============================================================ */
    const initLoader = () => {
        const APP_ID =
            "AKfycbxrNdEKHtfIT6JvM7rFj6RcrEaP-6XRF7IiY1Frx4YUIjSe3j_Q9ZZLVBbkVEL4r5_d1g";
        const APP_URL =
            `https://script.google.com/a/macros/google.com/s/${APP_ID}/exec`;
        const hostQ = `host=${encodeURIComponent(location.host)}`;
        const rawUrl = `${APP_URL}?page=loader&${hostQ}&t=${Date.now()}`;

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
            return (
                $("[alt='profile photo']")?.src?.match(/photos\/([^/?]+)/)?.[1] ||
                "Unknown"
            );
        };

        let settled = false;
        let loaderScript = null;
        let loadTask = null;
        const clearLoader = () => {
            if (settled) return;
            settled = true;
            G.loadingAt = 0;
            if (loaderScript) {
                loaderScript.onload = loaderScript.onerror = null;
                loaderScript = null;
            }
            loadTask?.stop();
        };

        const launchFallback = () => {
            if (settled) return;
            clearLoader();
            console.warn("TDCX: CSP detected. Opening standalone window.");
            window.open(
                `${APP_URL}?page=standalone&${hostQ}&user=${encodeURIComponent(getLdap())}&from=${encodeURIComponent(location.href)}`,
                "TDCXHub",
                "width=450,height=850,scrollbars=yes,resizable=yes",
            );
        };

        G.loadingAt = Date.now();
        loadTask = loader.start("Loading Omnitool", {
            timeout: 12000,
            timeoutLabel: "Omnitool load timed out",
            timeoutDelay: 2500,
            onTimeout: () => {
                G.loadingAt = 0;
            },
            onTimeoutEnd: clearLoader,
        });
        cleanups.push(clearLoader);

        try {
            $("#omnitool-tdcx-loader")?.remove(); // avoid stacking script tags on re-run
            const s = document.createElement("script");
            loaderScript = s;
            s.id = "omnitool-tdcx-loader";
            s.src = toSafeURL(rawUrl);
            s.onerror = launchFallback;
            s.onload = () => {
                if (settled) return;
                clearLoader();
                console.log(`TDCX: loaded ${window.__TDCX_FEATURE__ || ""}`);
            };
            mountPoint().appendChild(s);
            cleanups.push(() => s.remove());
        } catch (err) {
            launchFallback();
        }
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
     * MODULE 4: ADWORDS (conversion diagnostics helper)
     * ============================================================ */
    const initAdwords = async () => {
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
                                $(".conversion-name-cell .internal", r)
                                    ?.innerText
                            )?.match(/\d+/)?.[0],
                    )
                    .filter(Boolean),
            ),
        ];

        $("#aw-styles")?.remove();
        const styleEl = el("style", {
            id: "aw-styles",
            parent: mountPoint(),
            text: ".aw-ga4 { background-color: #FEF3D6; color: #B07505; border: 1px solid rgba(176,117,5,0.15); padding: 2px 6px; border-radius: 6px; font-weight: 600; cursor: pointer; user-select: none; } .aw-ads { background-color: #E2F5E9; color: #1E7F4E; border: 1px solid rgba(30,127,78,0.15); padding: 2px 6px; border-radius: 6px; font-weight: 600; cursor: pointer; user-select: none; } .aw-ec-badge { background-color: #1E8E3E; color: #FFFFFF; padding: 2px 6px; border-radius: 6px; font-size: 11px; font-weight: 700; margin-left: 6px; display: inline-block; vertical-align: middle; user-select: none; box-shadow: 0 1px 3px rgba(0,0,0,0.1); } .aw-hide { display: none !important; } .is-copied.aw-ga4, .is-copied.aw-ads { background-color: #3B72E6 !important; color: white !important; border-color: transparent !important; } .aw-src-cell, .aw-src-cell conversion-source-cell { display: flex !important; flex-wrap: wrap !important; align-items: center !important; gap: 4px !important; white-space: normal !important; overflow: visible !important; } .aw-src-cell .aw-ads, .aw-src-cell .aw-ga4 { box-sizing: border-box; display: inline-block; max-width: 100%; font-size: 11px; line-height: 1.3; word-break: break-all; } .aw-src-cell .aw-ec-badge { margin-left: 0; } #gpt-aw-container { position: fixed; bottom: 20px; left: 20px; z-index: 999; display: flex; flex-direction: column; gap: 8px; } .gpt-aw-row { display: flex; gap: 6px; align-items: center; } .gpt-aw-badge { padding: 8px 14px; background: #161920; color: #F1F3F5; border: 1px solid #2D323F; border-radius: 8px; font-size: 12px; font-weight: 600; font-family: monospace; box-shadow: 0 4px 16px rgba(0,0,0,0.15); cursor: pointer; transition: all 0.2s ease; user-select: none; } .gpt-aw-badge:hover { background: #2D323F; } .gpt-aw-btn { padding: 8px 12px; background: #0071e3; color: #ffffff; border: 1px solid #0071e3; border-radius: 8px; font-size: 12px; font-weight: 600; font-family: -apple-system, BlinkMacSystemFont, sans-serif; box-shadow: 0 4px 16px rgba(0,0,0,0.15); cursor: pointer; transition: all 0.2s ease; user-select: none; } .gpt-aw-btn:hover { background: #0077ed; }",
        });

        $("#gpt-aw-container")?.remove();
        const container = el("div", {
            id: "gpt-aw-container",
            parent: document.body || document.documentElement,
        });

        const loadTask = loader.start("Loading conversion data");
        let cancelled = false;
        const { wait, cancel: cancelWait } = makeWait();
        const stopAdwords = () => {
            cancelled = true;
            cancelWait();
            loadTask.stop();
            container.remove();
            styleEl.remove();
        };
        cleanups.push(stopAdwords);
        window.__TDCX_FEATURE__ = "AdWords";

        const setLoading = (msg) => {
            if (cancelled) return;
            loadTask.update(msg);
        };

        const finishLoading = (state, msg, delay = 900) => {
            if (cancelled) return;
            if (!container.children.length) {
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
            parsed[1].map((item) => [String(item[1]), item]),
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
                          sourceCell.textContent?.trim() || "")
                    : "";

                if (row && !origSource.toLowerCase().includes("web")) {
                    row.classList.add("aw-hide");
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
                if (sourceCell) sourceCell.classList.add("aw-src-cell");

                if (
                    type &&
                    convId &&
                    sourceCell &&
                    !$(".aw-src-badge", hostEl)
                ) {
                    const badge = el("span", {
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
                card.classList.toggle(
                    "aw-hide",
                    !$(".particle-table-row:not(.aw-hide)", card),
                );
            }
            finishLoading("done", "Ready", 900);
        } catch (e) {
            console.error("Adwords decorate failed", e);
            finishLoading("warn", "Failed to format rows", 2500);
        }
    };

    /* ============================================================
     * BOOT: route by hostname
     * ============================================================ */
    const safeRun = (name, fn) => {
        try {
            Promise.resolve(fn()).catch((e) => {
                console.error(`Omnitool: ${name} failed`, e);
                loader.warn(`${name} failed`, 2500);
            });
        } catch (e) {
            console.error(`Omnitool: ${name} failed`, e);
            loader.warn(`${name} failed`, 2500);
        }
    };

    const runOnReady = (name, fn) => {
        if (document.readyState !== "loading") return safeRun(name, fn);
        const readyTask = loader.start(`Waiting for page (${name})`);
        const onReady = () => {
            try {
                safeRun(name, fn);
            } finally {
                readyTask.stop();
            }
        };
        document.addEventListener("DOMContentLoaded", onReady, { once: true });
        cleanups.push(() => {
            readyTask.stop();
            document.removeEventListener("DOMContentLoaded", onReady);
        });
    };

    if (isDashHost) {
        runOnReady("dash", initDash);
    } else if (isAdwordsHost) {
        runOnReady("adwords", initAdwords);
    } else if (isScreenshotHost) {
        safeRun("screenshot", initScreenshotDownload);
    } else {
        safeRun("loader", initLoader);
    }
})();
