(() => {
	"use strict";

	// === 1. Bootstrap ===
	const G = (window.__OMNITOOL__ ||= {});
	try {
		G.teardown?.();
	} catch { }
	let tornDown = false;
	const cleanups = [];
	const activeLoaders = new Set();
	const NOOP_LOADER = {
		update() { },
		pause() { },
		resume() { },
		done() { },
		warn() { },
		stop() { },
	};
	const startLoader = (label) => {
		if (tornDown || !G.loader?.start) return NOOP_LOADER;
		const raw = G.loader.start(label);
		const wrap = {
			update: (m) => !tornDown && raw.update(m),
			pause: () => !tornDown && raw.pause(),
			resume: (m) => !tornDown && raw.resume(m),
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
	G.teardown = () => {
		tornDown = true;
		for (const t of [...activeLoaders]) {
			try {
				t.stop();
			} catch { }
		}
		activeLoaders.clear();
		while (cleanups.length)
			try {
				cleanups.pop()();
			} catch { }
	};
	const state = {
		clickerInterval: null,
		removeTimer: null,
		closeTaskPop: null,
		closeModal: null,
		lastStrippedAt: 0,
		qplusCache: [],
		qplusCrawledAt: 0,
		extFetchMode: null,
	};

	// === 2. Utils ===
	let localTT = null;
	const getTT = () => {
		if (G.tt?.createHTML) return G.tt;
		if (localTT) return localTT;
		const pass = { createHTML: (s) => s };
		if (window.trustedTypes?.createPolicy) {
			for (const name of ["omnitool", `omnitool-${Date.now()}`, "default"]) {
				try {
					return (localTT = window.trustedTypes.createPolicy(name, pass));
				} catch { }
			}
		}
		return (localTT = pass);
	};
	const toSafeHTML = (html) => getTT().createHTML(html);

	const pendingWaits = new Set();
	const sleep = (ms) => {
		if (tornDown) return Promise.resolve(false);
		let entry;
		const p = new Promise((r) => {
			entry = {
				resolve: r,
				timer: setTimeout(() => {
					pendingWaits.delete(entry);
					r(true);
				}, ms),
			};
			pendingWaits.add(entry);
		});
		p.cancel = () => {
			if (!pendingWaits.delete(entry)) return;
			clearTimeout(entry.timer);
			entry.resolve(false);
		};
		return p;
	};
	cleanups.push(() => {
		for (const entry of [...pendingWaits]) {
			clearTimeout(entry.timer);
			entry.resolve(false);
		}
		pendingWaits.clear();
	});
	const after = (ms, fn) => {
		sleep(ms).then((ok) => {
			if (ok && !tornDown) fn();
		});
	};

	const $ = (s, p = document) => p.querySelector(s);
	const $$ = (s, p = document) => [...p.querySelectorAll(s)];
	const uniq = (arr) => [...new Set(arr)];
	const toElement = (n) => (n?.nodeType === 1 ? n : n?.parentElement);
	const fire = (node, ...types) =>
		types.forEach((t) =>
			node?.dispatchEvent(new Event(t, { bubbles: true })),
		);
	const cellText = (tr, i) => tr?.cells?.[i]?.textContent || "";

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
	const norm = (s) =>
		String(s ?? "")
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, " ")
			.trim();

	const isoDate = (d = new Date()) =>
		`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
	const startOfDay = (d) => new Date(d).setHours(0, 0, 0, 0);
	const dayDiff = (from, to) => Math.round((to - from) / 864e5);
	const addBusinessDays = (from, n) => {
		const d = new Date(from);
		for (let c = 0; c < n;) {
			d.setDate(d.getDate() + 1);
			if (d.getDay() % 6 !== 0) c++;
		}
		return d;
	};
	const parseDate = (val) => {
		if (!val) return null;
		if (+val > 1e11) {
			const d = new Date(+val);
			return isNaN(d) ? null : d;
		}
		const s = String(val);
		let y, m, day, match;
		if ((match = /\b(\d{4})[/-](\d{1,2})[/-](\d{1,2})\b/.exec(s))) {
			[, y, m, day] = match.map(Number);
		} else if ((match = /\b(\d{1,2})[/-](\d{1,2})[/-](\d{4})\b/.exec(s))) {
			let a, b;
			[, a, b, y] = match.map(Number);
			[day, m] = b > 12 && a <= 12 ? [b, a] : [a, b];
		} else return null;
		const d = new Date(y, m - 1, day);
		return d.getFullYear() === y && d.getMonth() === m - 1 && d.getDate() === day ? d : null;
	};

	const el = (tag, { parent, onClick, style, text, html, ...props } = {}) => {
		const node = Object.assign(document.createElement(tag), props);
		if (text !== undefined) node.textContent = text;
		if (html !== undefined) node.innerHTML = toSafeHTML(html);
		if (style) node.style.cssText = style;
		if (onClick) node.addEventListener("click", onClick);
		parent?.appendChild(node);
		return node;
	};

	const isVisible = (n) => {
		const shown =
			n?.checkVisibility?.({
				checkOpacity: true,
				checkVisibilityCSS: true,
			}) ?? n?.offsetParent != null;
		if (!n || !shown) return false;
		const r = n.getBoundingClientRect();
		return r.width > 0 && r.height > 0;
	};
	const visibleOr = (sel) => {
		const all = $$(sel);
		return all.find(isVisible) || all[0] || null;
	};

	const waitFor = async (test, ms = 5000) => {
		const check = typeof test === "function" ? test : () => $(test);
		for (let t = 0; t < ms; t += 100) {
			if (tornDown) throw new Error("Aborted");
			const found = check();
			if (found) return found;
			if (!(await sleep(100))) throw new Error("Aborted");
		}
		throw new Error(`Timeout: ${test.name || test}`);
	};
	const clickWait = async (node, ms) => {
		if (tornDown) return false;
		node?.click();
		return sleep(ms);
	};

	// === 3. Config ===
	const OWNER_LDAP = "vongoc";
	const SIG_KEY = "__signature_name";
	const AUTO_INSERT_MS = 16000;
	const AUTO_REMOVE_MS = 6000;
	const QPLUS_EXT_ID = "gnhkacnhcenacadhaohjdkmkgfikdkoh";
	const QPLUS_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
	const GAUGE_URL = "https://gauge.corp.google.com/";
	const GAUGE_FIXED_ID_1 = "afffa910-23c5-440e-8896-7e794cc3b450";
	const GAUGE_POOLS = {
		live_transfer: ["a3ccf987-96f8-451e-a5b7-f38dd9db9145", "0a1eb689-3d63-43b6-bb2b-7c16d347a927"],
		tag_case: ["989136c7-87f6-46f6-b8bc-448940f7c5ec", "6d45b3c6-c6b1-41f1-b9be-e83579353634"],
		shopping: ["baf198c8-52d3-4ade-b095-fbfa00264527", "ba134e21-1d71-45e5-a503-435fd96a95bb"],
		lead_gen: ["be60accb-28e6-44d6-a3b0-efd2dda1a023", "e8c82060-980d-47cc-a976-353c68bbb85d"],
		lead_gen_ecl: ["28371a12-9518-4913-9b07-72ce35ac5f7e", "f1181493-5148-4b64-9854-e592e35890e9"],
	};

	const SEL = {
		CASE_NOTE: '[aria-label="Case Note"]',
		NOTE_ROOT: "#noteCaseUI",
		TASKS: '[data-infocase="tasks"]',
		FOLLOW_UP: '[data-infocase="follow_up_time"]',
		RECRAWL: '[data-btnclk="_connectcase_info-act_recrawl"]',
		APPT: '[data-infocase="appointment_time"]',
		PROFILE_PHOTO: "[alt='profile photo']",
		SAVE: '[data-btnsave], [data-btnclk="btnsave"]',
		EDIT: '._connectcase_info-act_edit, [data-btnclk="_connectcase_info-act_edit"]',
		FLUP_LIST_ITEM: ".li-popup_lstcasefl",
		TODAY: ".datepicker-grid .today",
		DEL_BTN: ".qm-del-row, [data-del-row]",
		DESC: '.qm-desc, [data-qm-desc], td:first-child > div[style*="#5f6368"], td:first-child > div[style*="95, 99, 104"]',
		TASK_PICK: ".qm-task-pick, [data-task-pick]",
		SUBMIT: '[debug-id="submit-button"]',
		IS_NEW: ".isnew",
		REFRESH_SNIPS: '[data-tab-id="case-snipit"]',
		SHOT_CARD: ".cs-img-card[data-id]",
		QPLUS_LINK: 'a[href*="gauge.corp.google.com/evaluation/"]',
		WRITE_CARD_FAB: '[aria-label="Create a write card" i], write-deck material-fab.trigger',
		WRITE_CARDS: "write-deck card",
		CREATE_NOTE: '[aria-label="Create new case note" i]',
		CREATE_EMAIL: '[aria-label="Create new email" i]',
		EMAIL_BODY: "#email-body-content",
		EMAIL_EDITOR:
			'card[card-type*="email" i] [contenteditable="true"], [aria-label*="Email body" i], [aria-label*="Message body" i], .email-body [contenteditable="true"], email-editor [contenteditable="true"]',
	};

	const HL = { bg: "#ffe066", fg: "#c92a2a" };
	const HL_STYLE = `background:${HL.bg};color:${HL.fg};font-weight:700;border-radius:4px;`;
	const HIGHLIGHT_SEL = [
		".qm-hl",
		"[data-qm-hl]",
		SEL.TASK_PICK,
		`[style*="${HL.bg}"]`,
		'[style*="255, 224, 102"]',
		`[style*="${HL.fg}"]`,
		'[style*="201, 42, 42"]',
	].join(", ");

	const TASK_TYPES = [
		"NA",
		"Ads - Conversion Tracking",
		"Ads - Customer Match",
		"Ads - Dynamic Remarketing",
		"Ads - Enhanced Conversions for Leads (ECL)",
		"Ads - Enhanced Conversions for Web (ECW)",
		"Ads - NCA implementations",
		"Ads - Offline Conversion Tracking",
		"Ads - Standard Remarketing",
		"Consent Mode (CoMo)",
		"Cross Domain Tracking",
		"GA4 - Campaign Data Import",
		"GA4 - Ecommerce Tracking",
		"GA4 - Events tracking",
		"GA4 - Setup (no Analytics in place yet)",
		"GA4 - Standard Remarketing",
		"GA4 - User Provided Data Event Tracking",
		"Google Tag Gateway",
		"Google Tag/Google Tag Manager",
		"Shopping Feed Optimization",
		"Shopping Onboarding",
	];

	const AWAITING_OPTIONS = [
		["NI - Awaiting Inputs", "WAITING_INPUT"],
		[
			"NI - Awaiting Validation",
			[
				["GA4 Event", "GA4"],
				["GA4 UPD", "GA4_UPD"],
				["Remarketing", "REMARKETING"],
			],
		],
		["NI - In Consult", "IN_CONSULT"],
	];
	const STEP_OPTIONS = {
		0: [
			[
				"SO - Solution Offered",
				[
					"SO - Implementation Only",
					"SO - Education Only",
					"SO - Troubleshooting Only",
					"SO - Verified",
				],
			],
			[
				"IN - Inactive",
				[
					["IN - Instruction Share", "IN_INSTRUCTION_SHARE"],
					["IN - Not Reachable", "IN_NOT_REACHABLE"],
					["IN - Not Interested", "IN_NOT_INTERESTED"],
					["IN - Not Ready", "IN_NOT_READY"],
					["IN - Infeasible", "IN_INFEASIBLE"],
					["IN - Out of Scope", "IN_OUT_OF_SCOPE"],
				],
			],
		],
		1: [["AS - Reschedule 1", "RESCHEDULE"], ["NI - Attempted Contact", "ATTEMPT_CONTACT"]],
		2: AWAITING_OPTIONS,
		3: AWAITING_OPTIONS,
		7: [["NI - Awaiting Validation (Enhanced Conversion)", "EC"]],
	};

	const PALETTE = [
		["#A5D8FF", "#183B56"],
		["#B2F2BB", "#1E5E2A"],
		["#D0BFFF", "#3A2A59"],
		["#FFEC99", "#5C3A00"],
		["#FCC2D7", "#610B2A"],
		["#D8F5A2", "#2B5200"],
		["#FFD8A8", "#66181D"],
		["#EAEAEA", "#333333"],
		["#C5F6FA", "#0B7285"],
	];
	const NEUTRAL_BTN = ["#F1F3F5", "#495057"];

	const BASE_COMMENTS = [
		"Setup Conversion Linker",
		"Guided the advertiser how to see the report",
		"Survey pitched",
	];
	const GA4_COMMENTS = [
		...BASE_COMMENTS,
		"Linked GA4 and Google Ads",
		"Turned on Google signals data collection",
		"Turned on User Data Collection Acknowledgement",
		"Tested with Tag Assistant and Real time in GA4",
	];

	const NOTE_TEMPLATES = {
		EC: {
			subStatus: "NI - Awaiting Validation",
			subStatusReason: "Implemented Ads Enhanced Conversion",
			taskTypes: "Ads - Enhanced Conversions for Web (ECW)",
			tagsImplemented: "Ads Enhanced Conversions",
			comments: [
				"Implemented Google Ads enhanced conversions for { Purchase, Form Submit } via GTM / Gtag",
				"Tested with Tag Assistant",
				"Turn on Enhanced Conversion in conversion action",
				"No recent conversions",
				"Awaiting enhanced conversion to record data",
				...BASE_COMMENTS,
			],
		},
		WAITING_INPUT: {
			subStatus: "NI - Awaiting Inputs",
			subStatusReason: "waiting for Adv to setup GTM",
			comments: ["Waiting for advertiser to setup GTM"],
		},
		IN_CONSULT: {
			subStatus: "NI - In Consult",
			subStatusReason: "Waiting for SME to confirm",
			comments: [
				"Raised a consult with an SME for { issue }",
				"Waiting for the SME to confirm before the next step",
			],
		},
		GA4: {
			subStatus: "NI - Awaiting Validation",
			subStatusReason: "Implement GA4 Event",
			taskTypes: "GA4 - Events tracking",
			tagsImplemented: "Analytics Event Tracking",
			comments: [
				"Implemented GA4 event { Hotline / Zalo / Purchase / Form } via GTM / Gtag code",
				"Recording data",
				"Awaiting events to be processed in GA4 Event Report",
				"Guide advertiser import GA4 event to Google Ads",
				...GA4_COMMENTS,
			],
		},
		GA4_UPD: {
			subStatus: "NI - Awaiting Validation",
			subStatusReason: "Implement User-Provided Data",
			taskTypes: "GA4 - User Provided Data Event Tracking",
			tagsImplemented: "GA4 User-Provided Data Event Tracking",
			comments: [
				"Turn on GA4 User-Provided Data collection",
				"Implemented GA4 UPD for { Purchase, Form Submit } via GTM / Gtag",
				...GA4_COMMENTS,
			],
		},
		REMARKETING: {
			subStatus: "NI - Awaiting Validation",
			subStatusReason: "Implement Ads Audiences",
			taskTypes: "Ads - Standard Remarketing",
			tagsImplemented: "Ads Remarketing",
			comments: [
				"Implemented GA4 Audiences for Pageview < {10} s via GTM",
				...GA4_COMMENTS,
			],
		},
		ATTEMPT_CONTACT: {
			subStatus: "NI - Attempted Contact",
			subStatusReason: "Adv not answer the phone",
			comments: [
				"Attempted to contact advertiser, call was not answered",
			],
		},
		RESCHEDULE: {
			subStatus: "AS - Reschedule 1",
			subStatusReason: "Advertiser requested to reschedule the appointment",
			comments: [
				"Advertiser requested to reschedule the appointment",
				"Updated the appointment time in the case",
			],
		},
		IN_INSTRUCTION_SHARE: {
			subStatus: "IN - Instruction Share",
			subStatusReason: "Shared implementation instructions with the advertiser",
			comments: [
				"Shared step-by-step instructions with the advertiser",
				"Advertiser will implement it on their own",
			],
		},
		IN_NOT_REACHABLE: {
			subStatus: "IN - Not Reachable",
			subStatusReason: "Advertiser not reachable after multiple contact attempts",
			comments: [
				"Attempted to contact the advertiser { 2 } times, calls were not answered",
				"Sent a follow-up email, no response received",
				"Closing the case as the advertiser is not reachable",
			],
		},
		IN_NOT_INTERESTED: {
			subStatus: "IN - Not Interested",
			subStatusReason: "Advertiser is not interested in the implementation",
			comments: [
				"Advertiser confirmed they are not interested in { task }",
				"Closing the case at the advertiser's request",
			],
		},
		IN_NOT_READY: {
			subStatus: "IN - Not Ready",
			subStatusReason: "Advertiser is not ready for the implementation",
			comments: [
				"Advertiser is not ready to implement",
				"Advised the advertiser to book a new appointment when ready",
			],
		},
		IN_INFEASIBLE: {
			subStatus: "IN - Infeasible",
			subStatusReason: "Implementation is not feasible",
			comments: [
				"Implementing is not feasible",
				"Explained the limitation and possible alternatives to the advertiser",
			],
		},
		IN_OUT_OF_SCOPE: {
			subStatus: "IN - Out of Scope",
			subStatusReason: "Request is out of scope for Technical Solutions",
			comments: [
				"Advertiser's request is out of scope for Technical Solutions",
				"Referred the advertiser to relevant team",
			],
		},
	};
	const soTemplate = (subStatus) => ({
		subStatus,
		subStatusReason: "Implement Ads Conversion Tracking",
		taskTypes: "Ads - Conversion Tracking",
		tagsImplemented: "Ads Conversion Tracking",
		comments: [
			"Implemented Google Ads conversions for { Hotline / Zalo / Purchase / Form } via GTM / Gtag",
			"Tested with Tag Assistant",
			"No recent conversions",
			...BASE_COMMENTS,
		],
	});
	const TASK_TAGS = Object.fromEntries(
		[...Object.values(NOTE_TEMPLATES), soTemplate("")]
			.filter((t) => t.taskTypes)
			.map((t) => [t.taskTypes, t.tagsImplemented]),
	);
	const tagsForTasks = (tasks) =>
		uniq(String(tasks).split(",").map((t) => t.trim()).filter((t) => t && t !== "NA").map((t) => TASK_TAGS[t] || t)).join(", ") || "NA";

	const ecVerifiedOverride = (domTasks) => ({
		taskTypes: domTasks,
		tagsImplemented: "Ads Enhanced Conversions",
		comments: [
			"Verified Google Ads enhanced conversions for { Purchase, Form Submit } via GTM / Gtag",
			...BASE_COMMENTS,
		],
	});
	const EMAIL_ICON_BASE =
		"https://storage.googleapis.com/fwm-emea-client-emails/google/14406_Gtech_Solutions/";
	const SO_COMPLETE_EMAIL = {
		title: "Đã thiết lập xong thẻ Google Ads của bạn",
		icon: "IN_Not_Reachable_ts_in_nrch.png",
		body: [
			"Xin chào {adv},",
			"Cảm ơn bạn đã dành thời gian gặp gỡ chúng tôi hôm nay. Chúng tôi đã thiết lập xong <strong>{tag}</strong> và xác nhận rằng thẻ của bạn đang hoạt động và nhận dữ liệu.",
			"<strong>Những điều cần lưu ý trong tương lai:</strong><ul><li><strong>Báo cáo trong Google Ads:</strong> Google Ads chỉ ghi nhận những lượt chuyển đổi đến từ các lượt nhấp vào quảng cáo đang hoạt động của bạn (không phải lượt truy cập trang web nói chung hoặc lượt gửi biểu mẫu thử nghiệm) và có thể mất từ 24 đến 48 giờ để dữ liệu lượt chuyển đổi mới xuất hiện trong báo cáo của bạn.</li><li><strong>Bản cập nhật trang web trong tương lai:</strong> Nếu bạn hoặc người quản lý trang web cập nhật giao diện, trình bổ trợ hoặc mã của trang web trong tương lai, vui lòng đảm bảo rằng thẻ Google của bạn vẫn được giữ nguyên để hoạt động theo dõi không bị gián đoạn.</li></ul>",
			"Chúng tôi đã hoàn tất mọi việc liên quan đến yêu cầu này (<strong>Yêu cầu {caseId}</strong>), nên bạn không cần làm gì thêm. Nếu có thắc mắc hoặc nhận thấy vấn đề nào với quy trình thiết lập thẻ mà chúng tôi đã hoàn tất hôm nay, bạn chỉ cần trả lời email này. Chúng tôi sẽ rất sẵn lòng xem xét.",
			"Xin cảm ơn!",
		],
		footer:
			"<em>Mã tham chiếu: {caseId}</em><em> (Vui lòng giữ mã này trong thư trả lời để chúng tôi có thể hỗ trợ bạn nhanh hơn.)</em>",
	};
	const SO_CONSULT_EMAIL = {
		title: "Tóm tắt buổi tư vấn về thẻ Google Ads",
		icon: "IN_Not_Reachable_ts_in_nrch.png",
		body: [
			"Chào {adv},",
			"<strong>Cảm ơn bạn đã dành thời gian gặp gỡ chúng tôi hôm nay. Sau đây là thông tin tóm tắt nhanh về buổi tư vấn của chúng ta cho Trường hợp {caseId}:</strong>",
			'<ul style="margin: 0; padding-left: 20px;"><li style="margin-bottom: 8px;">Những điều chúng tôi đã kiểm tra: Chúng tôi đã xem xét chế độ thiết lập cho <strong>{tag}</strong> và xác nhận rằng thẻ cũng như báo cáo của bạn đang hoạt động như mong đợi, vì vậy, bạn không cần thay đổi mã trên trang web của mình hôm nay.</li><li style="margin-bottom: 8px;"><strong>Những điều chúng tôi đã trình bày:</strong> Trong cuộc gọi, chúng ta cũng đã trình bày về <strong><span class="field">{Nhân viên hỗ trợ: Sửa lại 1 trong các ví dụ nhanh dưới đây cho hợp với cuộc gọi của bạn}</span></strong>. Để tham khảo, bạn cũng có thể xem hướng dẫn này: <strong><span class="field">{Nhân viên hỗ trợ: Chèn đường liên kết đến Trung tâm trợ giúp nếu được chia sẻ, nếu không thì xoá câu này}</span></strong>.</li><li><strong>Nếu bạn cần gì khác:</strong> Chúng tôi đã hoàn tất mọi việc liên quan đến yêu cầu này, vì vậy, bạn không cần làm gì thêm ngay bây giờ. Nếu có thắc mắc về những điều chúng tôi đã trình bày hôm nay, bạn chỉ cần trả lời email này. Chúng tôi sẽ rất sẵn lòng trợ giúp.</li></ul>',
			"Xin cảm ơn!",
		],
		footer:
			"<em>Mã tham chiếu: {caseId} (Vui lòng giữ mã này trong thư trả lời để chúng tôi có thể hỗ trợ bạn nhanh hơn.)</em>",
	};
	const AWAITING_VALIDATION_EMAIL = {
		title: "Trường hợp của bạn đã được cập nhật trạng thái",
		icon: "NI_Awaiting_Validation_ts_ni_av.png",
		body: [
			"{adv} thân mến!",
			"Cảm ơn bạn đã kết nối với Nhóm giải pháp kỹ thuật về <strong>{tag}</strong> cho {url}. Chúng tôi đã hoàn tất việc triển khai và đang theo dõi yêu cầu của bạn để đảm bảo mọi thứ đang hoạt động như mong đợi.",
			'<strong>Bạn có thể xem trạng thái yêu cầu của bạn dưới đây:</strong><ul style="margin: 8px 0 0; padding-left: 20px;"><li style="margin-bottom: 8px;"><span class="field">{Requested Task Type}</span> – <span class="field">{Status}</span> – <span class="field">{Reason (if applicable)}</span></li><li style="margin-bottom: 8px;"><span class="field">{Requested Task Type}</span> – <span class="field">{Status}</span> – <span class="field">{Reason (if applicable)}</span></li><li><span class="field">{Requested Task Type}</span> – <span class="field">{Status}</span> – <span class="field">{Reason (if applicable)}</span></li></ul>',
			"Chúng tôi sẽ coi lượt cài đặt là hoàn tất sau khi lượt hiển thị và lượt chuyển đổi nhận được như mong đợi. Nếu gặp phải bất kỳ vấn đề nào về việc này, chúng tôi chắc chắn sẽ điều tra các vấn đề và liên hệ với bạn (nếu cần).",
		],
		afterFooter:
			'<div style="background: #f8f9f9; padding: 30px;"><p style="margin: 0 0 18px;">Trong thời gian chờ đợi, bạn có thể tìm hiểu thêm về cách Triển khai thẻ và nguồn cấp dữ liệu mua sắm thông qua các đường liên kết hữu ích sau.</p><p style="margin: 0 0 6px; font-weight: 700; color: #3c4043;">Nguồn tham khảo liên quan đến thẻ</p><ul style="margin: 0 0 18px; padding-left: 20px; line-height: 30px;"><li><a href="https://developers.google.com/gtagjs" style="color: rgb(26, 115, 232); text-decoration: none;" target="_blank" class="ignore-globals">Dịch vụ hỗ trợ triển khai thẻ</a></li><li><a href="https://www.youtube.com/user/learnwithgoogle/playlists" style="color: rgb(26, 115, 232); text-decoration: none;" target="_blank" class="ignore-globals">Google Ads</a></li><li><a href="https://www.youtube.com/user/googleanalytics" style="color: rgb(26, 115, 232); text-decoration: none;" target="_blank" class="ignore-globals">Google Analytics</a></li></ul><p style="margin: 0 0 6px; font-weight: 700; color: #3c4043;">Nguồn hỗ trợ liên quan đến nguồn cấp dữ liệu Mua sắm</p><ul style="margin: 0; padding-left: 20px; line-height: 30px;"><li><a href="https://www.google.com/retail/" style="color: rgb(26, 115, 232); text-decoration: none;" target="_blank" class="ignore-globals">Google cho Nhà bán lẻ</a></li><li><a href="https://www.google.com/retail/solutions/merchant-center/" style="color: rgb(26, 115, 232); text-decoration: none;" target="_blank" class="ignore-globals">Google Merchant Center</a></li><li><a href="https://support.google.com/merchants/answer/188924?hl=vi" style="color: rgb(26, 115, 232); text-decoration: none;" target="_blank" class="ignore-globals">Thiết lập tài khoản và nguồn cấp dữ liệu</a></li><li><a href="https://support.google.com/merchants/topic/7294606?hl=vi&amp;ref_topic=7294771" style="color: rgb(26, 115, 232); text-decoration: none;" target="_blank" class="ignore-globals">Tối ưu hoá nguồn cấp dữ liệu</a></li><li><a href="https://support.google.com/merchants/answer/9199328?hl=en" style="color: rgb(26, 115, 232); text-decoration: none;" target="_blank" class="ignore-globals">Các nền tảng của Google</a></li></ul></div>',
	};
	const EMAIL_TEMPLATES = {
		IN_CONSULT: {
			title: "Chúng tôi đang xem xét<br>trường hợp của bạn",
			icon: "NI_In_Consult_ts_ni_ic.png",
			body: [
				"{adv} thân mến!",
				"Liên quan đến việc giải quyết trường hợp của bạn, chúng tôi đã tham khảo ý kiến của nhóm hỗ trợ nội bộ về trường hợp {caseId} cho {company}.",
				"Chúng tôi sẽ cho bạn biết thông tin cập nhật sau {days} tới hoặc ngay khi nhận được ý kiến phản hồi của họ.",
				"Cảm ơn bạn đã kiên nhẫn trong lúc chúng tôi giải quyết vấn đề này.",
			],
		},
		"SO - Implementation Only": SO_COMPLETE_EMAIL,
		"SO - Verified": SO_COMPLETE_EMAIL,
		"SO - Education Only": SO_CONSULT_EMAIL,
		"SO - Troubleshooting Only": SO_CONSULT_EMAIL,
		GA4: AWAITING_VALIDATION_EMAIL,
		GA4_UPD: AWAITING_VALIDATION_EMAIL,
		REMARKETING: AWAITING_VALIDATION_EMAIL,
		EC: AWAITING_VALIDATION_EMAIL,
		WAITING_INPUT: {
			title: "Cần thêm thông tin để hoàn tất<br>thiết lập thẻ Google Ads",
			icon: "NI_In_Consult_ts_ni_ic.png",
			body: [
				"Chào <strong>{adv}</strong>,",
				"Cảm ơn bạn đã trao đổi với Nhóm phụ trách Thẻ Google về việc thiết lập {tag} cho <strong>{url}</strong>.",
				"Để hoàn tất việc thiết lập và xác minh hoạt động theo dõi, giúp bạn đo lường chính xác khách hàng tiềm năng và doanh số, chúng tôi đang chờ bạn thực hiện bước tiếp theo sau đây:",
				'<ul style="margin: 0; padding-left: 20px;"><li><strong>Việc chúng tôi cần bạn thực hiện:</strong> <strong><span class="field">{Nhân viên hỗ trợ: Sao chép và sửa lại 1 bước cần thực hiện sau buổi thảo luận trong số các ví dụ nhanh bên dưới, hoặc viết ra bước cụ thể đã được thảo luận trong cuộc gọi.}</span></strong></li></ul>',
				'<strong>Các bước tiếp theo khi bạn đã sẵn sàng:</strong><ul style="margin: 8px 0 0; padding-left: 20px;"><li style="margin-bottom: 8px;"><strong>Trả lời trực tiếp email này:</strong> Ngay sau khi hoàn tất bước trên, bạn chỉ cần phản hồi email này (hoặc gửi cho tôi 2 đến 3 mốc thời gian thuận tiện để chúng ta trao đổi nhanh qua điện thoại), tôi sẽ hỗ trợ bạn hoàn tất và xác minh các bước thiết lập.</li><li><strong>Thời hạn:</strong> Chúng tôi sẽ giữ yêu cầu của bạn ở trạng thái mở và liên hệ lại với bạn sau 48 giờ tới. Nếu bạn cần thêm thời gian để trao đổi với bộ phận kỹ thuật hoặc người quản lý trang web, hãy phản hồi để chúng tôi biết. Chúng tôi luôn sẵn lòng giữ phiếu yêu cầu hỗ trợ này ở trạng thái mở để đợi bạn.</li></ul>',
				"Xin cảm ơn!",
			],
			footer:
				"<em>Mã tham chiếu: {caseId} (Vui lòng không xoá Mã tham chiếu để chúng tôi có thể trả lời bạn nhanh hơn.)</em>",
			afterFooter:
				'<p style="margin: 0 0 8px;"><strong>Các ví dụ nhanh cho nhân viên hỗ trợ (Sao chép và sửa lại 1 ví dụ cho hợp để đưa vào phần "Việc chúng tôi cần bạn thực hiện" ở trên)</strong></p><ul style="margin: 0; padding-left: 20px;"><li><strong>Ví dụ 1 (Cài đặt vùng chứa GTM hoặc mã trang web thông qua nhà phát triển):</strong> "Vui lòng yêu cầu người quản lý trang web của bạn dán mã vùng chứa Trình quản lý thẻ của Google (hoặc đoạn mã sự kiện tuỳ chỉnh) mà chúng tôi đã chia sẻ vào mã trang web của bạn, rồi trả lời email này sau khi mã đó đã được triển khai."</li><li><strong>Ví dụ 2 (Cấp quyền quản trị cho Google Ads, GTM, GA4 hoặc trang web):</strong> "Vui lòng cấp quyền Quản trị viên cho [tài khoản Google Ads/vùng chứa Trình quản lý thẻ của Google/tài sản Google Analytics 4/hệ thống phụ trợ WordPress] của bạn (hoặc mời người có quyền Quản trị viên) và trả lời email này khi đã sẵn sàng."</li><li><strong>Ví dụ 3 (Cập nhật biểu mẫu trên trang web hoặc đường liên kết đến số điện thoại có thể nhấp):</strong> "Vui lòng yêu cầu nhà phát triển web của bạn [cập nhật biểu mẫu khách hàng tiềm năng để email hoặc số điện thoại của khách hàng là thông tin bắt buộc và được chuyển đến trang xác nhận/biến số điện thoại trên trang web của bạn thành đường liên kết \'tel:\' có thể nhấp] để thẻ của chúng tôi có thể phát hiện từng lượt chuyển đổi."</li><li><strong>Ví dụ 4 (Chuẩn bị CRM hoặc Google Trang tính cho khách hàng tiềm năng ngoại tuyến):</strong> "Vui lòng [định dạng Google Trang tính của bạn theo đúng quy cách, kèm mã quốc gia và dấu thời gian/yêu cầu Quản trị viên CRM sẵn sàng phê duyệt việc kết nối Trình quản lý dữ liệu Google Ads] và trả lời email này để chúng tôi có thể hoàn tất việc liên kết."</li></ul>',
		},
		ATTEMPT_CONTACT: {
			title: "Chúng tôi không thể liên hệ<br>với bạn theo lịch hẹn",
			icon: "IN_Not_Reachable_ts_in_nrch.png",
			body: [
				"Xin chào {adv},",
				"Hôm nay, Nhóm thẻ Google đã đợi bạn trong phòng họp video trên <strong>Google Meet</strong> theo lịch hẹn và <strong>cũng đã cố gắng gọi điện cho bạn nhiều lần</strong> về việc thiết lập <strong>{tag}</strong> cho <strong>{url}</strong>, nhưng chúng tôi không thể kết nối với bạn.",
				"Việc hoàn tất quy trình thiết lập này sẽ giúp bạn đo lường chính xác khách hàng tiềm năng và doanh số, nhờ đó, các chiến dịch của bạn có thể tối ưu hoá cho những khách hàng có giá trị nhất đối với công việc kinh doanh của bạn.",
				'<strong>Cách kết nối với chúng tôi:</strong><ul style="margin: 8px 0 0; padding-left: 20px;"><li style="margin-bottom: 8px;"><strong>Chúng tôi sẽ sớm gọi lại cho bạn: </strong>Nếu vẫn trong khung giờ hẹn, chuyên gia của chúng tôi sẽ cố gắng liên hệ với bạn thêm một lần nữa theo số điện thoại trong hồ sơ (nếu bạn đã cung cấp) và trong phòng họp trên Google Meet theo lời mời trên lịch.</li><li style="margin-bottom: 8px;"><strong>Bạn cần lên lịch lại vào thời điểm khác? </strong>Bạn chỉ cần trả lời trực tiếp email này và cho biết <strong>2 đến 3 ngày/giờ</strong> (bao gồm cả múi giờ của bạn) phù hợp nhất với bạn khi sử dụng <strong>máy tính để bàn hoặc máy tính xách tay</strong>. Chúng tôi sẽ cố gắng hết sức để đặt lịch hẹn với một chuyên gia vào một trong những khung giờ bạn muốn.</li><li><strong>Trước cuộc gọi tiếp theo: </strong>Vui lòng đảm bảo rằng người quản lý trang web của bạn (có quyền chỉnh sửa trang web và <strong>Trình quản lý thẻ của Google</strong>, nếu bạn sử dụng công cụ này) và người có <strong>quyền Quản trị đối với tài khoản Google Ads của bạn</strong> có thể tham gia phiên hỗ trợ.</li></ul>',
				"Xin cảm ơn!",
			],
			footer:
				"<em>Mã tham chiếu: {caseId} (Vui lòng không xoá Mã tham chiếu để chúng tôi có thể trả lời bạn nhanh hơn.)</em>",
		},
	};
	const NOTE_FONT = { family: "'Google Sans', sans-serif", size: "11pt" };
	const COL = { label: "40%", value: "60%" };
	const PANEL_CSS = `
@import url('https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;600;700&display=swap');
#qm-panel, #qm-panel *, #qm-modal-overlay, #qm-modal-overlay *, #qm-task-pop, #qm-task-pop * { font-family: "Space Grotesk", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif !important; box-sizing: border-box; }
#qm-panel { position: fixed; bottom: 20px; left: 20px; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; max-width: calc(100vw - 40px); z-index: 99999; font-size: 14px; }
#qm-flup-wrap { position: relative; display: inline-flex; align-items: center; }
.qm-btn { z-index: 10; color: #1D1D1F; padding: 10px 16px; border-radius: 12px; cursor: pointer; font-weight: 600; font-size: 12px; line-height: normal; margin: 0; box-shadow: 0 4px 12px rgba(0,0,0,0.06); backdrop-filter: blur(6px); transition: transform 0.2s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.2s cubic-bezier(0.16, 1, 0.3, 1), filter 0.2s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.2s cubic-bezier(0.16, 1, 0.3, 1); position: relative; display: flex; align-items: center; justify-content: center; border: 1px solid rgba(255, 255, 255, 0.6); user-select: none; }
.qm-btn:hover { transform: translateY(-1px); box-shadow: 0 6px 16px rgba(0,0,0,0.08); filter: brightness(0.97); }
.qm-btn:active { transform: scale(0.96); }
.qm-btn[data-busy], #qm-flup-btn[data-busy] ~ #qm-flup-in { opacity: 0.6; pointer-events: none; }
#qm-flup-in { position: absolute; top: 50%; transform: translateY(-50%); right: 6px; width: 28px; height: 24px; padding: 0; border: none; border-radius: 6px; background: rgba(255, 255, 255, 0.95); color: #1D1D1F; font-weight: 700; font-size: 14px; font-variant-numeric: tabular-nums; text-align: center; box-shadow: inset 0 1px 2px rgba(0,0,0,0.06); transition: box-shadow 0.2s ease, opacity 0.2s ease; z-index: 20; cursor: text; user-select: text; }
#qm-flup-in:focus { box-shadow: inset 0 1px 2px rgba(0,0,0,0.06), 0 0 0 2px #74B9FF; }
#qm-flup-dd { position: absolute; bottom: calc(100% + 6px); right: 0; display: none; flex-direction: column; gap: 2px; min-width: 44px; padding: 4px; background: #FFF; border: 1px solid rgba(0,0,0,0.08); border-radius: 10px; box-shadow: 0 8px 20px rgba(0,0,0,0.14); z-index: 30; }
.qm-flup-opt { border: none; border-radius: 7px; padding: 4px 10px; font-size: 13px; font-weight: 700; font-variant-numeric: tabular-nums; cursor: pointer; text-align: center; background: transparent; color: #1D1D1F; }
.qm-flup-opt:hover { background: #E7F5FF; }
.qm-flup-opt[data-active] { background: #99E9F2; color: #0C5460; }
.qm-badge { display: none; position: absolute; top: -4px; right: -4px; background: #C92A2A; border-radius: 9999px; padding: 2px 6px; font-size: 10px; font-weight: 700; font-variant-numeric: tabular-nums; line-height: 1; border: 1.5px solid #FFFFFF; color: #FFFFFF; }
#qm-modal-overlay .qm-modal-box:focus { outline: none; }
#qm-modal-overlay .qm-modal-title, #qm-modal-overlay .qm-modal-sub, #qm-modal-overlay .qm-modal-btn, #qm-modal-overlay .qm-shot-time { font-variant-numeric: tabular-nums; }
#qm-modal-overlay .qm-modal-title, #qm-modal-overlay .qm-modal-sub { overflow-wrap: anywhere; }
#qm-modal-overlay .qm-shot-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; margin-bottom: 14px; text-align: left; }
#qm-modal-overlay .qm-shot-card { min-width: 0; }
#qm-panel :is(button, input):focus:not(:focus-visible), #qm-modal-overlay :is(button, input):focus:not(:focus-visible), #qm-task-pop :is(button, input):focus:not(:focus-visible) { outline: none; }
#qm-panel :is(button, input):focus-visible, #qm-modal-overlay :is(button, input):focus-visible, #qm-task-pop :is(button, input):focus-visible { outline: 2px solid #0071E3; outline-offset: 2px; }
@media (max-width: 900px) {
  #qm-modal-overlay .qm-shot-grid { grid-template-columns: repeat(auto-fit, minmax(min(100%, 180px), 1fr)); gap: 12px; }
}
@media (max-width: 480px) {
  #qm-panel { bottom: 12px; left: 12px; max-width: calc(100vw - 24px); }
  #qm-modal-overlay .qm-modal-box { padding: 16px !important; }
  #qm-modal-overlay .qm-shot-grid { grid-template-columns: repeat(auto-fit, minmax(min(100%, 140px), 1fr)); gap: 10px; }
}
@media (pointer: coarse) {
  #qm-panel .qm-btn { min-height: 44px; min-width: 44px; }
  #qm-panel #qm-flup-btn { min-height: 48px; padding-right: 54px !important; }
  #qm-flup-in { width: 44px; height: 44px; right: 2px; }
  .qm-flup-opt { min-height: 44px; min-width: 44px; display: flex; align-items: center; justify-content: center; }
  #qm-modal-overlay .qm-modal-close { width: 44px !important; height: 44px !important; top: 6px !important; right: 6px !important; }
  #qm-modal-overlay .qm-modal-title { padding: 0 44px !important; }
  #qm-modal-overlay .qm-modal-btn, #qm-modal-overlay .qm-shot-input { min-height: 44px; }
  #qm-task-pop .qm-pop-close { width: 44px !important; height: 44px !important; }
  #qm-task-pop .qm-pop-search { min-height: 44px; margin-right: 50px !important; }
  #qm-task-pop .qm-pop-item { min-height: 44px; }
}
@media (prefers-reduced-motion: reduce) {
  #qm-panel, #qm-panel *, #qm-modal-overlay, #qm-modal-overlay *, #qm-task-pop, #qm-task-pop * { animation: none !important; transition: none !important; }
  #qm-panel .qm-btn:hover, #qm-panel .qm-btn:active { transform: none !important; }
}
.qm-sig { margin: 12px 0; }
.dock-container { max-height: 400px !important; overflow-y: auto !important; }
.qm-task-pick { cursor: pointer !important; user-select: none; }
.qm-task-pick::after { content: " ▾"; font-size: 10px; }
:is(#noteCaseUI, .cdtx__uioncall) table { width: 100% !important; table-layout: auto !important; }
:is(#noteCaseUI, .cdtx__uioncall) td { position: relative !important; }
:is(#noteCaseUI, .cdtx__uioncall) .qm-del-row { position: absolute !important; top: 4px !important; right: 4px !important; float: none !important; margin: 0 !important; }
:is(#noteCaseUI, .cdtx__uioncall) tr > td:first-child:not([colspan]) { width: ${COL.label} !important; max-width: ${COL.label} !important; padding-right: 22px !important; }
:is(#noteCaseUI, .cdtx__uioncall) tr > td:nth-child(2) { width: ${COL.value} !important; max-width: ${COL.value} !important; }
${SEL.CASE_NOTE}, ${SEL.CASE_NOTE} *:not(.qm-del-row) { font-family: ${NOTE_FONT.family} !important; font-size: ${NOTE_FONT.size} !important; }
`;

	// === 4. Scrapers (read-only) ===
	const TASK_ALIASES = {
		"ads enhanced conversions": "Ads - Enhanced Conversions for Web (ECW)",
		"enhanced conversions": "Ads - Enhanced Conversions for Web (ECW)",
		ecw: "Ads - Enhanced Conversions for Web (ECW)",
		ecl: "Ads - Enhanced Conversions for Leads (ECL)",
		como: "Consent Mode (CoMo)",
		"google tag": "Google Tag/Google Tag Manager",
	};
	const TASK_NORMS = TASK_TYPES.filter((t) => t !== "NA").map((t) => ({
		t,
		full: norm(t),
		base: norm(t.replace(/\(.*?\)/g, "")),
	}));
	const matchTaskType = (raw) => {
		const r = norm(raw);
		if (!r) return "";
		if (r === "na") return "NA";
		if (TASK_ALIASES[r]) return TASK_ALIASES[r];
		const exact = TASK_NORMS.find((x) => x.full === r || x.base === r);
		if (exact) return exact.t;
		if (r.length >= 4) {
			const hit =
				TASK_NORMS.find((x) => ` ${r} `.includes(` ${x.base} `)) ||
				TASK_NORMS.find((x) => r.length * 2 >= x.base.length && ` ${x.base} `.includes(` ${r} `));
			if (hit) return hit.t;
		}
		return String(raw).trim().replace(/[_\s]+/g, " ").replace(/\b[a-z]/g, (c) => c.toUpperCase());
	};
	const isEcTask = (s) => /enhanced conversion|\becw\b|\becl\b/i.test(s || "");

	const getVisibleCaseNote = () => {
		const visible = $$(SEL.CASE_NOTE).filter(isVisible);
		const onTop = visible.filter((n) => {
			const r = n.getBoundingClientRect();
			const hit = document.elementFromPoint(
				Math.min(Math.max(r.left + r.width / 2, 1), innerWidth - 1),
				Math.min(Math.max(r.top + r.height / 2, 1), innerHeight - 1),
			);
			const box =
				n.closest("write-card, .write-card, write-deck") ||
				n.parentElement;
			return hit && (n.contains(hit) || box?.contains(hit));
		});
		const top = (n) => n.getBoundingClientRect().top;
		return (
			(onTop.length ? onTop : visible).sort(
				(a, b) => top(a) - top(b),
			)[0] || null
		);
	};

	const visibleOrAll = (sel) => {
		const all = $$(sel);
		const vis = all.filter(isVisible);
		return vis.length ? vis : all;
	};

	const fieldText = (node) =>
		(typeof node?.value === "string" ? node.value : node?.textContent ?? "").trim();

	const currentFollowUp = () => {
		const val = visibleOr(SEL.FOLLOW_UP)?.dataset?.valchoice;
		if (!val || val === "Finish") return "NA";
		const d = parseDate(val);
		return d ? isoDate(d) : val;
	};

	const isAppt5DaysBefore = () => {
		const apptEl = visibleOr(SEL.APPT);
		const apptDate = parseDate(
			apptEl?.dataset?.valchoice || apptEl?.innerText,
		);
		return Boolean(
			apptDate &&
			dayDiff(startOfDay(apptDate), startOfDay(new Date())) >= 5,
		);
	};

	const SPEAKEASY_RE = /Speakeasy session ID:\s*(P\d+)/gi;
	const scrapeSpeakeasyIds = () => {
		const extract = (s) =>
			uniq([...String(s || "").matchAll(SPEAKEASY_RE)].map((m) => m[1]));
		const msgNodes = $$(
			".speakeasy-agent-activity, .message-body-panel, .message-body",
		).filter(isVisible);
		const ids = msgNodes.length
			? extract(msgNodes.map((n) => n.textContent).join("\n"))
			: extract(document.body.innerText ?? document.body.textContent);
		return ids.join(", ") || "NA";
	};

	const scrapeCid = () =>
		visibleOr(".above-section div:nth-child(5) .capitalized")
			?.innerText?.trim()
			?.replace(/\D/g, "")
			?.replace(/^(\d{3})(\d{3})(\d{4})$/, "$1-$2-$3") || "NA";

	const scrapeDomTasks = (labels = visibleOrAll(".form-label")) => {
		const els = labels
			.filter((l) =>
				/^(Appointment tasks|Case Summary)$/i.test(
					l.textContent.trim(),
				),
			)
			.flatMap((l) =>
				l.parentElement
					? $$(
						"sanitized-content, [debug-id='html-value']",
						l.parentElement,
					)
					: [],
			);
		const raw = els.length
			? els.map((e) => e.textContent).join(",")
			: fieldText(visibleOr(SEL.TASKS));
		return uniq(
			raw
				.split(",")
				.map(matchTaskType)
				.filter((t) => t && t !== "NA"),
		).join(", ");
	};

	const VERIFIED_PHRASE =
		"successfully verified for the below listed conversion actions";
	const VERIFIED_RE = new RegExp(VERIFIED_PHRASE, "i");
	const VERIFIED_PREFIX_RE = new RegExp(
		`^[\\s\\S]*?${VERIFIED_PHRASE}[^:\\n]*:\\s*`,
		"i",
	);
	const scrapeVerifiedTags = () =>
		uniq(
			visibleOrAll(".message-body.note").flatMap((n) => {
				if (!VERIFIED_RE.test(n.textContent)) return [];
				const clone = n.cloneNode(true);
				$$("br, p, div, li, tr", clone).forEach((b) => b.before("\n"));
				const body = clone.textContent.replace(VERIFIED_PREFIX_RE, "");
				return [
					...body.matchAll(
						/(?:^|\n)\s*-\s*([^\n,|]+?)\s*(?:,|\|)\s*[A-Za-z0-9_-]{10,}\s*(?:,|\|)/g,
					),
				].map((m) => m[1].trim());
			}),
		).join(", ");


	const scrapeScreenshots = () =>
		[...new Map(visibleOrAll(SEL.SHOT_CARD).map((c) => [c.dataset.id, c])).values()].map((card) => {
			const img = $("img", card);
			return {
				id: card.dataset.id,
				url: $(".btn-copy-png-url", card)?.dataset.url || `https://screenshot-v2.corp.google.com/${card.dataset.id}`,
				thumb: img?.src || "",
				fallback: img?.dataset.fallbackSrc || "",
				title: $(".cs-img-title", card)?.title || "",
				time: $(".cs-img-time", card)?.title || "",
				note: $(".cs-note-input", card)?.value.trim() || "",
			};
		});

	const CASE_ID_RE = /\b(\d{1,2}-\d{10,20})\b/;
	const scrapeCaseId = () => {
		const sources = [
			() => location.href,
			() => visibleOr('[debug-id="case-id"] .case-id, span.case-id')?.textContent,
			() => visibleOr('[data-infocase="case_id"]')?.textContent,
			() => visibleOr('[data-infocase="caseId"]')?.textContent,
			() => document.title,
			() => visibleOr(".above-section")?.innerText,
		];
		for (const get of sources) {
			const m = CASE_ID_RE.exec(get() || "");
			if (m) return m[1];
		}
		return "";
	};

	const scrapeOverviewField = (labelRe, infoKeys = [], labels = visibleOrAll(".form-label")) => {
		for (const k of infoKeys) {
			const val = fieldText(visibleOr(`[data-infocase="${k}"]`));
			if (val && val !== "NA") return val;
		}
		for (const label of labels) {
			const labelText = label.textContent.trim();
			if (!labelRe.test(labelText)) continue;
			const candidates = label.parentElement
				? $$(
						'sanitized-content, [debug-id="html-value"], .form-value, input, textarea',
						label.parentElement,
					)
				: [];
			const sib = label.nextElementSibling;
			if (sib && !sib.classList.contains("form-label"))
				candidates.push(sib);
			for (const node of candidates) {
				const val = fieldText(node);
				if (val && val !== "NA" && val !== labelText) return val;
			}
		}
		return "";
	};

	const scrapeAdvertiserName = (labels) =>
		scrapeOverviewField(
			/^(Advertiser|Customer|Contact)(\s*Name)?$/i,
			["advertiser_name", "customer_name", "contact_name"],
			labels,
		);

	const scrapeCompanyName = (labels) =>
		scrapeOverviewField(
			/^(Company|Account|Business|Organization)(\s*Name)?$/i,
			["company_name", "account_name", "company"],
			labels,
		);

	const scrapeWebsiteUrl = (labels) => {
		const raw = visibleOr('[data-infocase_listlink="customer_website"]')
			?.textContent?.trim();
		if (raw && raw !== "NA") return raw;
		return scrapeOverviewField(
			/^(Website|Company\s*URL|URL|Domain|Site)(\s*URL)?$/i,
			["website", "website_url", "company_url", "url"],
			labels,
		);
	};

	const getLdap = () =>
		$(SEL.PROFILE_PHOTO)?.src?.match(/photos\/([^/?]+)/)?.[1]?.toLowerCase() || "";

	const safeParseJson = (raw) => {
		if (!raw) return null;
		if (typeof raw === "object") return raw;
		let s = String(raw).trim();
		if (s.startsWith(")]}'")) s = s.slice(4);
		else if (s.startsWith(")]}")) s = s.slice(3);
		s = s.replace(/^,/, "").replace(/^while\s*\(\s*1\s*\)\s*;?/, "").trim();
		try { return JSON.parse(s); } catch { return null; }
	};

	const parseTsMs = (val) => {
		if (!val) return 0;
		if (val instanceof Date) return isNaN(val) ? 0 : val.getTime();
		if (Array.isArray(val)) return parseTsMs(val[0]);
		if (typeof val === "object") return parseTsMs(val.seconds ?? val._seconds ?? val.timestamp);
		const n = Number(val);
		if (n > 1e14 && n < 4e15) return Math.floor(n / 1000);
		if (n > 1e11 && n < 4e12) return n;
		if (n > 1.4e9 && n < 2.6e9) return Math.floor(n * 1000);
		const s = String(val);
		if (/^\s*\d{1,2}[/-]\d{1,2}[/-]\d{4}\b/.test(s)) {
			const d = parseDate(s);
			if (d) return d.getTime();
		}
		const parsed = Date.parse(s);
		if (Number.isFinite(parsed)) return parsed;
		return parseDate(s)?.getTime() || 0;
	};

	const extSend = (payload, ms = 2000) => {
		const rt = typeof chrome !== "undefined" ? chrome?.runtime : null;
		if (tornDown || !rt?.sendMessage) return Promise.resolve({ connected: false, res: null });
		return new Promise((resolve) => {
			let done = false;
			let timeout;
			const finish = (v) => {
				if (done) return;
				done = true;
				timeout?.cancel?.();
				resolve(v);
			};
			timeout = sleep(ms);
			timeout.then(() => finish({ connected: false, res: null }));
			try {
				rt.sendMessage(QPLUS_EXT_ID, payload, (res) =>
					finish(rt.lastError ? { connected: false, res: null } : { connected: true, res: res ?? null }),
				);
			} catch {
				finish({ connected: false, res: null });
			}
		});
	};

	const extGetStore = async (action, fallbackAction, key, ms = 1500) => {
		const out = await extSend({ action, key }, ms);
		if (!out.connected) return undefined;
		if (out.res?.data != null) return safeParseJson(out.res.data) ?? out.res.data;
		const legacy = await extSend({ action: fallbackAction, keys: [key] }, Math.min(ms, 900));
		const data = legacy.res?.data ?? legacy.res;
		return data && typeof data === "object" ? safeParseJson(data[key]) ?? data[key] ?? null : null;
	};

	const extFetchText = async (url, body, ms = 3500) => {
		const headers = {
			accept: "*/*",
			"cache-control": "no-cache",
			"content-type": "application/x-www-form-urlencoded;charset=UTF-8",
			pragma: "no-cache",
			"x-same-domain": "1",
		};
		const pick = (r) => {
			if (!r) return null;
			if (typeof r === "string") return r.trim() ? r : null;
			const v = r.data ?? r.rawText ?? r.raw ?? r.json ?? r.body ?? r.text ?? r.content ?? r.result ?? r.response;
			return v != null && v !== "" ? (typeof v === "string" ? v : JSON.stringify(v)) : null;
		};
		const fetchWeb = () =>
			extSend({ action: "FETCH_DATA_FROM_WEB", apiUrl: url, method: "POST", headers, body, dataType: "text", responseType: "text" }, ms);
		const fetchApi = () =>
			extSend({ type: "FETCH_API", url, options: { method: "POST", headers, body } }, ms);
		if (state.extFetchMode === "web") {
			const out = await fetchWeb();
			return out.connected ? pick(out.res) : null;
		}
		if (state.extFetchMode === "api") {
			const out = await fetchApi();
			return out.connected ? pick(out.res) : null;
		}
		const out = await fetchWeb();
		if (!out.connected) return null;
		const webText = pick(out.res);
		if (webText != null) {
			state.extFetchMode = "web";
			return webText;
		}
		if (state.extFetchMode === "web") return null;
		const apiOut = await fetchApi();
		const apiText = apiOut.connected ? pick(apiOut.res) : null;
		if (apiText != null) state.extFetchMode = "api";
		return apiText;
	};

	const parseGaugeChunks = (rawText) => {
		if (!rawText) return [];
		let s = String(rawText).trim().replace(/^p?\)\]\}'?/, "").trim();
		const payloads = [];
		let buf = "";
		for (const line of s.split(/\r?\n/)) {
			const t = line.trim();
			if (!t || /^\d+$/.test(t)) continue;
			buf += (buf ? "\n" : "") + line;
			try {
				const parsed = JSON.parse(buf);
				buf = "";
				if (Array.isArray(parsed))
					for (const item of parsed)
						if (Array.isArray(item) && item[0] === "wrb.fr" && typeof item[2] === "string")
							payloads.push(item[2]);
			} catch { }
		}
		return payloads;
	};

	const parseGaugeEval = (sampleId, rawText) => {
		const rpc = parseGaugeChunks(rawText)[0];
		if (!rpc) return null;
		const payload = safeParseJson(rpc);
		const entries = Array.isArray(payload?.[4]) && payload[4].length ? payload[4] : payload?.[3];
		if (!Array.isArray(entries) || !entries.length) return null;
		const entry = Array.isArray(entries[0]) && typeof entries[0][0] === "string" ? entries : entries[0];
		if (!Array.isArray(entry)) return null;
		const meta = Array.isArray(entry[0]) ? entry[0] : [];
		const caseId =
			CASE_ID_RE.exec(String(meta[17] || ""))?.[1] ||
			meta.reduce((acc, v) => acc || (typeof v === "string" ? CASE_ID_RE.exec(v)?.[1] : ""), "") ||
			CASE_ID_RE.exec(JSON.stringify(entry[1] || ""))?.[1] ||
			"";
		const ts = parseTsMs(meta[3]) || parseTsMs(meta[11]);
		return { sampleId, caseId, timestamp: ts, url: `https://gauge.corp.google.com/evaluation/${sampleId}` };
	};

	const QPLUS_SKIP_KEYS = new Set(["casedata", "gaugeData", "raw", "caseInfo", "caseDetails", "meta", "metadata", "updatedAt", "createdAt", "timestamp", "caseId", "evaluations", "samples"]);
	const upsertQPlus = (map, entry) => {
		if (!entry?.sampleId) return;
		const prev = map.get(entry.sampleId);
		if (!prev || entry.timestamp > prev.timestamp) map.set(entry.sampleId, entry);
	};

	const collectStoreQPlus = (storeObj, activeCase, matches, knownIds) => {
		if (!storeObj || typeof storeObj !== "object") return;
		const pushObj = (sidKey, obj, fallbackCase) => {
			if (!obj || typeof obj !== "object") return;
			const meta = obj.metadata && typeof obj.metadata === "object" ? obj.metadata : {};
			const sid = String(obj.sampleId || meta.sampleId || meta.eventId || obj.id || sidKey || "").trim();
			if (!QPLUS_UUID_RE.test(sid)) return;
			knownIds.add(sid);
			const cid = CASE_ID_RE.exec(String(meta.caseId || obj.caseId || fallbackCase || ""))?.[1] || fallbackCase;
			if (cid !== activeCase) return;
			const rawTs = meta.createTime || meta.createTimeMicros || meta.updateTime || meta.updateTimeMicros || obj.createTime || obj.createTimeMicros || obj.labelingTime || obj.LabelingTime || obj.timestamp || obj.updatedAt || obj.createdAt || obj.date || obj.workflow?.createTime || obj.workflow?.labelingTime || obj.workflow?.timestamp || obj.workflow?.date || 0;
			upsertQPlus(matches, { sampleId: sid, caseId: cid, timestamp: parseTsMs(rawTs), url: obj.url || `https://gauge.corp.google.com/evaluation/${sid}` });
		};
		const scan = (container, fallbackCase) => {
			if (!container || typeof container !== "object") return;
			if (Array.isArray(container)) return container.forEach((v) => pushObj("", v, fallbackCase));
			for (const [k, v] of Object.entries(container))
				if (!QPLUS_SKIP_KEYS.has(k) && v && typeof v === "object")
					pushObj(k, v, fallbackCase);
		};
		for (const [k, rec] of Object.entries(storeObj)) {
			if (!rec || typeof rec !== "object") continue;
			scan(rec, k);
			scan(rec.evaluations, k);
			scan(rec.samples, k);
			if (rec.gaugeData && typeof rec.gaugeData === "object") {
				scan(rec.gaugeData.raw?.samples, k);
				scan(rec.gaugeData.samples, k);
				scan(rec.gaugeData, k);
			}
		}
	};

	// shortcut: live Gauge crawl requires extension gnhkacnhcenacadhaohjdkmkgfikdkoh + gauge_wiz_data; signals needsGaugeVisit when the session is missing or invalid
	const crawlGaugeLive = async (knownIds, targetCaseId = "") => {
		const wiz = await extGetStore("SESSION_GET", "GET_SESSION_STORAGE", "gauge_wiz_data");
		if (wiz === undefined) return { items: [], needsGaugeVisit: false };
		const at = wiz?.SNlM0e || wiz?.atToken || wiz?.at;
		const ldap = String(wiz?.oPEP7c || wiz?.ldap || getLdap()).split("@")[0].trim();
		if (!at || !ldap) return { items: [], needsGaugeVisit: true };
		const st = safeParseJson(localStorage.getItem("gauge_crawler_settings"));
		const pools = (Array.isArray(st?.categories) ? st.categories.filter((c) => GAUGE_POOLS[c]) : []);
		const cats = pools.length ? pools : Object.keys(GAUGE_POOLS);
		const tomorrow = new Date();
		tomorrow.setDate(tomorrow.getDate() + 1);
		const start = new Date(tomorrow);
		start.setDate(tomorrow.getDate() - 14);
		const range = [start.getTime() * 1000, tomorrow.getTime() * 1000];
		const baseUrl = "https://gauge.corp.google.com/_/GaugeUi/data/batchexecute";
		let gotValidRpc = false;
		const queues = await Promise.all(
			cats.map(async (cat) => {
				try {
					const [id2, id3] = GAUGE_POOLS[cat];
					const src = encodeURIComponent(`/reports/${GAUGE_FIXED_ID_1}/${id2}/${id3}`);
					const req = [[["cxEPNd", JSON.stringify([[GAUGE_FIXED_ID_1, id2, id3], 1, range, [ldap], null, null, [25], null, 1, 1]), null, "generic"]]];
					const txt = await extFetchText(`${baseUrl}?rpcids=cxEPNd&source-path=${src}&hl=en&rt=c`, `f.req=${encodeURIComponent(JSON.stringify(req))}&at=${encodeURIComponent(at)}&`);
					const chunks = parseGaugeChunks(txt);
					if (chunks.length) gotValidRpc = true;
					const lp = safeParseJson(chunks[0]);
					return Array.isArray(lp?.[0]) ? lp[0].filter((id) => typeof id === "string" && QPLUS_UUID_RE.test(id)) : [];
				} catch { return []; }
			}),
		);
		if (!gotValidRpc) return { items: [], needsGaugeVisit: true };
		const seen = new Set();
		const candidates = [];
		for (let i = 0; candidates.length < 40; i++) {
			let hasMore = false;
			for (const q of queues) {
				if (i >= q.length) continue;
				hasMore = true;
				if (!seen.has(q[i])) {
					seen.add(q[i]);
					candidates.push(q[i]);
					if (candidates.length >= 40) break;
				}
			}
			if (!hasMore) break;
		}
		const toFetch = candidates.filter((id) => !knownIds.has(id)).slice(0, 15);
		const crawled = [];
		for (let i = 0; i < toFetch.length; i += 5) {
			if (tornDown) break;
			const res = await Promise.all(
				toFetch.slice(i, i + 5).map(async (sid) => {
					try {
						const req = [[["VrCtgf", JSON.stringify([sid]), null, "generic"]]];
						const txt = await extFetchText(`${baseUrl}?rpcids=VrCtgf&source-path=${encodeURIComponent(`/evaluation/${sid}`)}&hl=en&rt=c`, `f.req=${encodeURIComponent(JSON.stringify(req))}&at=${encodeURIComponent(at)}&`);
						return parseGaugeEval(sid, txt);
					} catch { return null; }
				}),
			);
			let hitTarget = false;
			for (const e of res) {
				if (!e) continue;
				crawled.push(e);
				if (targetCaseId && e.caseId === targetCaseId) hitTarget = true;
			}
			if (hitTarget) break;
		}
		state.qplusCrawledAt = Date.now();
		if (crawled.length) {
			const merged = new Map();
			for (const item of [...crawled, ...state.qplusCache])
				if (item?.sampleId && !merged.has(item.sampleId)) merged.set(item.sampleId, item);
			state.qplusCache = [...merged.values()].slice(0, 40);
		}
		return { items: state.qplusCache, needsGaugeVisit: false };
	};

	const collectDomQPlus = (caseId, matches, knownIds) => {
		if (!caseId) return;
		for (const a of $$(SEL.QPLUS_LINK)) {
			if (a.closest('[contenteditable="true"], [card-type="case-note"], .editor')) continue;
			const sid = /evaluation\/([0-9a-f-]{36})/i.exec(a.getAttribute("href") || "")?.[1];
			if (!sid || !QPLUS_UUID_RE.test(sid)) continue;
			knownIds?.add(sid);
			const wrap = a.closest("[data-case-id], .cg-case-item-wrapper, .cg-drawer-container, material-tab-panel");
			const cid = CASE_ID_RE.exec(wrap?.getAttribute?.("data-case-id") || wrap?.textContent || "")?.[1] || "";
			if (cid === caseId) upsertQPlus(matches, { sampleId: sid, caseId, timestamp: 0, url: `https://gauge.corp.google.com/evaluation/${sid}` });
		}
	};

	const fetchQPlusForCase = async (caseId, { forceLive = false } = {}) => {
		if (!caseId) return { entry: null, needsGaugeVisit: false };
		const matches = new Map();
		const knownIds = new Set();
		try {
			collectStoreQPlus(safeParseJson(localStorage.getItem("g_case_extension_data")), caseId, matches, knownIds);
		} catch { }
		try {
			collectStoreQPlus(await extGetStore("STORAGE_GET", "GET_STORAGE", "g_case_extension_data"), caseId, matches, knownIds);
		} catch { }
		collectDomQPlus(caseId, matches, knownIds);
		const fromCache = (list) => list.filter((e) => e.caseId === caseId).forEach((e) => upsertQPlus(matches, e));
		for (const e of state.qplusCache) if (e?.sampleId) knownIds.add(e.sampleId);
		fromCache(state.qplusCache);
		let needsGaugeVisit = false;
		if (!matches.size && (forceLive || Date.now() - state.qplusCrawledAt > 20000)) {
			try {
				const live = await crawlGaugeLive(knownIds, caseId);
				needsGaugeVisit = Boolean(live?.needsGaugeVisit);
				fromCache(live?.items || []);
			} catch { }
		}
		const entry = [...matches.values()].sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))[0] || null;
		return { entry, needsGaugeVisit: !entry && needsGaugeVisit };
	};

	// === 5. Note builder ===
	const TD_STYLE =
		"border:1pt solid #000;vertical-align:top;padding:5pt;overflow:hidden;word-break:break-word;overflow-wrap:anywhere;box-sizing:border-box;position:relative;";
	const FONT_STYLE = `font-size:${NOTE_FONT.size};font-family:${NOTE_FONT.family};color:#000;white-space:pre-wrap;`;


	const green = (s) => `<span style="color:#188038;">${s}</span>`;
	const highlightPlaceholders = (s) =>
		esc(s).replace(
			/\{[^}]+\}/g,
			`<span class="qm-hl" data-qm-hl="1" style="${HL_STYLE}padding:1px 4px;">$&</span>`,
		);
	const delBtnHTML = (title = "Delete row", sec = false) =>
		`<span class="qm-del-row" data-del-row="1"${sec ? ' data-del-sec="1"' : ""} contenteditable="false" title="${title}" style="position:absolute;top:4px;right:4px;cursor:pointer;color:#000000;background:#FF6666;font-weight:700;font-size:10pt;line-height:1;padding:1px 5px;border-radius:4px;user-select:none;">✕</span>`;
	const sectionHead = (title) =>
		`<tr data-sec-head="1" style="height:21pt"><td colspan="2" style="${TD_STYLE}background:#fff2cc;text-align:center;">${delBtnHTML("Delete section", true)}<span style="${FONT_STYLE}font-weight:700;">${title}</span> <span style="${FONT_STYLE}font-style:italic;">(Mandatory)</span></td></tr>`;
	const noteRow = (lbl, desc, val = "NA", bg = "", attr = "") => {
		const bgCss = bg ? `background:${bg};` : "";
		const descHTML = desc
			? `<div class="qm-desc" data-qm-desc="1" style="font-size:${NOTE_FONT.size};font-family:${NOTE_FONT.family};color:#5f6368;margin-top:2px;line-height:1.25;">${desc}</div>`
			: "";

		return `<tr${attr} style="height:21pt"><td width="${COL.label}" style="${TD_STYLE}width:${COL.label} !important;max-width:${COL.label} !important;">${delBtnHTML()}<span style="${FONT_STYLE}${bgCss}font-weight:700;">${lbl}</span>${descHTML}</td><td width="${COL.value}" style="${TD_STYLE}width:${COL.value} !important;max-width:${COL.value} !important;"><span style="${FONT_STYLE}${bgCss}">${val}</span></td></tr>`;
	};
	const rowsHTML = (rows) => rows.map((r) => noteRow(...r)).join("");
	const ulHTML = (items) => `<ul dir="auto" style="margin:0;padding-left:18px;">${items.map((i) => `<li>${i}</li>`).join("")}</ul>`;

	const SCREENSHOT_ROWS = [
		[
			"Website URL worked upon:",
			`[Screenshot of Tag Assistant showing the connected website URL (e.g., ${green("https://www.exampleclient.com")}), or write ${green("NA")} if no website was worked on.]`,
		],
		[
			"Q+ entry:",
			"[Screenshot link of your completed Q+ submission when closing or transferring the case.]",
		],
		[
			"GVC Chat:",
			`[Screenshot of the Google Meet chat if you shared links or steps on the call, or write ${green("NA")}.]`,
		],
		[
			"GAM:",
			`[Screenshot of the Google Chat update sent to the Seller/GAM after the call showing outcome, status, and next steps (or ${green("NA - DFA Case")} for DFA cases).]`,
		],
		[
			"Additional Screenshots",
			`[Any extra screenshots showing ${green("setup, troubleshooting, validation, or issues")} needed for this case.] ✨`,
		],
	];
	const IMPL_ROWS = [
		[
			"Google Ads Conversion Status:",
			`[Screenshot of ${green("Goals &gt; Conversions &gt; Summary")} showing ${green("No recent conversions")}, ${green("Recording conversions")}, or ${green("Active")} status with the matching CID and action name, or ${green("NA")}.]`,
		],
		[
			"Google Ads Conversion Settings:",
			`[Screenshot of conversion settings (${green("Goal")}, ${green("Primary/Secondary")}, ${green("Count")}, ${green("Value")}, ${green("Data-driven")} attribution) and Tag Setup showing ${green("Conversion ID")} (${green("AW-XXXXXXXXX")}) and ${green("Conversion Label")}.]`,
		],
		[
			"GTM / Website Backend:",
			`[Screenshot of GTM showing the Conversion Tag, Conversion Linker, and Trigger, or website code showing ${green("gtag.js")} in ${green("`&lt;head&gt;`")} and the event snippet; or ${green("NA")}.]`,
		],
		[
			"Tag Assistant Tag Fired:",
			`[Screenshot of Tag Assistant showing Conversion Tag and Linker under ${green('"Tags Fired"')} with matching ${green("ID")}, ${green("Label")}, and ${green("Value")}/${green("Currency")}, or write ${green("NA")}.]`,
		],
		[
			`<i>“Hit Sent”</i> in Tag Assistant OR Network Header ${green("200 OK")}:`,
			`[Screenshot of Tag Assistant ${green('"Hit Sent"')} or DevTools Network tab showing the ${green("googleadservices.com/pagead/conversion/")} request with matching Label and ${green("200 OK")} status, or ${green("NA")}.]`,
		],
	];
	// Must stay the LAST row: syncEcRows inserts EC rows right before it.
	const IMPL_TAIL_ROW = [
		"Additional Screenshots:",
		`[Any extra screenshots of ${green("reports, errors, or discrepancies")} needed to support your troubleshooting.] ✨`,
	];
	const EC_ROWS = [
		[
			"Google Ads EC Settings: (Only for ECW)",
			`[Screenshot showing ${green("Turn on enhanced conversions")} checked and method chosen (${green("Google tag")} or ${green("GTM")}), or write ${green("NA")}.]`,
			"1",
		],
		[
			"Customer Data Terms Accepted: (Only for ECW)",
			`[Screenshot showing Customer Data Terms accepted in Google Ads, or write ${green("NA")}.]`,
			"1",
		],
		[
			`Error-Free ${green("em")} Parameter OR ${green("ecsid")} PII Stitching: (Only for ECW)`,
			`[Screenshot of Tag Assistant or Network showing valid hashed ${green("em")} (${green("em=tv.1~em.&lt;sha256&gt;")}, not ${green("em.e0")}), or 2 screenshots with matching ${green("ecsid")} across PII and conversion events; or ${green("NA")}.]`,
			"1",
		],
		[
			"Tag Diagnostics / EC Qualdash: (only for ECW)",
			`[Day 7 screenshot of Tag Diagnostics showing ${green('"Recording enhanced conversions"')} (Excellent, no alerts) and/or ${green("EC Qualdash WAI")}, or write ${green("NA")}.]`,
			"diag",
		],
	];
	const ecRowsHTML = (is5Days = isAppt5DaysBefore()) =>
		EC_ROWS.filter(([, , kind]) => is5Days || kind !== "diag")
			.map(([lbl, desc, kind]) =>
				noteRow(lbl, desc, "NA", "", ` data-ec-row="${kind}"`),
			)
			.join("");

	const resolveTemplate = (key, domTasks, is5Days) => {
		if (!key) return null;
		const cfg =
			NOTE_TEMPLATES[key] ||
			(key.startsWith("SO - ") ? soTemplate(key) : { subStatus: key });
		const isEcVerify =
			is5Days &&
			isEcTask(domTasks) &&
			/^SO - (Implementation|Troubleshooting|Education) Only$/.test(
				cfg.subStatus,
			);
		return isEcVerify ? { ...cfg, ...ecVerifiedOverride(domTasks) } : cfg;
	};

	const NOTE_CONTROLS_HTML =
		'<div class="cdtx__uioncall_control"><span class="cdtx__uioncall_control-load" data-text="Split &amp; Transfer" data-btnclk="oncall_templ_lt_template">&nbsp;</span><span class="cdtx__uioncall_control-load" data-text="List" data-btnclk="oncall_templ_act_load">&nbsp;</span><span class="cdtx__uioncall_control-save" data-text="Save" data-btnclk="oncall_templ_act_save" data-btntooltip="Save template Reuse">&nbsp;</span><span class="cdtx__uioncall_control-remove" data-text="Remove" data-btnclk="oncall_templ_act_remove">&nbsp;</span></div>';

	const safeHttpUrl = (u) =>
		typeof u === "string" && /^https?:\/\//i.test(u.trim()) ? u.trim() : "";

	const buildNoteTemplateHTML = (
		templateKey,
		{
			verifiedTags = "",
			domTasks = scrapeDomTasks(),
			seIds = scrapeSpeakeasyIds(),
			screenshots = [],
			qplusEntry = null,
			is5Days = isAppt5DaysBefore(),
			cfg = resolveTemplate(templateKey, domTasks, is5Days),
			taskVal = domTasks || cfg?.taskTypes || "NA",
		} = {},
	) => {
		const comments = cfg?.comments || [];
		const consent =
			cfg?.subStatus &&
				!/Attempted Contact|Not Reachable|Unreachable/i.test(cfg.subStatus)
				? "No"
				: "NA";
		const commentsHTML = comments.length ? ulHTML(comments.map((c) => highlightPlaceholders(c))) : "NA";

		const qplusUrl = safeHttpUrl(qplusEntry?.url);
		const qplusHTML = qplusUrl
			? `<a href="${esc(qplusUrl)}" target="_blank" rel="noopener noreferrer" style="color:#1155cc;">${esc(qplusUrl)}</a>`
			: "";
		const shotItems = screenshots
			.map((s) => {
				const u = safeHttpUrl(s.url);
				return u ? `${s.note ? `${esc(s.note)}: ` : ""}<a href="${esc(u)}" target="_blank" rel="noopener noreferrer" style="color:#1155cc;">${esc(u)}</a>` : "";
			})
			.filter(Boolean);
		const shotsHTML = shotItems.length ? ulHTML(shotItems) : "";
		const screenshotRows = SCREENSHOT_ROWS.map((r) => {
			if (qplusHTML && r[0] === "Q+ entry:") return [r[0], r[1], qplusHTML];
			if (shotsHTML && /^Additional Screenshots/.test(r[0])) return [r[0], r[1], shotsHTML];
			return r;
		});

		const generalRows = [
			[
				"Date:",
				`[Date of the call, contact attempt, or follow-up action in ${green("YYYY-MM-DD")} format.]`,
				isoDate(),
				"#c9daf8",
			],
			[
				"Speakeasy ID:",
				`[SpeakEasy session ID from the dashboard (e.g., ${green("P100000000381267617")}). Separate multiple IDs with commas, or write ${green("NA")} for email/offline updates.]`,
				esc(seIds),
			],
			[
				"Sub-status:",
				'[Connect Cases sub-status chosen in Q+ (see <a href="http://goto.google.com/tsStatuses" target="_blank" style="color:#1155cc;">go/tsStatuses</a>).]',
				`<span class="_sub_i" data-btnclk="choice_status_list" data-infocase="status_case">${highlightPlaceholders(cfg?.subStatus || "NA")}</span>`,
			],
			[
				"Next Follow-Up Date",
				`[Next follow-up date in ${green("YYYY-MM-DD")} format, or write ${green("NA")} if no follow-up is needed.]`,
				`<span data-btnclk="oncall_templ_act_flchoice" data-dateformat="Y-m-d" data-text="oncall_templ_act_flchoice-text">${esc(currentFollowUp())}</span>`,
			],
			[
				"Task types:",
				`[Main task type(s) worked on, separated by commas (e.g., ${green("Ads - Conversion Tracking, Ads - Enhanced Conversions for Web (ECW)")}), or ${green("NA")} if none.]`,
				`<span class="qm-task-pick" data-task-pick="1" style="${HL_STYLE}padding:1px 6px;cursor:pointer;display:inline-block;" title="Click to search/select Task Types">${esc(taskVal)}</span>`,
			],
			[
				"Implemented tags:",
				`[Exact conversion action name(s) set up, checked, or fixed in Google Ads, separated by commas (e.g., ${green("Phone_call, lead_form, Purchase_Shopify")}), or ${green("NA")}.]`,
				verifiedTags
					? `<span>${esc(verifiedTags)}</span>`
					: `<span data-tags-auto="1">${esc(tagsForTasks(taskVal))}</span>`
			],
			[
				"CID:",
				`[10-digit Google Ads Customer ID (${green("XXX-XXX-XXXX")}) confirmed and worked on during the call. Separate multiple CIDs with commas, or write ${green("NA")}.]`,
				esc(scrapeCid()),
			],
			[
				"Checked and obtained recording consent from the customer before proceeding with the call",
				`[Write ${green("Yes")} or ${green("No")} to confirm you got recording consent at the start of the call, or ${green("NA")} if unreachable.]`,
				consent,
			],
			[
				"Call Summary:",
				"[Short 1–2 sentence summary of what happened on the call or in the email.]",
				comments.length ? highlightPlaceholders(comments[0]) : "NA",
			],
			[
				"Sub-status Reason :",
				"[Clear reason for choosing this sub-status.]",
				`<span class="cdtx__uioncall-oct_test">${esc(cfg?.subStatusReason || "NA")}</span>`,
			],
			[
				"Additional information:&nbsp;",
				"[Key steps taken, test results, and extra notes from the call or case.]",
				commentsHTML,
			],
		];

		const body =
			sectionHead("General Details") +
			rowsHTML(generalRows) +
			sectionHead("Screenshots") +
			rowsHTML(screenshotRows) +
			sectionHead("Implementation Screenshots") +
			rowsHTML(IMPL_ROWS) +
			(isEcTask(taskVal) ? ecRowsHTML(is5Days) : "") +
			rowsHTML([IMPL_TAIL_ROW]);

		return `<div id="noteCaseUI" class="cdtx__uioncall">${NOTE_CONTROLS_HTML}<article class="cdtx__uioncall_outer"><table style="width:100% !important;border-collapse:collapse !important;margin:8px 0 !important;box-sizing:border-box !important;"><colgroup><col width="${COL.label}" style="width:${COL.label} !important;"><col width="${COL.value}" style="width:${COL.value} !important;"></colgroup><tbody>${body}</tbody></table></article></div>`;
	};

	// === 6. Note editing ===
	const NA_RE = /^\s*NA\s*$/i;
	const isSecHead = (tr) =>
		Boolean(tr.dataset.secHead || tr.cells?.[0]?.colSpan > 1);
	const isTaskTypesRow = (tr) => /^[✕\s]*Task types:/i.test(cellText(tr, 0));

	const isFabVisible = (n) => {
		if (!n) return false;
		const r = n.getBoundingClientRect();
		return (
			r.width > 0 &&
			r.height > 0 &&
			getComputedStyle(n).visibility !== "hidden"
		);
	};

	const NON_BUBBLING_HOVER = new Set([
		"pointerenter",
		"mouseenter",
		"pointerleave",
		"mouseleave",
	]);

	const dispatchHover = (target, types, stopAt = target) => {
		const rect = target.getBoundingClientRect();
		const base = {
			cancelable: true,
			view: window,
			clientX: rect.left + rect.width / 2,
			clientY: rect.top + rect.height / 2,
		};
		const makeEvt = (type, bubbles) => {
			const Evt =
				type.startsWith("pointer") && typeof PointerEvent === "function"
					? PointerEvent
					: MouseEvent;
			return new Evt(type, { ...base, bubbles });
		};
		const chain = [];
		for (let n = target; n && n !== document.body; n = n.parentElement) {
			chain.push(n);
			if (n === stopAt) break;
		}
		for (const type of types) {
			if (NON_BUBBLING_HOVER.has(type)) {
				for (const n of chain) n.dispatchEvent(makeEvt(type, false));
			} else {
				target.dispatchEvent(makeEvt(type, true));
			}
		}
	};

	const openFabMenu = async (fab, isMenuOpen) => {
		if (tornDown) return false;
		const target = $("material-icon i, material-icon", fab) || fab;
		const stopAt = fab.closest("write-deck") || fab;
		// Step 1: hover over the "+" trigger
		dispatchHover(
			target,
			["pointerenter", "pointerover", "mouseenter", "mouseover", "mousemove"],
			stopAt,
		);
		if (await waitFor(isMenuOpen, 1200).catch(() => null)) return true;
		if (tornDown) return false;

		// Step 2: leave and re-hover in case hover state got stuck
		dispatchHover(
			target,
			["pointerout", "mouseout", "pointerleave", "mouseleave"],
			stopAt,
		);
		if (!(await sleep(150)) || tornDown) return false;
		dispatchHover(
			target,
			["pointerenter", "pointerover", "mouseenter", "mouseover", "mousemove"],
			stopAt,
		);
		if (await waitFor(isMenuOpen, 1200).catch(() => null)) return true;
		if (tornDown) return false;

		// Step 3: click fallback if hover still did not expand the menu
		target.click();
		return Boolean(await waitFor(isMenuOpen, 1000).catch(() => null));
	};

	const clickFabAction = async (actionSel, maxRetries = 2, shouldContinue = () => true) => {
		const findBtn = () => $$(actionSel).find(isFabVisible) || null;
		for (let attempt = 1; attempt <= maxRetries; attempt++) {
			if (tornDown || !shouldContinue()) return null;
			let actionBtn = findBtn();
			if (!actionBtn) {
				const fab = $$(SEL.WRITE_CARD_FAB).find(isFabVisible);
				if (!fab) return null;
				await openFabMenu(fab, findBtn);
				if (tornDown || !shouldContinue()) return null;
				actionBtn = findBtn();
			}
			if (actionBtn) {
				const beforeCards = new Set($$(SEL.WRITE_CARDS));
				($("material-icon i, i", actionBtn) || actionBtn).click();
				const newCard = await waitFor(
					() => $$(SEL.WRITE_CARDS).find((c) => !beforeCards.has(c)),
					3000,
				).catch(() => null);
				if (tornDown || !shouldContinue()) return null;
				if (newCard) return newCard;
			}
			if (!(await sleep(400))) return null;
		}
		return null;
	};

	const insertNote = async (
		templateHTML,
		replaceExisting,
		forceNew = false,
		shouldContinue = () => true,
	) => {
		const active = () => !tornDown && shouldContinue();
		if (!active()) return false;
		let caseNote = forceNew ? null : getVisibleCaseNote();
		if (!caseNote) {
			const newCard = await clickFabAction(SEL.CREATE_NOTE, 2, shouldContinue);
			if (!active()) return false;
			caseNote =
				(await waitFor(
					() => (newCard ? $(SEL.CASE_NOTE, newCard) : getVisibleCaseNote()),
					2500,
				).catch(() => null)) || getVisibleCaseNote();
		}
		if (!active() || !caseNote) return false;
		const rawHTML = typeof templateHTML === "function" ? templateHTML() : templateHTML;
		if (!active() || !rawHTML) return false;
		const html = toSafeHTML(rawHTML);
		const existing = replaceExisting && $(SEL.NOTE_ROOT, caseNote);
		if (existing) existing.outerHTML = html;
		else caseNote.insertAdjacentHTML("beforeend", html);
		fire(caseNote, "input");
		return true;
	};

	const syncEcRows = (tbl, taskText) => {
		const tbody = tbl?.tBodies?.[0] || tbl;
		if (!tbody) return;
		const existingEc = $$("tr", tbody).filter(
			(tr) => tr.dataset.ecRow || /\(only for ecw\)/i.test(cellText(tr, 0)),
		);
		if (!isEcTask(taskText)) {
			existingEc.forEach((tr) => tr.remove());
			return;
		}
		if (existingEc.length) return;
		const implHead = $$("tr", tbody).find((r) =>
			/implementation screenshots/i.test(r.textContent),
		);
		if (!implHead) return;
		const html = toSafeHTML(ecRowsHTML());
		const last = tbody.lastElementChild;
		if (
			last &&
			last !== implHead &&
			/additional screenshots/i.test(cellText(last, 0))
		)
			last.insertAdjacentHTML("beforebegin", html);
		else tbody.insertAdjacentHTML("beforeend", html);
	};

	const isReadOnlyLogNode = (n) =>
		Boolean(n?.closest?.("read-deck, .message-body-panel, .message-body"));

	const deleteRow = (delBtn) => {
		if (!delBtn || isReadOnlyLogNode(delBtn)) return;
		const tr = delBtn.closest("tr");
		const note = tr?.closest(SEL.CASE_NOTE);
		if (!note && !tr?.closest('[contenteditable="true"]')) return;
		if (tr) {
			if (delBtn.dataset.delSec || isSecHead(tr))
				while (
					tr.nextElementSibling &&
					!isSecHead(tr.nextElementSibling)
				)
					tr.nextElementSibling.remove();
			tr.remove();
		}
		fire(note, "input");
	};

	const findNaTextNode = (root) => {
		const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
		for (let tn; (tn = walker.nextNode());)
			if (NA_RE.test(tn.nodeValue)) return tn;
		return null;
	};

	const clearNaAtNode = (raw) => {
		if (!raw || isReadOnlyLogNode(raw)) return false;
		const note = raw.closest(
			`${SEL.CASE_NOTE}, ${SEL.NOTE_ROOT}, .cdtx__uioncall`,
		);
		if (!note || isReadOnlyLogNode(note)) return false;
		const editable = note.closest(`${SEL.CASE_NOTE}, [contenteditable="true"]`);
		if (!editable?.isContentEditable) return false;
		const td = raw.closest("td");
		const isValTd = !td || td !== td.parentElement?.cells?.[0];

		const deleteRange = (tn, start = 0, end = tn.nodeValue.length) => {
			tn.parentElement?.removeAttribute("data-btnclk");
			editable.focus?.();
			const sel = window.getSelection();
			if (!sel) return;
			const r = document.createRange();
			r.setStart(tn, start);
			r.setEnd(tn, end);
			sel.removeAllRanges();
			sel.addRange(r);
			document.execCommand("delete", false, null);
			if (tn.isConnected && NA_RE.test(tn.nodeValue)) {
				// execCommand refused (non-editable span): swap in a zero-width char and park the caret.
				tn.nodeValue = "\u200B";
				const r2 = document.createRange();
				r2.setStart(tn, 1);
				r2.collapse(true);
				sel.removeAllRanges();
				sel.addRange(r2);
			}
			fire(editable, "input");
		};

		const tn =
			(isValTd &&
				td &&
				NA_RE.test(td.textContent) &&
				findNaTextNode(td)) ||
			(NA_RE.test(raw.textContent || "") && findNaTextNode(raw));
		if (tn) {
			deleteRange(tn);
			return true;
		}

		const sel = window.getSelection();
		const a = sel?.anchorNode;
		if (isValTd && a?.nodeType === 3 && note.contains(a)) {
			for (const m of a.nodeValue.matchAll(/\bNA\b/g)) {
				if (
					sel.anchorOffset >= m.index &&
					sel.anchorOffset <= m.index + 2
				) {
					deleteRange(a, m.index, m.index + 2);
					return true;
				}
			}
		}
		return false;
	};

	// Written inline so the saved note keeps it (the panel CSS only applies while editing).
	const SKIP_FONT_TAGS = new Set([
		"IMG",
		"BR",
		"HR",
		"COL",
		"COLGROUP",
		"SCRIPT",
		"STYLE",
		"SVG",
		"PATH",
	]);
	const unifyFont = (root) => {
		let changed = false;
		for (const n of [root, ...$$("*", root)]) {
			if (SKIP_FONT_TAGS.has(n.tagName)) continue;
			if (n.style.fontSize === NOTE_FONT.size && /google sans/i.test(n.style.fontFamily)) continue;
			n.style.fontSize = NOTE_FONT.size;
			n.style.fontFamily = NOTE_FONT.family;
			changed = true;
		}
		return changed;
	};
	const stripDelBtnsOnSubmit = (e) => {
		const submitBtn = toElement(e.target)?.closest(SEL.SUBMIT);
		if (!submitBtn) return;
		const card = submitBtn.closest("card, write-card, .write-card");
		const notes = card ? $$(SEL.CASE_NOTE, card) : [];
		if (!notes.length) return;
		let removed = false;
		for (const note of notes) {
			const btns = $$(`${SEL.DEL_BTN}, ${SEL.DESC}`, note);
			btns.forEach((b) => b.remove());
			const hls = $$(HIGHLIGHT_SEL, note);
			hls.reverse().forEach((h) => h.replaceWith(...h.childNodes)); // innermost first
			const fontFixed = unifyFont(note);
			if (btns.length || hls.length || fontFixed) {
				note.focus();
				fire(note, "beforeinput", "input", "keyup", "change");
				removed = true;
			}
		}
		if (removed) state.lastStrippedAt = Date.now();
		// The editor needs a tick to commit the cleaned DOM: swallow this click and click again.
		if (
			e.type === "click" &&
			!submitBtn.dataset.qmCleanSubmit &&
			(removed || Date.now() - state.lastStrippedAt < 120)
		) {
			e.preventDefault();
			e.stopImmediatePropagation();
			submitBtn.dataset.qmCleanSubmit = "1";
			sleep(60).then((ok) => {
				delete submitBtn.dataset.qmCleanSubmit;
				if (ok && !tornDown) submitBtn.click();
			});
		}
	};

	// === 7. UI ===
	const MODAL_TITLE = "font-size:18px;font-weight:700;color:#1D1D1F;margin-bottom:4px;padding:0 32px;";
	const MODAL_SUB = "font-size:14px;color:#6E6E73;margin-bottom:18px;";
	const CANCEL = Symbol("cancel");

	const openModal = (resolve, width = "320px", cancelVal = null) => {
		state.closeModal?.();
		$("#qm-modal-overlay")?.remove();
		const prevFocus = document.activeElement;
		const overlay = el("div", {
			id: "qm-modal-overlay",
			parent: document.body,
			style: "position:fixed;inset:0;padding:12px;box-sizing:border-box;background:rgba(0,0,0,0.15);backdrop-filter:blur(1px);pointer-events:none;display:flex;align-items:center;justify-content:center;z-index:2147483646;",
		});
		const box = el("div", {
			className: "qm-modal-box",
			tabIndex: -1,
			parent: overlay,
			style: `position:relative;display:flex;flex-direction:column;background:#FFF;border-radius:16px;padding:22px;width:${width};max-width:100%;max-height:92vh;pointer-events:auto;box-shadow:0 16px 36px rgba(0,0,0,0.12);text-align:center;border:1px solid rgba(0,0,0,0.05);box-sizing:border-box;`,
		});
		box.setAttribute("role", "dialog");
		box.setAttribute("aria-modal", "true");
		box.setAttribute("aria-labelledby", "qm-modal-title");
		let closed = false;
		const closeRef = () => close(cancelVal);
		const onKeyDown = (e) => {
			if (e.key !== "Escape") return;
			e.preventDefault();
			e.stopImmediatePropagation();
			closeRef();
		};
		const close = (val) => {
			if (closed) return;
			closed = true;
			document.removeEventListener("keydown", onKeyDown, true);
			if (state.closeModal === closeRef) state.closeModal = null;
			overlay.remove();
			if (prevFocus?.isConnected) prevFocus.focus?.({ preventScroll: true });
			resolve(val);
		};
		document.addEventListener("keydown", onKeyDown, true);
		const closeBtn = el("button", {
			type: "button",
			className: "qm-modal-close",
			text: "✕",
			title: "Close",
			parent: box,
			style: "position:absolute;top:10px;right:10px;z-index:2;width:28px;height:28px;border:none;border-radius:8px;background:#F1F3F5;color:#495057;font-size:14px;font-weight:700;line-height:1;cursor:pointer;",
			onClick: closeRef,
		});
		closeBtn.setAttribute("aria-label", "Close");
		const body = el("div", { parent: box, style: "flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;" });
		state.closeModal = closeRef;
		box.focus?.({ preventScroll: true });
		return { modal: body, close };
	};
	const modalActions = (parent, extra = "") => el("div", { parent, style: `display:flex;flex-direction:column;gap:8px;${extra}` });
	const modalBtn = (parent, label, [bg, color], onClick) =>
		el("button", {
			type: "button",
			className: "qm-modal-btn",
			text: label,
			parent,
			style: `padding:10px 14px;border-radius:10px;border:none;font-size:16px;font-weight:600;cursor:pointer;background:${bg};color:${color};`,
			onClick,
		});

	const promptCaseType = (daysOffset) =>
		new Promise((resolve) => {
			const rootOpts = STEP_OPTIONS[daysOffset];
			if (!rootOpts) return resolve(null);
			const { modal, close } = openModal(resolve, "320px", CANCEL);
			const render = (title, items, backFn) => {
				modal.textContent = "";
				el("div", { id: "qm-modal-title", className: "qm-modal-title", text: title, parent: modal, style: MODAL_TITLE });
				el("div", { className: "qm-modal-sub", text: "Choose sub-status:", parent: modal, style: MODAL_SUB });
				const actions = modalActions(modal);
				items.forEach((item, i) => {
					const [label, val] = Array.isArray(item) ? item : [item, item];
					modalBtn(actions, label, PALETTE[i % PALETTE.length], () => (Array.isArray(val) ? render(label, val, renderRoot) : close(val)));
				});
				if (backFn) modalBtn(actions, "← Back", NEUTRAL_BTN, backFn);
				else modalBtn(actions, "Skip / Keep Default", NEUTRAL_BTN, () => close(null));
			};
			const renderRoot = () => render(`Options for ${daysOffset} Day(s)`, rootOpts);
			renderRoot();
		});

	const askAddScreenshots = (count) =>
		new Promise((resolve) => {
			if (!count) return resolve(false);
			const { modal, close } = openModal(resolve);
			el("div", { id: "qm-modal-title", className: "qm-modal-title", text: "Add screenshots to the case note?", parent: modal, style: MODAL_TITLE });
			el("div", { className: "qm-modal-sub", text: `${count} screenshot(s) found`, parent: modal, style: MODAL_SUB });
			const actions = modalActions(modal);
			modalBtn(actions, "Yes, choose screenshots", PALETTE[1], () => close(true));
			modalBtn(actions, "No, skip", NEUTRAL_BTN, () => close(false));
		});

	const promptGaugeVisit = (onRetry) =>
		new Promise((resolve) => {
			const { modal, close } = openModal((v) => resolve(v || null));
			el("div", { id: "qm-modal-title", className: "qm-modal-title", text: "Chưa truy cập trang Gauge", parent: modal, style: MODAL_TITLE });
			const sub = el("div", {
				className: "qm-modal-sub",
				text: "Mở trang Gauge để lấy phiên đăng nhập rồi bấm thử lại để tự động crawl Q+.",
				parent: modal,
				style: MODAL_SUB,
			});
			const actions = modalActions(modal);
			modalBtn(actions, "Mở trang Gauge ↗", PALETTE[0], () =>
				window.open(GAUGE_URL, "_blank", "noopener"),
			);
			const retryBtn = modalBtn(actions, "Thử crawl lại Q+", PALETTE[1], async () => {
				if (retryBtn.disabled) return;
				retryBtn.disabled = true;
				retryBtn.textContent = "Đang crawl Q+...";
				const crawlTask = startLoader("Crawling Q+ entry");
				try {
					const res = await onRetry();
					if (tornDown || !retryBtn.isConnected) {
						crawlTask.stop();
						return;
					}
					if (res?.entry) {
						crawlTask.stop();
						return close(res.entry);
					}
					if (!res?.needsGaugeVisit) {
						crawlTask.stop();
						return close(null);
					}
					crawlTask.warn("Gauge session not ready", 2000);
					sub.textContent = "Vẫn chưa có phiên Gauge — hãy đợi trang Gauge tải xong rồi bấm thử lại.";
					retryBtn.textContent = "Thử crawl lại Q+";
					retryBtn.disabled = false;
				} catch {
					if (tornDown || !retryBtn.isConnected) {
						crawlTask.stop();
						return;
					}
					crawlTask.warn("Q+ crawl failed", 2000);
					retryBtn.textContent = "Thử crawl lại Q+";
					retryBtn.disabled = false;
				}
			});
			modalBtn(actions, "Bỏ qua (để NA)", NEUTRAL_BTN, () => close(null));
		});

	const pickScreenshots = (shots) =>
		new Promise((resolve) => {
			const { modal, close } = openModal((v) => resolve(v || []), "min(1600px, 96vw)");
			const picked = new Set();
			el("div", { id: "qm-modal-title", className: "qm-modal-title", text: "Choose screenshots for the case note", parent: modal, style: MODAL_TITLE });
			el("div", { className: "qm-modal-sub", text: "Click a card to select it, then type a title for the note", parent: modal, style: MODAL_SUB });
			const grid = el("div", {
				className: "qm-shot-grid",
				parent: modal,
			});
			const actions = modalActions(modal, "flex-direction:row;flex-wrap:wrap;justify-content:center;position:sticky;bottom:0;background:#FFF;padding:8px 0;");
			const addBtn = modalBtn(actions, "Add 0 to note", PALETTE[0], () => close(shots.filter((s) => picked.has(s))));
			modalBtn(actions, "Skip", NEUTRAL_BTN, () => close([]));

			for (const s of shots) {
				const card = el("div", {
					className: "qm-shot-card",
					parent: grid,
					title: s.title,
					style: "position:relative;border:2px solid #E9ECEF;border-radius:10px;padding:8px;cursor:pointer;user-select:none;",
					onClick: () => setPicked(!picked.has(s)),
				});
				const tick = el("div", {
					text: "✓",
					parent: card,
					style: "display:none;position:absolute;top:14px;right:14px;z-index:1;width:28px;height:28px;border-radius:50%;background:#1971C2;color:#FFF;font-size:18px;font-weight:700;line-height:28px;text-align:center;box-shadow:0 2px 6px rgba(0,0,0,0.25);pointer-events:none;",
				});
				el("img", {
					src: s.thumb,
					loading: "lazy",
					parent: card,
					style: "width:100%;aspect-ratio:16/10;object-fit:cover;border-radius:6px;display:block;background:#F1F3F5;",
					onerror: (e) => {
						e.target.onerror = null;
						if (s.fallback && e.target.src !== s.fallback) e.target.src = s.fallback;
					},
				});
				const titleIn = el("input", {
					className: "qm-shot-input",
					type: "text",
					value: s.note,
					placeholder: "Type a title for the note",
					parent: card,
					style: "width:100%;box-sizing:border-box;margin-top:6px;padding:6px 8px;border:1px solid #CED4DA;border-radius:6px;font-size:13px;cursor:text;user-select:text;",
					onClick: (e) => {
						e.stopPropagation();
						if (!picked.has(s)) setPicked(true);
					},
					onkeydown: (e) => e.stopPropagation(), // keep page keyboard shortcuts from firing while typing
					oninput: () => {
						s.note = titleIn.value.trim();
						if (!picked.has(s)) setPicked(true);
					},
				});
				titleIn.setAttribute("aria-label", "Screenshot title");
				el("div", { text: s.title || s.id, parent: card, style: "font-size:11px;color:#495057;margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" });
				el("div", { className: "qm-shot-time", text: s.time, parent: card, style: "font-size:11px;color:#5C646B;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" });
				const setPicked = (on) => {
					on ? picked.add(s) : picked.delete(s);
					card.style.borderColor = on ? "#1971C2" : "#E9ECEF";
					card.style.background = on ? "#E7F5FF" : "";
					tick.style.display = on ? "block" : "none";
					addBtn.textContent = `Add ${picked.size} to note`;
					if (on && document.activeElement !== titleIn) titleIn.focus();
				};
			}
		});

	const syncCaseTasks = (text) => {
		if (!visibleOr(SEL.SAVE)) visibleOr(SEL.EDIT)?.click();
		const setVal = () => {
			const taskEl = visibleOr(SEL.TASKS);
			if (!taskEl) return;
			const inp = taskEl.matches("input, textarea")
				? taskEl
				: $("input, textarea", taskEl);
			if (inp) {
				inp.value = text;
				fire(inp, "input", "change");
			} else {
				taskEl.textContent = text;
				fire(taskEl, "input");
			}
		};
		setVal();
		after(50, setVal); // edit mode renders its input asynchronously
	};

	const findTaskPickTarget = (node) => {
		const n = toElement(node);
		if (!n || n.closest("#qm-task-pop") || isReadOnlyLogNode(n)) return null;
		const note = n.closest(SEL.CASE_NOTE);
		if (!note || isReadOnlyLogNode(note) || !(n.isContentEditable || note.isContentEditable))
			return null;
		const direct = n.closest(SEL.TASK_PICK);
		if (direct) return direct;
		const td = n.closest("td");
		const tr = td?.parentElement;
		return tr && td === tr.cells?.[1] && isTaskTypesRow(tr)
			? $("span span", td) || td.firstElementChild || td
			: null;
	};

	const openTaskPicker = (initialTarget) => {
		state.closeTaskPop?.();
		let target = initialTarget;
		let taskUpdated = false;
		const current = new Set(
			target.textContent
				.split(",")
				.map((s) => matchTaskType(s.trim()))
				.filter(Boolean),
		);
		if (!current.size || current.has("NA")) {
			current.clear();
			current.add("NA");
		}

		const rect = target.getBoundingClientRect();
		const popWidth = Math.min(320, Math.max(200, innerWidth - 16));
		const popTop = Math.max(8, Math.min(rect.bottom + 4, Math.max(8, innerHeight - 280)));
		const popLeft = Math.max(8, Math.min(rect.left, Math.max(8, innerWidth - popWidth - 8)));
		const pop = el("div", {
			id: "qm-task-pop",
			parent: document.body,
			style: `position:fixed;top:${popTop}px;left:${popLeft}px;width:${popWidth}px;max-width:calc(100vw - 16px);max-height:min(260px,calc(100vh - 16px));background:#fff;border:1px solid #ccc;border-radius:10px;box-shadow:0 8px 24px rgba(0,0,0,0.18);z-index:2147483646;display:flex;flex-direction:column;padding:8px;gap:6px;font-size:12px;box-sizing:border-box;`,
		});
		pop.setAttribute("role", "dialog");
		pop.setAttribute("aria-label", "Task types");
		const rows = [];
		const search = el("input", {
			className: "qm-pop-search",
			type: "search",
			placeholder: "Search task types...",
			parent: pop,
			style: "padding:6px 8px;border:1px solid #ddd;border-radius:6px;flex-shrink:0;font-size:12px;margin-right:30px;",
			oninput: () => {
				const q = search.value.toLowerCase();
				for (const { lbl, lower } of rows)
					lbl.style.display = lower.includes(q) ? "flex" : "none";
			},
		});
		search.setAttribute("aria-label", "Search task types");
		const popCloseBtn = el("button", {
			type: "button",
			className: "qm-pop-close",
			text: "✕",
			title: "Close",
			parent: pop,
			style: "position:absolute;top:8px;right:8px;width:24px;height:24px;border:none;border-radius:6px;background:#F1F3F5;color:#C92A2A;font-size:12px;font-weight:700;line-height:1;cursor:pointer;",
			onClick: () => state.closeTaskPop?.(),
		});
		popCloseBtn.setAttribute("aria-label", "Close");
		const list = el("div", {
			parent: pop,
			style: "flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;display:flex;flex-direction:column;gap:4px;",
		});

		const paint = (lbl, on) =>
			Object.assign(lbl.style, {
				background: on ? HL.bg : "transparent",
				color: on ? HL.fg : "#1D1D1F",
				fontWeight: on ? "700" : "400",
			});
		const refreshList = () => {
			for (const { task, lbl, input } of rows) {
				const on = current.has(task);
				input.checked = on;
				paint(lbl, on);
			}
		};
		const toggle = (t, checked) => {
			if (t === "NA") {
				current.clear();
				if (checked) current.add("NA");
			} else {
				current.delete("NA");
				checked ? current.add(t) : current.delete(t);
			}
			if (!current.size) current.add("NA");
		};
		const apply = () => {
			const text = current.has("NA") ? "NA" : [...current].join(", ");
			if (!target.isConnected) {
				const activeNote = getVisibleCaseNote();
				target =
					(activeNote &&
						findTaskPickTarget(
							$$("tr", activeNote).find(isTaskTypesRow)?.cells?.[1],
						)) ||
					target;
			}
			target.textContent = text;
			syncEcRows(target.closest("table"), text);
			const scope = target.closest("table") || getVisibleCaseNote();
			const tagsEl = scope ? $("[data-tags-auto]", scope) : null;
			if (tagsEl) tagsEl.textContent = tagsForTasks(text);

			fire(target.closest(SEL.CASE_NOTE), "input");
			syncCaseTasks(text);
		};

		for (const t of uniq([...TASK_TYPES, ...current])) {
			const lbl = el("label", {
				className: "qm-pop-item",
				parent: list,
				style: "flex-shrink:0;display:flex;align-items:center;gap:6px;cursor:pointer;padding:4px 6px;border-radius:4px;margin:0;line-height:1.3;min-width:0;overflow-wrap:anywhere;",
			});
			paint(lbl, current.has(t));
			const input = el("input", {
				type: "checkbox",
				checked: current.has(t),
				parent: lbl,
				style: "appearance:auto;-webkit-appearance:checkbox;opacity:1;position:static;width:14px;height:14px;margin:0;flex-shrink:0;cursor:pointer;",
				onchange: (ev) => {
					taskUpdated = true;
					toggle(t, ev.target.checked);
					refreshList();
					apply();
				},
			});
			lbl.append(t);
			rows.push({ task: t, lower: t.toLowerCase(), lbl, input });
		}
		search.focus();

		const onOutside = (ev) => {
			if (!pop.contains(ev.target) && !target.contains(ev.target))
				state.closeTaskPop?.();
		};
		const onKeyDown = (ev) => {
			if (ev.key !== "Escape" || state.closeModal) return;
			ev.preventDefault();
			ev.stopImmediatePropagation();
			state.closeTaskPop?.();
		};
		state.closeTaskPop = (skipSave = false) => {
			if (taskUpdated && !skipSave && !tornDown) {
				syncCaseTasks(target.textContent);
				after(100, () => visibleOr(SEL.SAVE)?.click());
			}
			pop.remove();
			document.removeEventListener("mousedown", onOutside, true);
			document.removeEventListener("keydown", onKeyDown, true);
			state.closeTaskPop = null;
		};
		document.addEventListener("mousedown", onOutside, true);
		document.addEventListener("keydown", onKeyDown, true);
	};

	const onDocClick = (e) => {
		stripDelBtnsOnSubmit(e);
		const raw = toElement(e.target);
		const delBtn = raw?.closest(SEL.DEL_BTN);
		if (delBtn) {
			e.preventDefault();
			e.stopPropagation();
			deleteRow(delBtn);
			return;
		}
		const target = findTaskPickTarget(e.target);
		if (target) {
			e.preventDefault();
			e.stopPropagation();
			openTaskPicker(target);
			return;
		}
		const emailFieldEl = raw?.closest?.(`${SEL.EMAIL_BODY} span.field`);
		if (emailFieldEl && emailFieldEl.isContentEditable) {
			const r = document.createRange();
			r.selectNodeContents(emailFieldEl);
			const sel = window.getSelection();
			sel?.removeAllRanges();
			sel?.addRange(r);
			return;
		}
		if (clearNaAtNode(raw)) e.stopPropagation();
	};

	const getSignatureName = () => {
		let sigName = "";
		try {
			sigName = localStorage.getItem(SIG_KEY)?.trim() || "";
		} catch { }
		if (sigName) return sigName;
		const entered = prompt("Enter your name:")?.trim();
		if (!entered) return "Agent";
		try {
			localStorage.setItem(SIG_KEY, entered);
		} catch { }
		return entered;
	};

	const buildSignatureHTML = () =>
		`<table class="qm-sig" style="width:348px;padding:0 30px;" data-sig-injected="true"><tbody><tr align="left"><td style="width:52px;vertical-align:top;"><img src="https://cdn-icons-png.flaticon.com/512/300/300221.png" width="52" height="52" style="display:block;border-radius:10px;"></td><td style="width:12px;"></td><td style="vertical-align:middle;"><p style="font-size:13px;font-family:-apple-system,BlinkMacSystemFont,'SF Pro Display',sans-serif;margin:0;line-height:1.4;color:#1D1D1F;"><strong style="font-size:105%;color:#1D1D1F;">${esc(getSignatureName())}</strong><br><span style="color:#86868B;">Technical Solutions Team</span><br><span style="color:#86868B;font-weight:500;">TDCX, on behalf of Google</span></p></td></tr></tbody></table>`;

	const emailField = (val, placeholder) =>
		val
			? `<span class="replaced">${esc(val)}</span>`
			: `<span class="field">${esc(placeholder)}</span>`;

	const EMAIL_BODY_WRAP_STYLE = "width: 94%; padding: 3% 3% 0px; max-width: 100%;";
	const wrapEmailBody = (innerHTML) =>
		`<div id="email-body-content" style="${EMAIL_BODY_WRAP_STYLE}">${innerHTML}</div>`;

	const EMAIL_FONT = "font-family: Roboto, Arial, sans-serif; color: rgb(60, 64, 67);";
	const EMAIL_TEXT_STYLE = `font-size: 16px; line-height: 26px; ${EMAIL_FONT}`;

	const buildEmailInnerHTML = (
		tpl,
		{
			advertiserName,
			caseId,
			companyName,
			websiteUrl,
			daysOffset,
			tagName,
			signatureHTML,
		},
	) => {
		const tokens = {
			adv: emailField(advertiserName, "{Tên khách hàng}"),
			caseId: emailField(caseId, "{Case ID}"),
			company: emailField(companyName, "{Tên công ty}"),
			url: emailField(websiteUrl, "{Website URL}"),
			days: emailField(
				daysOffset > 0 ? `${daysOffset} ngày làm việc` : "",
				"{XX days}",
			),
			tag: emailField(
				tagName && tagName !== "NA" ? tagName : "",
				"Ads Conversion Tracking",
			),
		};
		const fill = (s) =>
			s.replace(/\{(adv|caseId|company|days|tag|url)\}/g, (_, k) => tokens[k]);
		const iconUrl = /^https?:\/\//i.test(tpl.icon)
			? tpl.icon
			: `${EMAIL_ICON_BASE}${tpl.icon}`;
		const bodyRows = tpl.body
			.map((p, i) => {
				const pad = i < tpl.body.length - 1 ? " padding-bottom: 18px;" : "";
				return `<tr><td align="left" style="${EMAIL_TEXT_STYLE}${pad}">${fill(p)}</td></tr>`;
			})
			.join("");
		const headerHTML = `<table border="0" cellpadding="0" cellspacing="0" role="presentation" width="100%"><tbody><tr><td align="left" height="150" style="font-size: 28px; line-height: 36px; ${EMAIL_FONT} padding: 30px 0px 30px 30px;" valign="middle" width="100%">${fill(tpl.title)}</td><td align="right" height="150" style="padding: 0 30px 0 10px;" valign="middle" width="130"><img alt="" border="0" src="${esc(iconUrl)}" style="display: block;min-width:100px;" width="100"></td></tr></tbody></table>`;
		const contentHTML = `<table border="0" cellpadding="0" cellspacing="0" role="presentation" width="100%"><tbody><tr><td align="center" style="padding: 0px 40px 30px 30px;" valign="top"><table border="0" cellpadding="0" cellspacing="0" role="presentation" width="100%"><tbody>${bodyRows}</tbody></table></td></tr></tbody></table>`;
		const footerHTML = tpl.footer
			? `<table border="0" cellpadding="0" cellspacing="0" role="presentation" width="100%"><tbody><tr><td align="left" style="padding: 10px 30px 30px; line-height: 22px; ${EMAIL_FONT}" valign="top">${fill(tpl.footer)}</td></tr></tbody></table>`
			: "";
		const afterFooterHTML = tpl.afterFooter
			? `<table border="0" cellpadding="0" cellspacing="0" role="presentation" width="100%"><tbody><tr><td align="left" style="padding: 0px 30px 20px; ${EMAIL_TEXT_STYLE}" valign="top">${fill(tpl.afterFooter)}</td></tr></tbody></table>`
			: "";
		return `<div id="email-body-content-top" style="width:100%"><div id="email-body-content-top-content" dir="auto">${headerHTML}${contentHTML}${signatureHTML}<p dir="auto"></p>${footerHTML}${afterFooterHTML}</div></div>`;
	};

	const getVisibleEmailBody = (root = document) =>
		$$(SEL.EMAIL_BODY, root).find(
			(n) =>
				isFabVisible(n) &&
				!isReadOnlyLogNode(n) &&
				(n.isContentEditable || Boolean(n.closest('[contenteditable="true"]'))),
		) || null;
	const getVisibleEmailEditor = (root = document) =>
		$$(SEL.EMAIL_EDITOR, root).find(
			(n) => isFabVisible(n) && !isReadOnlyLogNode(n) && n.isContentEditable,
		) ||
		(root !== document
			? $$('[contenteditable="true"]', root).find(
					(n) => isFabVisible(n) && !isReadOnlyLogNode(n) && n.isContentEditable,
				) || null
			: null);

	const createSubStatusEmail = async (templateKey, ctx) => {
		const tpl = EMAIL_TEMPLATES[templateKey];
		if (tornDown || !tpl) return false;
		const newCard = await clickFabAction(SEL.CREATE_EMAIL);
		if (tornDown) return false;
		const scope = newCard || document;
		await waitFor(
			() => getVisibleEmailBody(scope) || getVisibleEmailEditor(scope),
			5000,
		).catch(() => null);
		if (tornDown) return false;
		const targetBody =
			getVisibleEmailBody(scope) ||
			(scope !== document ? getVisibleEmailBody() : null);
		const editor = targetBody
			? null
			: getVisibleEmailEditor(scope) ||
				(scope !== document ? getVisibleEmailEditor() : null);
		if (!targetBody && !editor) return false;
		const innerHTML = buildEmailInnerHTML(tpl, {
			...ctx,
			signatureHTML: buildSignatureHTML(),
		});
		const fullHTML = wrapEmailBody(innerHTML);
		if (targetBody) {
			const isEditableRoot =
				targetBody.getAttribute("contenteditable") === "true" ||
				(targetBody.isContentEditable &&
					!targetBody.parentElement?.isContentEditable);
			if (isEditableRoot) {
				targetBody.style.cssText = EMAIL_BODY_WRAP_STYLE;
				targetBody.innerHTML = toSafeHTML(innerHTML);
				fire(targetBody, "beforeinput", "input", "change");
			} else {
				const editorRoot =
					targetBody.closest('[contenteditable="true"]') ||
					targetBody.parentElement;
				targetBody.outerHTML = toSafeHTML(fullHTML);
				fire(editorRoot || getVisibleEmailBody(), "beforeinput", "input", "change");
			}
			return true;
		}
		$$(SEL.EMAIL_BODY, editor).forEach((n) => n.remove());
		editor.insertAdjacentHTML("beforeend", toSafeHTML(fullHTML));
		fire(editor, "beforeinput", "input", "change");
		return true;
	};

	// === 8. Follow-up workflow ===
	const setFollowUpDate = async (daysOffset) => {
		const flupTrigger = visibleOr(SEL.FOLLOW_UP);
		if (!flupTrigger) throw new Error("Follow-up control not found");
		if (!(await clickWait(flupTrigger, 150))) return;
		if (daysOffset > 0) {
			const start = new Date();
			const targetDate = addBusinessDays(start, daysOffset);
			const diff = dayDiff(startOfDay(start), startOfDay(targetDate));
			const todayEl = await waitFor(() => visibleOr(SEL.TODAY));
			let dayEl = todayEl;
			for (let i = 0; i < diff && dayEl; i++)
				dayEl = dayEl.nextElementSibling;
			if (!dayEl) {
				const picker =
					todayEl.closest(".datepicker, .datepicker-picker, .datepicker-main") ||
					todayEl.closest(".datepicker-grid")?.parentElement?.parentElement;
				const nextBtn = picker
					? $(
						'.next-btn, .next-button, [aria-label*="next" i], button.next',
						picker,
					)
					: null;
				if (nextBtn) {
					if (!(await clickWait(nextBtn, 150))) return;
					const localMs = String(startOfDay(targetDate));
					const utcMs = String(
						Date.UTC(
							targetDate.getFullYear(),
							targetDate.getMonth(),
							targetDate.getDate(),
						),
					);
					const dayNum = String(targetDate.getDate());
					const grid = $(".datepicker-grid", picker) || $(".datepicker-grid");
					dayEl =
						$(`[data-date="${localMs}"], [data-date="${utcMs}"]`, grid || picker) ||
						(grid &&
							[...grid.children].find(
								(c) =>
									c.textContent.trim() === dayNum &&
									!c.classList.contains("prev") &&
									!c.classList.contains("next") &&
									!c.classList.contains("disabled"),
							)) ||
						null;
				}
			}
			if (!dayEl) throw new Error("Follow-up date not found");
			if (!(await clickWait(dayEl, 200))) return;
		} else {
			if (!(await clickWait(
				await waitFor(() => visibleOr('[data-thischoice="Finish"]')),
				200,
			))) return;
		}
		await clickWait(
			await waitFor(() => visibleOr("[data-type=follow_up_time]")),
			200,
		);
	};

	const openFullCaseLog = async () => {
		if (!(await clickWait(visibleOr('[aria-label="Case log"]'), 200))) return;
		const filterSel =
			'material-tab-panel [aria-haspopup="dialog"], [aria-label*="filter" i][aria-haspopup="dialog"]';
		const filterBtn =
			(await waitFor(() => visibleOr(filterSel), 800).catch(() => null)) ||
			visibleOr('[aria-haspopup="dialog"]');
		if (!(await clickWait(filterBtn, 200))) return;
		const checkAll = visibleOr('[debug-id="check-all-box"]');
		for (
			let i = 0;
			i < 2 &&
			checkAll &&
			checkAll.getAttribute("aria-checked") !== "true";
			i++
		)
			if (!(await clickWait(checkAll, 150))) return;
		if (!(await clickWait(visibleOr('[debug-id="apply-filter"]'), 300))) return;
		const expandBtn = visibleOr(
			'[aria-label="Expand all messages"]:not([aria-expanded="true"])',
		);
		if (expandBtn && !(await clickWait(expandBtn, 300))) return;
		if (tornDown) return;
		await waitFor(
			".speakeasy-agent-activity, .message-body-panel",
			1500,
		).catch(() => { });
	};

	const executeFollowUp = async (flupBtn) => {
		if (tornDown || flupBtn.dataset.busy) return;
		const rawDays = ($("#qm-flup-in")?.value ?? "").trim();
		if (!/^\d+$/.test(rawDays)) {
			G.loader?.warn?.("Enter follow-up days (0-9)", 2000);
			$("#qm-flup-in")?.focus();
			return;
		}
		const daysOffset = parseInt(rawDays, 10);
		flupBtn.dataset.busy = "1";
		clearTimeout(state.removeTimer);
		state.removeTimer = null;
		const loadTask = startLoader("Loading case details");
		let settled = false;
		const whilePrompting = async (fn) => {
			loadTask.pause();
			try {
				return await fn();
			} finally {
				if (!tornDown && flupBtn.dataset.busy) loadTask.resume();
			}
		};
		try {
			if (!visibleOr(SEL.APPT)) {
				visibleOr(SEL.IS_NEW)?.click();
				await waitFor(() => visibleOr(SEL.APPT), 8000);
			}
			if (tornDown) return;
			if (!visibleOr("._connectcase_info--outer"))
				visibleOr(SEL.RECRAWL)?.click();
			await sleep(250);
			if (tornDown) return;

			await clickWait(visibleOr('[aria-label="Overview"]'), 300);
			if (tornDown) return;
			const overviewLabels = visibleOrAll(".form-label");
			const overviewTasks = scrapeDomTasks(overviewLabels);
			const caseId = scrapeCaseId();
			const qplusPromise = fetchQPlusForCase(caseId).catch(() => ({ entry: null, needsGaugeVisit: false }));
			const advertiserName = scrapeAdvertiserName(overviewLabels);
			const companyName = scrapeCompanyName(overviewLabels);
			const websiteUrl = scrapeWebsiteUrl(overviewLabels);

			const apptEl = visibleOr(SEL.APPT);
			if (
				apptEl &&
				!/^\d{2}\/\d{2}\/\d{4}$/.test(apptEl.dataset.valchoice)
			) {
				await clickWait(apptEl, 150);
				if (tornDown) return;
				await clickWait(
					await waitFor(() => visibleOr(SEL.TODAY)),
					200,
				);
			}
			if (tornDown) return;

			const templateKey = STEP_OPTIONS[daysOffset]
				? await whilePrompting(() => promptCaseType(daysOffset))
				: null;
			if (tornDown || templateKey === CANCEL) return;
			loadTask.update("Updating follow-up date");
			await setFollowUpDate(templateKey === "WAITING_INPUT" ? 3 : daysOffset);
			if (tornDown) return;

			loadTask.update("Loading case log");
			await openFullCaseLog();
			if (tornDown) return;

			const seIds = scrapeSpeakeasyIds();
			const verifiedTags = scrapeVerifiedTags();
			const snipTab = visibleOr(SEL.REFRESH_SNIPS);
			if (snipTab) {
				loadTask.update("Refreshing screenshots");
				await clickWait(snipTab, 2000);
			}
			if (tornDown) return;
			const shots = scrapeScreenshots();
			const screenshots = shots.length
				? await whilePrompting(async () =>
						(await askAddScreenshots(shots.length))
							? await pickScreenshots(shots)
							: [],
					)
				: [];
			if (tornDown) return;

			loadTask.update("Checking Q+ entry");
			const qplusTimeout = sleep(2500);
			const qplusRes = await Promise.race([
				qplusPromise,
				qplusTimeout.then(() => ({ entry: null, needsGaugeVisit: false })),
			]).finally(() => qplusTimeout.cancel?.());
			if (tornDown) return;
			let qplusEntry = qplusRes?.entry || null;
			if (!qplusEntry && caseId) {
				const domMatches = new Map();
				collectDomQPlus(caseId, domMatches);
				qplusEntry = [...domMatches.values()][0] || null;
			}
			if (!qplusEntry && qplusRes?.needsGaugeVisit) {
				qplusEntry = await whilePrompting(() =>
					promptGaugeVisit(() =>
						fetchQPlusForCase(caseId, { forceLive: true }).catch(() => ({ entry: null, needsGaugeVisit: true })),
					),
				);
			}
			if (tornDown) return;
			const finalDomTasks = overviewTasks || scrapeDomTasks();
			const is5Days = isAppt5DaysBefore();
			const resolvedCfg = resolveTemplate(templateKey, finalDomTasks, is5Days);
			const finalTaskVal = finalDomTasks || resolvedCfg?.taskTypes || "NA";
			const emailTagName = tagsForTasks(finalTaskVal);
			const expectEmail = Boolean(EMAIL_TEMPLATES[templateKey]);
			let emailCreated = !expectEmail;
			if (expectEmail) {
				loadTask.update("Creating follow-up email");
				try {
					emailCreated = await createSubStatusEmail(templateKey, {
						caseId: caseId || scrapeCaseId(),
						advertiserName,
						companyName,
						websiteUrl,
						daysOffset,
						tagName: emailTagName,
					});
					if (emailCreated) await sleep(600);
				} catch (err) {
					console.error("CaseConnect: createSubStatusEmail failed", err);
				}
			}
			if (tornDown) return;
			loadTask.update("Inserting case note");
			const html = buildNoteTemplateHTML(templateKey, {
				verifiedTags,
				domTasks: finalDomTasks,
				seIds,
				screenshots,
				qplusEntry,
				is5Days,
				cfg: resolvedCfg,
				taskVal: finalTaskVal,
			});
			const noteInserted = await insertNote(html, true, true);
			if (tornDown) return;
			settled = true;
			if (!noteInserted) loadTask.warn("Case note not inserted", 2500);
			else if (!emailCreated) loadTask.warn("Note ready, email failed", 2500);
			else loadTask.done("Follow-up ready", 900);
		} catch (err) {
			if (!tornDown) {
				console.error("Follow up script failed", err);
				settled = true;
				loadTask.warn("Follow-up failed", 2500);
			}
		} finally {
			if (!settled) loadTask.stop();
			delete flupBtn.dataset.busy;
		}
	};

	// === 9. Panel + init ===
	const buildPanel = () => {
		$("#qm-panel")?.remove();
		$("#qm-styles")?.remove();
		el("style", {
			id: "qm-styles",
			parent: document.head || document.documentElement,
			text: PANEL_CSS,
		});
		const panel = el("div", { id: "qm-panel", parent: document.body });

		const autoBtn = el("button", {
			type: "button",
			title: "Auto Click",
			className: "qm-btn",
			parent: panel,
			onClick: () => setAuto(!state.clickerInterval),
		});
		const flupItemBtn = el("button", {
			type: "button",
			html: '<img src="https://cdn-icons-png.flaticon.com/512/1069/1069138.png" alt="" style="width:20px;height:20px;filter:brightness(0.2);"><span id="flup-badge" class="qm-badge">+</span>',
			title: "Click Follow-up Item",
			className: "qm-btn",
			style: "background-color:#A5D8FF;",
			parent: panel,
			onClick: async () => {
				if (tornDown) return;
				const task = startLoader("Opening follow-up list");
				$('[debug-id="dock-item-home"]')?.click();
				try {
					const item = await waitFor(SEL.FLUP_LIST_ITEM);
					if (tornDown) {
						task.stop();
						return;
					}
					item.click();
					task.stop();
				} catch {
					if (tornDown) task.stop();
					else task.warn("Follow-up item not found", 2000);
				}
			},
		});
		flupItemBtn.setAttribute("aria-label", "Click Follow-up Item");
		const flupWrap = el("div", { id: "qm-flup-wrap", parent: panel });
		const flupBtn = el("button", {
			id: "qm-flup-btn",
			type: "button",
			text: "fl up:",
			title: "Set Follow-up",
			className: "qm-btn",
			style: "background-color:#99E9F2;color:#0C5460;padding-right:44px;",
			parent: flupWrap,
			onClick: () => executeFollowUp(flupBtn),
		});
		const flupIn = el("input", {
			id: "qm-flup-in",
			type: "text",
			inputMode: "numeric",
			value: "3",
			parent: flupWrap,
			onmousedown: (e) => e.stopPropagation(),
			onClick: (e) => {
				e.stopPropagation();
				e.target.select();
				showFlupDd(true);
			},
			onfocus: (e) => e.target.select(),
			onkeydown: (e) => {
				if (e.key === "Escape") showFlupDd(false);
				else if (e.key === "Enter") {
					e.preventDefault();
					showFlupDd(false);
					executeFollowUp(flupBtn);
				} else if (!e.ctrlKey && !e.metaKey && !e.altKey && /^[0-9]$/.test(e.key)) {
					e.preventDefault();
					e.target.value = e.key;
					showFlupDd(false);
				}
			},
			oninput: (e) => {
				const d = e.target.value.replace(/\D/g, "");
				e.target.value = d ? d.slice(-1) : "";
			},
		});
		flupIn.setAttribute("aria-label", "Follow-up days");
		const flupDd = el("div", { id: "qm-flup-dd", parent: flupWrap });
		const showFlupDd = (on) => {
			if (on)
				for (const o of $$(".qm-flup-opt", flupDd))
					o.toggleAttribute("data-active", o.textContent === flupIn.value);
			flupDd.style.display = on ? "flex" : "none";
		};
		for (const d of [0, 1, 3, 7])
			el("button", {
				type: "button",
				text: String(d),
				className: "qm-flup-opt",
				parent: flupDd,
				onClick: () => {
					flupIn.value = String(d);
					showFlupDd(false);
				},
			});
		const onFlupOutside = (e) => {
			if (!flupIn.contains(e.target) && !flupDd.contains(e.target))
				showFlupDd(false);
		};
		document.addEventListener("mousedown", onFlupOutside, true);
		cleanups.push(() => document.removeEventListener("mousedown", onFlupOutside, true));

		let autoBusy = false;
		const autoInsertTick = async () => {
			if (tornDown || autoBusy || flupBtn.dataset.busy) return;
			const visibleNote = getVisibleCaseNote();
			if (visibleNote && $(SEL.NOTE_ROOT, visibleNote)) return;
			if (!visibleNote && !$$(SEL.WRITE_CARD_FAB).some(isFabVisible)) return;
			autoBusy = true;
			try {
				const ok = await insertNote(
					() => buildNoteTemplateHTML(null, { seIds: "NA", domTasks: "" }),
					false,
					false,
					() => !flupBtn.dataset.busy && Boolean(state.clickerInterval),
				);
				if (!ok || tornDown || !state.clickerInterval || flupBtn.dataset.busy) return;
				clearTimeout(state.removeTimer);
				state.removeTimer = setTimeout(() => {
					state.removeTimer = null;
					if (tornDown || flupBtn.dataset.busy || !state.clickerInterval) return;
					$(
						".cdtx__uioncall_control-remove",
						getVisibleCaseNote() || document,
					)?.click();
				}, AUTO_REMOVE_MS);
			} finally {
				autoBusy = false;
			}
		};
		const setAuto = (on) => {
			clearInterval(state.clickerInterval);
			clearTimeout(state.removeTimer);
			state.removeTimer = null;
			state.clickerInterval = on
				? setInterval(autoInsertTick, AUTO_INSERT_MS)
				: null;
			autoBtn.textContent = on ? "on" : "off";
			autoBtn.style.backgroundColor = on ? "#B2F2BB" : "#FFA8A8";
			autoBtn.style.color = on ? "#1E5E2A" : "#6A1A1A";
		};

		waitFor(SEL.FLUP_LIST_ITEM)
			.then((item) => {
				if (tornDown || !panel.isConnected) return;
				const badge = $("#flup-badge", panel);
				const update = () =>
				(badge.style.display =
					item.dataset.attr && item.dataset.attr !== "0"
						? "block"
						: "none");
				const observer = new MutationObserver(update);
				observer.observe(item, {
					attributes: true,
					attributeFilter: ["data-attr"],
				});
				cleanups.push(() => observer.disconnect());
				update();
			})
			.catch(() => { });

		const syncOwnerUI = () => {
			const isOwner = getLdap() === OWNER_LDAP;
			for (const b of [autoBtn, flupItemBtn])
				b.style.display = isOwner ? "" : "none";
			setAuto(isOwner);
		};
		syncOwnerUI();
		if (!getLdap())
			waitFor(getLdap)
				.then(() => !tornDown && panel.isConnected && syncOwnerUI())
				.catch(() => { });

		return panel;
	};

	const init = () => {
		window.__TDCX_FEATURE__ = "CaseConnect";
		const panel = buildPanel();
		const listeners = [
			["pointerdown", stripDelBtnsOnSubmit],
			["click", onDocClick],
		];
		for (const [type, fn] of listeners)
			window.addEventListener(type, fn, true);
		cleanups.push(() => {
			clearInterval(state.clickerInterval);
			state.clickerInterval = null;
			clearTimeout(state.removeTimer);
			state.removeTimer = null;
			for (const [type, fn] of listeners)
				window.removeEventListener(type, fn, true);
			state.closeTaskPop?.(true);
			state.closeModal?.();
			panel.remove();
			$("#qm-styles")?.remove();
		});
	};

	const safeInit = () => {
		if (tornDown) return;
		try {
			init();
		} catch (e) {
			console.error("CaseConnect: init failed", e);
			if (!tornDown) G.loader?.warn?.("CaseConnect error");
		}
	};

	if (document.readyState === "loading") {
		const readyTask = startLoader("Loading CaseConnect");
		const onReady = () => {
			readyTask.stop();
			safeInit();
		};
		document.addEventListener("DOMContentLoaded", onReady, { once: true });
		cleanups.push(() => {
			readyTask.stop();
			document.removeEventListener("DOMContentLoaded", onReady);
		});
	} else {
		safeInit();
	}
})();
