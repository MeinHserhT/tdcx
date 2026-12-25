(function () {
	"use strict";

	// ==========================================
	// 1. GLOBAL LIFECYCLE & TEARDOWN REGISTRY
	// ==========================================
	const G = (window.__OMNITOOL__ ||= {});
	try {
		G.teardown?.();
	} catch (e) {
		console.warn("Omnitool: previous cleanup failed", e);
	}
	let tornDown = false;
	const cleanups = [];
	const activeLoaders = new Set();
	const NOOP_LOADER = {
		update() {},
		pause() {},
		resume() {},
		reposition() {},
		done() {},
		warn() {},
		stop() {},
	};
	const startLoader = (label, opts) => {
		if (tornDown || !G.loader?.start) return NOOP_LOADER;
		const raw = G.loader.start(label, opts);
		const wrap = {
			update: (m) => !tornDown && raw.update(m),
			pause: () => !tornDown && raw.pause(),
			resume: (m) => !tornDown && raw.resume(m),
			reposition: () => !tornDown && raw.reposition(),
			done: (m, d) => {
				activeLoaders.delete(wrap);
				if (tornDown) raw.stop();
				else raw.done(m, d);
			},
			warn: (m, d) => {
				activeLoaders.delete(wrap);
				if (tornDown) raw.stop();
				else raw.warn(m, d);
			},
			stop: () => {
				activeLoaders.delete(wrap);
				raw.stop();
			},
		};
		activeLoaders.add(wrap);
		return wrap;
	};
	const onTeardown = (fn) => cleanups.push(fn);
	G.teardown = () => {
		tornDown = true;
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

	// ==========================================
	// 2. SHARED UTILITIES
	// ==========================================
	const Utils = {
		sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),

		pollForCondition: async (predicate, interval = 500, maxAttempts = 10) => {
			for (let i = 0; i < maxAttempts; i++) {
				if (predicate()) return true;
				await Utils.sleep(interval);
			}
			return false;
		},

		$: (selector, parent = document) => parent.querySelector(selector),
		$$: (selector, parent = document) => Array.from(parent.querySelectorAll(selector)),

		createEl: (tag, { parent, onClick, style, text, className, id, ...props } = {}) => {
			const el = document.createElement(tag);
			if (id) el.id = id;
			if (className) el.className = className;
			if (text !== undefined) el.textContent = text;

			if (style) {
				typeof style === "string" ? (el.style.cssText = style) : Object.assign(el.style, style);
			}
			if (onClick) el.addEventListener("click", onClick);

			Object.entries(props).forEach(([key, value]) => {
				if (key.startsWith("on") && typeof value === "function") el[key] = value;
				else if (key.startsWith("data-")) el.setAttribute(key, value);
				else el[key] = value;
			});

			if (parent) parent.appendChild(el);
			return el;
		},

		waitForElement: (selector, timeout = 5000) =>
			new Promise((resolve, reject) => {
				const existing = Utils.$(selector);
				if (existing) return resolve(existing);

				let timer;
				const observer = new MutationObserver(() => {
					const el = Utils.$(selector);
					if (el) {
						observer.disconnect();
						clearTimeout(timer);
						resolve(el);
					}
				});

				timer = setTimeout(() => {
					observer.disconnect();
					reject(new Error(`Timeout waiting for: ${selector}`));
				}, timeout);
				observer.observe(document.documentElement, { childList: true, subtree: true });
			}),
	};
	
	// ==========================================
	// 3. FEATURE: QPLUS AUTOMATOR
	// ==========================================
	const QPlusAutomator = {
		SELECTORS: {
			questionContainer: ".question-container",
			questionText: ".question-text",
			label: "label.mdc-label, label, .mat-radio-label, .mat-mdc-radio-button, mat-radio-button, mat-checkbox",
			textarea: 'textarea[formcontrolname="selectedText"]',
			autoSuggestion: "span.auto-suggestion-text",
			radioParent: "mat-radio-button",
			checkboxParent: "mat-checkbox",
			input: "input",
			takeCase: '[aria-label="Take the task"]',
		},

		TASK_METRICS: {
			CT: { taskType: ["Ads Conversion Tracking"] },
			EC: { taskType: ["Enhanced Conversions for Web (ECW)"], ecFeasible: "No", ecOption: "Manual" },
			GA4: { taskType: ["GA4 Setup (no Analytics in place yet)"], ga4Features: ["Tagging"] },
			GA4_UPD: { taskType: ["Enhanced Conversions - GA4 User Provided Data"], ga4Features: ["Other Conversions"], ecFeasible: "No", ecOption: "Manual" },
			AUD: { taskType: ["Ads Standard Remarketing", "GA4 Standard Remarketing"], ga4Features: ["Standard Audiences"] },
		},

		async promptUser() {
			return new Promise((resolve) => {
				const statusOptions = [
					{ id: "SO", label: "Solution Offered" },
					{ id: "NI", label: "Need Attention" },
					{ id: "IN", label: "Inactive" },
				];

				const validationSubTasks = [
					{ id: "CT", label: "Conversion Tracking" },
					{ id: "EC", label: "Enhanced Conversion Tracking" },
					{ id: "GA4", label: "GA4 setup" },
					{ id: "GA4_UPD", label: "GA4 UPD" },
					{ id: "AUD", label: "Ads Audiences" },
				];

				const tasksByStatus = {
					SO: validationSubTasks,
					NI: [
						{ id: "WAIT_INPUT", label: "Waiting Input" },
						{ id: "WAIT_VALIDATION", label: "Waiting Validation" },
						{ id: "IN_CONSULT", label: "In Consult" },
					],
					IN: [{ id: "UNREACHABLE", label: "Unreachable" }],
				};

				let selectedStatus = null;
				let selectedTask = null;

				Utils.$("#qplus-automator-overlay")?.remove();
				const overlay = Utils.createEl("div", {
					id: "qplus-automator-overlay",
					style: "position: fixed; top: 0; left: 0; width: 100%; height: 100%; background: rgba(0, 0, 0, 0.55); z-index: 99999; display: flex; align-items: center; justify-content: center; font-family: -apple-system, BlinkMacSystemFont, 'SF Pro Display', 'SF Pro Text', system-ui, sans-serif; opacity: 0; transition: opacity 0.25s cubic-bezier(0.16, 1, 0.3, 1);",
					parent: document.body,
				});

				const modal = Utils.createEl("div", {
					style: "background: rgba(255, 255, 255, 0.88); backdrop-filter: blur(24px); -webkit-backdrop-filter: blur(24px); padding: 20px; border-radius: 20px; width: 90%; max-width: 280px; box-shadow: 0 16px 40px rgba(0,0,0,0.08); border: 1px solid rgba(255, 255, 255, 0.8); transform: translateY(12px) scale(0.96); transition: all 0.25s cubic-bezier(0.16, 1, 0.3, 1); display: flex; flex-direction: column; gap: 10px; box-sizing: border-box;",
					parent: overlay,
				});

				const header = Utils.createEl("div", {
					style: "margin-bottom: 2px;",
					parent: modal,
				});
				Utils.createEl("h3", {
					style: "margin: 0; color: #1D1D1F; font-size: 16px; font-weight: 600; letter-spacing: -0.2px;",
					text: "Task Profile",
					parent: header,
				});
				const stepTitle = Utils.createEl("div", {
					id: "step-title",
					style: "color: #86868B; font-size: 12px; font-weight: 500; margin-top: 2px;",
					parent: header,
				});

				const optionsContainer = Utils.createEl("div", {
					style: "display: flex; flex-direction: column; gap: 6px; max-height: 55vh; overflow-y: auto; padding-right: 2px;",
					parent: modal,
				});

				const navContainer = Utils.createEl("div", {
					style: "display: flex; gap: 6px; margin-top: 6px;",
					parent: modal,
				});

				let resolved = false;
				let closing = false;
				let closeTimer = null;

				const finish = (result) => {
					if (resolved) return;
					resolved = true;
					clearTimeout(closeTimer);
					overlay.remove();
					resolve(result);
				};

				onTeardown(() => finish(null));

				window.requestAnimationFrame?.(() => {
					if (closing || resolved) return;
					overlay.style.opacity = "1";
					modal.style.transform = "translateY(0) scale(1)";
				});

				const closeDialog = (result) => {
					if (closing || resolved) return;
					closing = true;
					overlay.style.opacity = "0";
					modal.style.transform = "translateY(12px) scale(0.96)";
					closeTimer = setTimeout(() => finish(result), 200);
				};

				const createBtn = (text, parent, bg, hoverBg, textColor, onClick) => {
					const btn = Utils.createEl("button", {
						text,
						parent,
						onClick,
						style: `flex: 1; padding: 10px 14px; cursor: pointer; background: ${bg}; border: 1px solid ${bg === "transparent" ? "transparent" : "rgba(0,0,0,0.05)"}; border-radius: 12px; color: ${textColor}; font-size: 13px; font-weight: 500; text-align: ${bg === "transparent" ? "center" : "left"}; transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1);`,
					});
					btn.onmouseover = () => (btn.style.background = hoverBg);
					btn.onmouseout = () => (btn.style.background = bg);
					return btn;
				};

				const renderStep = (title, items, onSelect, onBack) => {
					stepTitle.textContent = title;
					optionsContainer.textContent = "";
					navContainer.textContent = "";

					items.forEach((item) => {
						createBtn(
							item.label,
							optionsContainer,
							"rgba(255, 255, 255, 0.6)",
							"rgba(0, 113, 227, 0.08)",
							"#1D1D1F",
							() => onSelect(item),
						);
					});

					if (onBack) {
						createBtn("Back", navContainer, "rgba(0, 0, 0, 0.04)", "rgba(0, 0, 0, 0.08)", "#1D1D1F", onBack);
					}
					createBtn("Cancel", navContainer, "transparent", "rgba(0, 0, 0, 0.04)", "#86868B", () => closeDialog(null));
				};

				const showStatusStep = () =>
					renderStep("Step 1: Select Status", statusOptions, (status) => {
						selectedStatus = status;
						showTaskStep();
					});

				const showTaskStep = () =>
					renderStep(
						"Step 2: Select Task",
						tasksByStatus[selectedStatus.id] || [],
						(task) => {
							selectedTask = task;
							if (selectedStatus.id === "NI" && task.id === "WAIT_VALIDATION") {
								showSubTaskStep();
							} else {
								closeDialog({ status: selectedStatus, task: selectedTask });
							}
						},
						showStatusStep,
					);

				const showSubTaskStep = () =>
					renderStep(
						"Step 3: Select Validation Task",
						validationSubTasks,
						(subTask) => closeDialog({ status: selectedStatus, task: selectedTask, subTask }),
						showTaskStep,
					);

				showStatusStep();
			});
		},

		buildConfig({ status, task, subTask }) {
			const statusMappings = {
				SO: {
					status: "Implemented",
					subStatus: "SO - Implementation only",
					fillExtra: true,
					targetTaskId: task.id,
				},
				NI: {
					status: "In Progress",
					subStatus: {
						WAIT_INPUT: "NI - Awaiting Inputs",
						WAIT_VALIDATION: "NI - Awaiting Validation",
						IN_CONSULT: "NI - In Consult",
					}[task.id] || "",
					fillExtra: task.id === "WAIT_VALIDATION",
					targetTaskId: task.id === "WAIT_VALIDATION" ? subTask?.id : null,
				},
				IN: {
					status: "Inactive",
					subStatus: "Inactive - Unreachable",
					fillExtra: false,
					targetTaskId: null,
				},
			};

			const mapped = statusMappings[status.id] || { status: "", subStatus: "", fillExtra: false, targetTaskId: null };
			const taskMeta = (mapped.targetTaskId && QPlusAutomator.TASK_METRICS[mapped.targetTaskId]) || {};

			return {
				ldap: "",
				date: "",
				status: mapped.status,
				subStatus: mapped.subStatus,
				radioQs: mapped.fillExtra
					? [
						{ title: "If task type was EC", choice: taskMeta.ecFeasible || "Not Applicable (N/A)" },
						{ title: "what option was used", choice: taskMeta.ecOption || "Not Applicable (N/A)" },
						{ title: "Was it a GTM implementation", choice: "Yes" },
						{ title: "If COMO task was implemented", choice: "Not Applicable (N/A)" },
						{ title: "If Customer Match", choice: "None" },
						{ title: "CMS / Platform", choice: "Didn't check" },
					]
					: [],
				checkboxQs: mapped.fillExtra
					? [
						{ title: "Task Type", choices: taskMeta.taskType || [] },
						{ title: "For GA4 Cases, what exact features", choices: taskMeta.ga4Features || ["Not Applicable (N/A)"] },
					]
					: [],
			};
		},

		dispatchAngularEvents(element) {
			element.dispatchEvent(new Event("input", { bubbles: true }));
			element.dispatchEvent(new Event("change", { bubbles: true }));
			element.blur();
		},

		selectOptions(choices, options = {}) {
			let context = document;
			if (options.title) {
				const titleLower = options.title.toLowerCase();
				context = Utils.$$(QPlusAutomator.SELECTORS.questionContainer).find((c) =>
					c.querySelector(QPlusAutomator.SELECTORS.questionText)?.textContent.toLowerCase().includes(titleLower),
				);
				if (!context) return false;
			}

			const targetChoices = Array.isArray(choices) ? choices : [choices];
			const isCheckbox = Boolean(options.isCheckbox);
			const seen = new Set();
			let found = false;

			Utils.$$(QPlusAutomator.SELECTORS.label, context).forEach((el) => {
				const text = el.textContent.trim().replace(/\s+/g, " ");
				const isMatch = targetChoices.some((target) => text === target || text.startsWith(target));
				if (!isMatch) return;

				const parent =
					el.closest?.(isCheckbox ? QPlusAutomator.SELECTORS.checkboxParent : QPlusAutomator.SELECTORS.radioParent) || el;
				if (seen.has(parent)) return;
				seen.add(parent);

				const input =
					parent.querySelector?.(QPlusAutomator.SELECTORS.input) ||
					(el.getAttribute?.("for") ? document.getElementById(el.getAttribute("for")) : null);

				if (!isCheckbox || !input?.checked) {
					const clickTarget = input || (parent !== el ? parent : el);
					clickTarget.click();
					if (input) {
						input.dispatchEvent(new Event("input", { bubbles: true }));
						input.dispatchEvent(new Event("change", { bubbles: true }));
					}
					found = true;
				}
			});

			return found;
		},

		async run() {
			window.__TDCX_FEATURE__ = "QPlusAutomator";
			const options = await QPlusAutomator.promptUser();
			if (!options || tornDown) return console.log("🛑 Form automation cancelled by user.");

			const config = QPlusAutomator.buildConfig(options);
			const loadTask = startLoader("Populating Q+ form");
			let settled = false;
			try {
				Utils.$(QPlusAutomator.SELECTORS.takeCase)?.click();
				await Utils.sleep(300);
				if (tornDown) return;

				Utils.$(`.footer ${QPlusAutomator.SELECTORS.takeCase}`)?.click();
				loadTask.update("Waiting for Q+ questions");
				await Utils.waitForElement(QPlusAutomator.SELECTORS.questionContainer);
				if (tornDown) return;

				loadTask.update("Selecting status");
				QPlusAutomator.selectOptions(config.status);
				await Utils.sleep(400);
				if (tornDown) return;

				if (config.subStatus) {
					loadTask.update("Selecting sub-status");
					const prefix = config.subStatus.split(" - ")[0];
					await Utils.pollForCondition(
						() => Utils.$$(QPlusAutomator.SELECTORS.label).some((l) => l.textContent.includes(prefix)),
						150,
						15,
					);
					if (tornDown) return;
					QPlusAutomator.selectOptions(config.subStatus);
					await Utils.sleep(300);
					if (tornDown) return;
				}

				loadTask.update("Filling Q+ answers");
				const textareas = Utils.$$(QPlusAutomator.SELECTORS.textarea);
				[config.ldap, config.date].forEach((val, idx) => {
					const target = textareas[idx];
					if (target) {
						target.focus();
						target.click();
						if (val) target.value = val;
						QPlusAutomator.dispatchAngularEvents(target);
					}
				});

				config.radioQs.forEach((q) => QPlusAutomator.selectOptions(q.choice, { title: q.title }));
				config.checkboxQs.forEach((q) => QPlusAutomator.selectOptions(q.choices, { title: q.title, isCheckbox: true }));

				await Utils.sleep(200);
				if (tornDown) return;
				Utils.$(QPlusAutomator.SELECTORS.autoSuggestion)?.click();
				console.log("✅ Form successfully populated.");
				settled = true;
				loadTask.done("Form populated", 900);
			} catch (error) {
				console.error("❌ Error during form automation:", error);
				if (!tornDown) {
					settled = true;
					loadTask.warn("Form automation failed", 2500);
				}
			} finally {
				if (!settled) loadTask.stop();
			}
		},
	};

	// ==========================================
	// 4. BOOTSTRAP
	// ==========================================
	const start = () => {
		window.__TDCX_FEATURE__ = "QPlusAutomator";
		QPlusAutomator.run().catch((err) => {
			console.error("Omnitool error:", err);
			if (!tornDown) G.loader?.warn?.("QPlusAutomator failed", 2500);
		});
	};

	if (document.readyState === "loading") {
		const readyTask = startLoader("Loading QPlusAutomator");
		const onReady = () => {
			try {
				start();
			} finally {
				readyTask.stop();
			}
		};
		document.addEventListener("DOMContentLoaded", onReady, { once: true });
		onTeardown(() => {
			readyTask.stop();
			document.removeEventListener("DOMContentLoaded", onReady);
		});
	} else {
		start();
	}
})();