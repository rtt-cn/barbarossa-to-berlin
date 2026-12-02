"use strict"

const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const vm = require("node:vm")
const { parseHTML } = require("linkedom")
const Engine = require("../modules/engine.js")
const rules = require("../rules.js")

function loadFrontend({ storage = new Map(), params = null } = {}) {
	const { window } = parseHTML(fs.readFileSync("play.html", "utf8"))
	Object.defineProperty(window, "localStorage", {
		value: {
			getItem: (key) => storage.get(key) ?? null,
			setItem: (key, value) => storage.set(key, String(value)),
		},
		configurable: true,
	})
	if (params) window.params = params
	window.BTB_DATA = Engine.data
	window.view = {}
	window.send_action = () => {}
	window.action_button = () => {}
	window.confirm_action_button = () => {}
	const queries = []
	window.send_query = (query) => queries.push(query)
	window.innerWidth = 1200
	window.innerHeight = 800
	window.HTMLElement.prototype.scrollIntoView = function scrollIntoView() {
		this.dataset.scrolledIntoView = "true"
	}
	const context = vm.createContext(window)
	vm.runInContext(fs.readFileSync("modules/core/i18n_catalog.js", "utf8"), context)
	vm.runInContext(fs.readFileSync("modules/core/i18n.js", "utf8"), context)
	vm.runInContext(fs.readFileSync("play.js", "utf8"), context)
	return { context, queries, storage, window }
}

test("card art language switches locally and persists per game", () => {
	const storage = new Map()
	const params = { title_id: "btb", game_id: 42 }
	const { context, window } = loadFrontend({ storage, params })
	const document = window.document
	const card = Engine.data.cards.find((entry) => entry?.name && entry.name_zh && entry.name !== entry.name_zh)
	window.on_init("Campaign", { ui_locale: "zh-CN", card_language: "CN" })
	assert.equal(document.getElementById("card_lang_cn").className, "checked")
	assert.equal(document.getElementById("card_lang_en").className, "unchecked")

	window.view = { actions: {}, hand: [card.id], combat_cards: {} }
	vm.runInContext("rebuildInteractionCache(); updateCards()", context)
	vm.runInContext(`showCardQuery("Cards", [{ title: "Cards", cards: [${card.id}] }, { title: "Hidden", count: 1, hidden: true, side: "axis" }])`, context)
	document.getElementById("log").append(window.on_log(`c${card.id}`, 1))
	window.on_focus_card_tip(card.id)

	window.set_card_lang("en")
	assert.equal(storage.get("btb/card_lang/42"), "en")
	assert.equal(document.body.classList.contains("lang-en"), true)
	assert.equal(document.body.classList.contains("lang-cn"), false)
	assert.equal(document.getElementById("card_lang_cn").className, "unchecked")
	assert.equal(document.getElementById("card_lang_en").className, "checked")
	assert.match(document.querySelector("#cards .card").style.backgroundImage, /cards\.EN/)
	assert.match(document.querySelector(".query-card[data-card-id]").style.backgroundImage, /cards\.EN/)
	assert.match(document.querySelector(".card-back").style.backgroundImage, /cards\.EN\/card_axis_back/)
	assert.match(document.getElementById("tooltip").style.backgroundImage, /cards\.EN/)
	assert.equal(document.querySelector(".cardtip").textContent, card.name)
	const reinforcementCard = Engine.data.cards[2]
	assert.match(document.querySelector('.reinforcement_card_hotspot[data-card-id="2"]').title, new RegExp(reinforcementCard.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")))

	const sameGame = loadFrontend({ storage, params }).window
	sameGame.on_init("Campaign", { ui_locale: "zh-CN", card_language: "CN" })
	assert.equal(sameGame.document.getElementById("card_lang_en").className, "checked")
	const otherGame = loadFrontend({ storage, params: { ...params, game_id: 43 } }).window
	otherGame.on_init("Campaign", { ui_locale: "zh-CN", card_language: "CN" })
	assert.equal(otherGame.document.getElementById("card_lang_cn").className, "checked")
})

test("supply buttons show split map projections and toggle the overlay off", () => {
	const { context, window } = loadFrontend()
	const game = rules.setup(20260730, "Campaign", {})
	const alliedSupply = rules.query(game, "Observer", "allied_supply")

	window.on_reply("allied_supply", alliedSupply)
	assert.equal(window.document.getElementById("supply_allied").className, "checked")
	const westernFull = Number(Object.entries(alliedSupply.spaces.western).find(([, status]) => status === "full")[0])
	const sovietFull = Number(Object.entries(alliedSupply.spaces.soviet).find(([, status]) => status === "full")[0])
	assert.equal(vm.runInContext(`spaceElements[${westernFull}].classList.contains("supply-western-full")`, context), true)
	assert.equal(vm.runInContext(`spaceElements[${sovietFull}].classList.contains("supply-soviet-full")`, context), true)

	window.toggleSupplyOverlay("allied_supply")
	assert.equal(window.document.getElementById("supply_allied").className, "unchecked")
	assert.equal(window.document.querySelectorAll(".space.supply-overlay").length, 0)

	const axisSupply = rules.query(game, "Observer", "axis_supply")
	window.on_reply("axis_supply", axisSupply)
	const axisFull = Number(Object.entries(axisSupply.spaces.axis).find(([, status]) => status === "full")[0])
	assert.equal(window.document.getElementById("supply_axis").className, "checked")
	assert.equal(vm.runInContext(`spaceElements[${axisFull}].classList.contains("supply-axis-full")`, context), true)
})

test("log headings preserve their first visible character", () => {
	const { window } = loadFrontend()
	const cases = [
		[".h1回合", "h1", "回合"],
		[".h2消耗阶段", "h2", "消耗阶段"],
		[".h3补员阶段", "h3", "补员阶段"],
		[".h3ap盟军行动", "h3 ap", "盟军行动"],
		[".h3cp轴心国行动", "h3 cp", "轴心国行动"],
	]
	for (const [source, className, title] of cases) {
		const heading = window.on_log(source, 0)
		assert.equal(heading.className, className)
		assert.equal(heading.textContent, title)
	}
})

test("PUG-style combat details retain interactive dice, card, unit, and space references", () => {
	const { window } = loadFrontend()
	const card = Engine.data.cards.find((entry) => entry?.id === 56)
	const piece = Engine.data.pieces.find((entry) => entry?.size === "lcu")
	const space = Engine.data.spaces.find((entry) => entry?.kind === "land")
	const modifier = window.on_log(`>> 掷骰修正：+1 事件c${card.id}`, 0)
	const fire = window.on_log(`> B3 + 1 = 4 × 5→4列 = 2`, 1)
	const retreat = window.on_log(`>> P${piece.id}：s${space.id} → s${space.id}`, 2)

	assert.equal(modifier.className, "i detail align")
	assert.equal(modifier.querySelector(".cardtip").textContent, card.name_zh)
	assert.equal(fire.querySelector(".die.cp.d3").getAttribute("aria-label"), "掷骰 3")
	assert.equal(retreat.querySelectorAll(".piecetip").length, 1)
	assert.equal(retreat.querySelectorAll(".spacetip").length, 2)
})

test("log card references preview on hover without opening a panel and only locate visible cards", () => {
	const { context, window } = loadFrontend()
	const cards = Engine.data.cards.filter(Boolean).slice(0, 4)
	const log = window.on_log(`恩尼格玛：本行动中轴心国公开手牌：${cards.map((card) => `c${card.id}`).join("、")}。`, 0)
	const tips = [...log.querySelectorAll(".cardtip")]
	const panel = window.document.getElementById("card_list_panel")

	assert.equal(tips.length, 4)
	window.on_focus_card_tip(cards[0].id)
	assert.equal(window.document.getElementById("tooltip").hidden, false)
	assert.match(window.document.getElementById("tooltip").style.backgroundImage, new RegExp(`card_${cards[0].side}_${String(cards[0].num).padStart(2, "0")}\\.webp`))
	window.on_blur_card_tip()
	assert.equal(window.document.getElementById("tooltip").hidden, true)

	window.on_click_card_tip(cards[0].id)
	assert.equal(panel.hidden, true)

	window.view = { hand: [cards[0].id], actions: {}, combat_cards: {} }
	vm.runInContext("rebuildInteractionCache(); updateCards()", context)
	const visible = window.document.querySelector(`#cards .card[data-card-id="${cards[0].id}"]`)
	visible.getClientRects = () => [{}]
	window.on_click_card_tip(cards[0].id)
	assert.equal(visible.dataset.scrolledIntoView, "true")
	assert.equal(panel.hidden, true)
})

test("attrition uses a dedicated action label and hand borders highlight events only", () => {
	const { context, window } = loadFrontend()
	const labels = new Map()
	window.action_button = (verb, label) => labels.set(verb, label)
	window.view = { state: "axis_attrition", actions: { apply_attrition: 1 } }
	vm.runInContext("renderActionButtons()", context)
	assert.equal(labels.get("apply_attrition"), "结算损耗")

	const [opsOnly, eventPlayable] = Engine.data.cards
		.filter(Boolean)
		.slice(0, 2)
		.map((card) => card.id)
	window.view = {
		hand: [opsOnly, eventPlayable],
		actions: {
			play_ops: [opsOnly, eventPlayable],
			play_event: [eventPlayable],
		},
		combat_cards: {},
	}
	vm.runInContext("rebuildInteractionCache(); updateCards()", context)
	const opsCard = window.document.querySelector(`.card[data-card-id="${opsOnly}"]`)
	const eventCard = window.document.querySelector(`.card[data-card-id="${eventPlayable}"]`)
	assert.equal(opsCard.classList.contains("enabled"), true)
	assert.equal(opsCard.classList.contains("highlight"), false)
	assert.equal(eventCard.classList.contains("highlight"), true)
})

test("unfinished OPS, SR, and replacement actions use localized confirmation buttons", () => {
	const { context, window } = loadFrontend()
	const confirmations = new Map()
	window.confirm_action_button = (verb, label, message) => confirmations.set(verb, { label, message })
	window.view = { actions: {} }
	vm.runInContext("renderActionButtons()", context)

	assert.deepEqual(confirmations.get("confirm_done_ops"), {
		label: "完成",
		message: "仍有 OPS 未使用！\n确定结束行动吗？",
	})
	assert.deepEqual(confirmations.get("confirm_done_sr"), {
		label: "完成",
		message: "仍有 SR 未使用！\n确定结束行动吗？",
	})
	assert.deepEqual(confirmations.get("confirm_done_rp"), {
		label: "结束补员",
		message: "仍有补员点未使用！\n确定结束补员吗？",
	})
	for (const [verb, label] of Object.entries({ confirm_done_activation: "结束激活", confirm_done_move: "结束移动", confirm_done_move_space: "原地不动", confirm_done_combat: "结束进攻", confirm_continue_cc: "完成" })) {
		assert.equal(confirmations.get(verb).label, label)
		assert.match(confirmations.get(verb).message, /确定/)
	}
})

test("legal hand and retained combat cards highlight, send card actions, and clear while waiting", () => {
	const { context, window } = loadFrontend()
	const sent = []
	window.send_action = (...args) => sent.push(args)
	window.view = { state: "combat_attacker_cc", hand: [17, 18], combat_cards: { allied: [20] }, actions: { card: [17, 20], confirm_continue_cc: 1 } }
	vm.runInContext("rebuildInteractionCache(); updateCards(); updateCombatCards()", context)
	for (const [cardId, highlighted] of [
		[17, true],
		[18, false],
		[20, true],
	]) {
		const card = window.document.querySelector(`.card[data-card-id="${cardId}"]`)
		assert.equal(card.classList.contains("highlight"), highlighted)
		if (highlighted) card.dispatchEvent(new window.Event("click"))
	}
	assert.deepEqual(sent, [
		["card", 17],
		["card", 20],
	])
	window.view.actions = undefined
	vm.runInContext("rebuildInteractionCache(); updateCards(); updateCombatCards()", context)
	assert.equal(window.document.querySelectorAll(".card.highlight").length, 0)
})

test("both replacement roles render a server-authorized exit before and after spending all RP", () => {
	const { context, window } = loadFrontend()
	const buttons = new Map()
	window.action_button = window.confirm_action_button = (verb, label) => {
		if (window.view.actions?.[verb] === 1) buttons.set(verb, label)
	}
	for (const [role, side, nation, bucket] of [
		["Allied", "allied", "su", "su"],
		["Axis", "axis", "ge", "ge"],
	]) {
		let game = rules.setup(87, "Campaign", {})
		const pieceId = Engine.data.pieces.find((piece) => piece?.nation === nation && piece.size === "scu").id
		game.active = role
		game.state = `${side}_replacements`
		game.phase = "replacement"
		game.pieces[pieceId] = `reserve:${side}`
		game.reduced.push(pieceId)
		game.rp[bucket] = 1
		window.view = rules.view(game, role)
		buttons.clear()
		vm.runInContext("renderActionButtons()", context)
		assert.equal(buttons.get("confirm_done_rp"), "结束补员")
		assert.equal(buttons.has("done"), false)
		game = rules.action(game, role, "confirm_done_rp")
		assert.equal(game.rp[bucket], 0)
		assert.ok(game.reduced.includes(pieceId))
		assert.notEqual(game.state, `${side}_replacements`)

		game.active = role
		game.state = `${side}_replacements`
		window.view = rules.view(game, role)
		buttons.clear()
		vm.runInContext("renderActionButtons()", context)
		assert.equal(buttons.get("done"), "结束补员")
		assert.equal(buttons.has("confirm_done_rp"), false)
	}
})

test("deck counters query side card overviews without exposing hidden card faces", () => {
	const { context, queries, window } = loadFrontend()
	const document = window.document
	window.view = {
		hand_count: { allied: 7, axis: null },
		deck_count: { allied: 18, axis: null },
	}
	vm.runInContext("updateInfo()", context)

	const alliedButton = document.getElementById("allied_deck_size")
	const axisButton = document.getElementById("axis_deck_size")
	assert.equal(alliedButton.tagName, "BUTTON")
	assert.equal(axisButton.tagName, "BUTTON")
	assert.equal(alliedButton.getAttribute("aria-controls"), "card_list_panel")
	assert.match(alliedButton.getAttribute("aria-label"), /盟军/)
	assert.match(axisButton.getAttribute("aria-label"), /轴心国/)
	assert.match(alliedButton.textContent, /18/)
	assert.match(axisButton.textContent, /\?/)
	assert.match(document.getElementById("axis_hand").textContent, /\?/)
	vm.runInContext(alliedButton.getAttribute("onclick"), context)
	assert.deepEqual(queries, ["allied_cards"])

	const alliedCards = Engine.data.cards.filter((card) => card?.side === "allied").slice(0, 3)
	window.on_reply("allied_cards", {
		side: "allied",
		removed: { count: 1, cards: [alliedCards[0].id] },
	})
	const panel = document.getElementById("card_list_panel")
	let sections = [...document.querySelectorAll("#card_list_body section")]
	assert.equal(panel.hidden, false)
	assert.match(document.getElementById("card_list_title").textContent, /盟军/)
	assert.equal(sections.length, 1)
	assert.match(sections[0].querySelector("h3").textContent, /移出游戏/)
	assert.equal(sections[0].querySelectorAll(".card:not(.card-back)").length, 1)
	assert.equal(document.querySelectorAll("#card_list_body .card-back").length, 0)

	window.on_reply("allied_cards", {
		side: "allied",
		discard: { count: 1, cards: [alliedCards[0].id] },
		removed: { count: 0, cards: [] },
		hand_or_deck: { count: 2, cards: [alliedCards[1].id, alliedCards[2].id] },
	})
	sections = [...document.querySelectorAll("#card_list_body section")]
	assert.equal(sections.length, 3)
	assert.equal(document.querySelectorAll("#card_list_body .card-back").length, 0)
	assert.equal(sections[0].querySelectorAll(".card").length, 1)
	assert.match(sections[1].querySelector(".card-query-empty").textContent, /无卡牌/)
	assert.equal(sections[2].querySelectorAll(".card").length, 2)
	vm.runInContext(axisButton.getAttribute("onclick"), context)
	assert.deepEqual(queries, ["allied_cards", "axis_cards"])
	window.hideCardQuery()
	assert.equal(panel.hidden, true)
})

test("an open card query survives live updates and ignores replies after it is closed or replaced", () => {
	const { queries, window } = loadFrontend()
	const game = rules.setup(20260829, "Campaign", {})
	window.view = rules.view(game, "Observer")
	const panel = window.document.getElementById("card_list_panel")
	const removed = rules.query(game, "Observer", "removed")

	window.requestCardQuery("removed")
	window.on_reply("removed", removed)
	assert.equal(panel.hidden, false)
	assert.match(window.document.getElementById("card_list_title").textContent, /移出游戏/)

	window.on_update()
	assert.equal(panel.hidden, false)
	assert.deepEqual(queries, ["removed", "removed"])

	window.requestCardQuery("allied_cards")
	window.on_reply("allied_cards", rules.query(game, "Observer", "allied_cards"))
	assert.match(window.document.getElementById("card_list_title").textContent, /盟军/)
	window.on_reply("removed", removed)
	assert.match(window.document.getElementById("card_list_title").textContent, /盟军/)

	window.hideCardQuery()
	window.on_reply("allied_cards", rules.query(game, "Observer", "allied_cards"))
	window.on_update()
	assert.equal(panel.hidden, true)
	assert.deepEqual(queries, ["removed", "removed", "allied_cards"])
})

test("card query panel is draggable within the viewport and keeps its position across every pile query", () => {
	const { window } = loadFrontend()
	const document = window.document
	const panel = document.getElementById("card_list_panel")
	const handle = panel.querySelector(".card-list-panel-head")
	const close = handle.querySelector("button")
	const game = rules.setup(20260829, "Campaign", {})
	window.view = rules.view(game, "Observer")
	let left = 468
	let top = 56
	panel.getBoundingClientRect = () => ({ left, top, width: 720, height: 500 })
	const dispatchPointer = (target, type, clientX, clientY, pointerId = 1) => {
		const event = new window.Event(type, { bubbles: true, cancelable: true })
		Object.defineProperties(event, {
			button: { value: 0 },
			clientX: { value: clientX },
			clientY: { value: clientY },
			pointerId: { value: pointerId },
		})
		target.dispatchEvent(event)
		left = Number.parseFloat(panel.style.left) || left
		top = Number.parseFloat(panel.style.top) || top
	}

	window.requestCardQuery("removed")
	window.on_reply("removed", rules.query(game, "Observer", "removed"))
	dispatchPointer(handle, "pointerdown", 500, 70)
	dispatchPointer(window, "pointermove", 300, 220)
	dispatchPointer(window, "pointerup", 300, 220)
	assert.equal(panel.style.left, "268px")
	assert.equal(panel.style.top, "206px")
	assert.equal(panel.style.right, "auto")

	for (const query of ["discard", "allied_cards", "axis_cards", "removed"]) {
		window.requestCardQuery(query)
		window.on_reply(query, rules.query(game, "Observer", query))
		assert.equal(panel.style.left, "268px")
		assert.equal(panel.style.top, "206px")
	}

	window.on_update()
	assert.equal(panel.style.left, "268px")
	assert.equal(panel.style.top, "206px")
	window.hideCardQuery()
	window.requestCardQuery("removed")
	window.on_reply("removed", rules.query(game, "Observer", "removed"))
	assert.equal(panel.style.left, "268px")
	assert.equal(panel.style.top, "206px")

	dispatchPointer(close, "pointerdown", 0, 0, 2)
	dispatchPointer(window, "pointermove", 600, 600, 2)
	assert.equal(panel.style.left, "268px")
	assert.equal(panel.style.top, "206px")

	dispatchPointer(handle, "pointerdown", 300, 220, 3)
	dispatchPointer(window, "pointermove", 5000, 5000, 3)
	dispatchPointer(window, "pointerup", 5000, 5000, 3)
	assert.equal(panel.style.left, "472px")
	assert.equal(panel.style.top, "292px")
})

test("reinforcement display uses the published BTB board with accessible card hotspots", () => {
	const { window } = loadFrontend()
	const document = window.document
	const board = document.getElementById("reinforcement_board")
	assert.ok(board)
	assert.equal(board.style.width, "1320px")
	assert.equal(board.style.height, "1020px")
	assert.match(board.getAttribute("aria-label"), /增援表/)
	assert.equal(document.querySelectorAll(".reinforcement_block, .rule_box_board, .reinforcement_catalog").length, 0)
	for (const spec of Engine.data.reinforcement_catalog) {
		const hotspot = document.querySelector(`.reinforcement_card_hotspot[data-card-id="${spec.card_id}"]`)
		assert.ok(hotspot, `missing hotspot for card ${spec.card_id}`)
		assert.ok(hotspot.getAttribute("aria-label"))
	}
})

test("Campaign opening fills every authored reinforcement-board unit slot", () => {
	const { context, window } = loadFrontend()
	const game = rules.setup(20240725, "Campaign", {})
	window.view = rules.view(game, "Axis")
	vm.runInContext("rebuildInteractionCache(); updateOffMapBoards(); updatePieces()", context)
	const board = window.document.getElementById("reinforcement_board")
	const counters = [...board.querySelectorAll(".piece")].filter((element) => !element.hidden)
	assert.equal(counters.length, Engine.data.reinforcement_board.slots.length)
	for (const slot of Engine.data.reinforcement_board.slots) {
		const counter = board.querySelector(`.piece[title^="#${slot.piece_id} "]`)
		assert.ok(counter, `piece ${slot.piece_id} is missing from its opening reinforcement slot`)
		assert.equal(counter.hidden, false)
	}
})

test("published reinforcement slots keep stable counter nodes as units enter play", () => {
	const { context, window } = loadFrontend()
	const document = window.document
	const spec = Engine.data.reinforcement_catalog.find((entry) => entry.units.length)
	const pieceId = spec.units[0].piece_id
	const hotspot = document.querySelector(`.reinforcement_card_hotspot[data-card-id="${spec.card_id}"]`)

	const pieces = Array(Engine.data.pieces.length).fill("available")
	window.view = {
		actions: { play_event: [spec.card_id] },
		pieces,
		reduced: [],
		turn: 6,
		neutrals: {},
		eliminated_theater: {},
		off_map_units: [],
	}
	vm.runInContext("rebuildInteractionCache(); updateOffMapBoards(); updatePieces()", context)
	const counter = document.querySelector(`.piece[title^="#${pieceId} "]`)

	assert.ok(counter)
	assert.equal(counter.parentElement.id, "reinforcement_board")
	assert.equal(hotspot.classList.contains("legal"), true)
	pieces[pieceId] = Engine.data.spaces.find((space) => space?.kind === "land").id
	vm.runInContext("updatePieces()", context)
	assert.equal(counter.parentElement.id, "piece-overlay")
	assert.equal(document.querySelector(`.reinforcement_card_hotspot[data-card-id="${spec.card_id}"]`), hotspot)
})

test("printed reduced-strength reinforcements use their reduced counter face before entry", () => {
	const { context, window } = loadFrontend()
	const document = window.document
	const spec = Engine.data.reinforcement_catalog.find((entry) => entry.units.some((unit) => unit.reduced))
	const unit = spec.units.find((entry) => entry.reduced)
	const piece = Engine.data.pieces[unit.piece_id]
	window.view = {
		actions: {},
		pieces: Array(Engine.data.pieces.length).fill("available"),
		reduced: [],
		neutrals: {},
		off_map_units: [],
	}
	vm.runInContext("rebuildInteractionCache(); updatePieces()", context)
	const counter = document.querySelector(`.piece[title^="#${unit.piece_id} "]`)
	assert.equal(counter.parentElement.id, "reinforcement_board")
	assert.match(counter.style.backgroundImage, new RegExp(encodeURIComponent(piece.image_reduced).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")))
})

test("delayed counters render directly on the printed Turn Record", () => {
	const { context, window } = loadFrontend()
	const document = window.document
	const delayed = Engine.data.pieces.filter((entry) => entry?.size === "lcu").slice(0, 2)
	const pieces = Array(Engine.data.pieces.length).fill("available")
	for (const piece of delayed) pieces[piece.id] = "turn_track:7"

	window.view = {
		actions: {},
		pieces,
		reduced: [],
		turn: 4,
		neutrals: {},
		eliminated_theater: {},
		off_map_units: [],
	}
	vm.runInContext("rebuildInteractionCache(); updatePieces()", context)
	for (const piece of delayed) {
		const counter = document.querySelector(`.piece[title^="#${piece.id} "]`)
		assert.equal(counter.parentElement.id, "piece-overlay")
		assert.ok(Number.parseInt(counter.style.left, 10) > 2900)
		assert.ok(Number.parseInt(counter.style.top, 10) > 1100)
	}
})

test("an over-capacity off-map pool expands on demand without replacing counter nodes", () => {
	const { context, window } = loadFrontend()
	const document = window.document
	const axisPieces = Engine.data.pieces.filter((piece) => piece?.side === "axis").slice(0, 30)
	const pieces = Array(Engine.data.pieces.length).fill("removed")
	for (const piece of axisPieces) pieces[piece.id] = "reserve:europe"
	window.view = {
		actions: {},
		pieces,
		reduced: [],
		neutrals: {},
		off_map_units: [],
	}
	vm.runInContext("rebuildInteractionCache(); updatePieces()", context)
	const counters = [...document.querySelectorAll('.piece[data-off-map-key="axis_reserve"]')]
	assert.equal(counters.length, axisPieces.length)
	const firstCounter = counters[0]
	firstCounter.dispatchEvent(new window.Event("click"))
	assert.equal(document.getElementById("focus-box").style.display, "block")
	assert.equal(new Set(counters.map((counter) => `${counter.style.left}:${counter.style.top}`)).size, counters.length)
	assert.equal(document.querySelector(`.piece[title^="#${axisPieces[0].id} "]`), firstCounter)
})

test("a legal counter in a normal off-map pool sends its piece action immediately", () => {
	const { context, window } = loadFrontend()
	const sent = []
	window.send_action = (...args) => sent.push(args)
	const target = Engine.data.pieces.find((piece) => piece?.side === "allied" && piece.size === "lcu")
	const pieces = Array(Engine.data.pieces.length).fill("removed")
	pieces[target.id] = "eliminated:allied"
	window.view = {
		actions: { piece: [target.id] },
		pieces,
		reduced: [],
		neutrals: {},
		off_map_units: [],
	}
	vm.runInContext("rebuildInteractionCache(); updatePieces()", context)
	const counter = window.document.querySelector(`.piece[title^="#${target.id} "]`)
	assert.equal(counter.classList.contains("highlight"), true)

	counter.dispatchEvent(new window.Event("click"))
	assert.deepEqual(sent, [["piece", target.id]])
})

test("a legal counter in an expanded over-capacity pool sends its piece action", () => {
	const { context, window } = loadFrontend()
	const document = window.document
	const sent = []
	window.send_action = (...args) => sent.push(args)
	const alliedPieces = Engine.data.pieces.filter((piece) => piece?.side === "allied" && piece.size !== "marker").slice(0, 30)
	const target = alliedPieces.find((piece) => piece.size === "lcu")
	const pieces = Array(Engine.data.pieces.length).fill("removed")
	for (const piece of alliedPieces) pieces[piece.id] = "eliminated:allied"
	window.view = {
		actions: { piece: [target.id] },
		pieces,
		reduced: [],
		neutrals: {},
		off_map_units: [],
	}
	vm.runInContext("rebuildInteractionCache(); updatePieces()", context)
	const counter = document.querySelector(`.piece[title^="#${target.id} "]`)
	assert.equal(counter.classList.contains("highlight"), true)

	counter.dispatchEvent(new window.Event("click"))
	assert.equal(document.getElementById("focus-box").style.display, "block")
	assert.deepEqual(sent, [])

	counter.dispatchEvent(new window.Event("click"))
	assert.deepEqual(sent, [["piece", target.id]])
	assert.equal(document.getElementById("focus-box").style.display, "block")
})
test("a legal attacking unit remains clickable after its map stack expands", () => {
	const { context, window } = loadFrontend()
	const document = window.document
	const sent = []
	window.send_action = (...args) => sent.push(args)
	const units = Engine.data.pieces.filter((piece) => piece?.side === "allied" && piece.size !== "marker").slice(0, 2)
	const target = units[0]
	const spaceId = Engine.data.spaces.find((space) => space?.kind === "land").id
	const pieces = Array(Engine.data.pieces.length).fill("removed")
	for (const unit of units) pieces[unit.id] = spaceId
	window.view = {
		state: "ops_combat",
		actions: { piece: [target.id] },
		pieces,
		reduced: [],
		neutrals: {},
		off_map_units: [],
	}
	vm.runInContext("rebuildInteractionCache(); updatePieces()", context)
	const counter = document.querySelector(`.piece[title^="#${target.id} "]`)

	counter.dispatchEvent(new window.Event("click", { bubbles: true }))
	assert.equal(document.getElementById("focus-box").style.display, "block")
	assert.deepEqual(sent, [])

	counter.dispatchEvent(new window.Event("click", { bubbles: true }))
	assert.deepEqual(sent, [["piece", target.id]])
	assert.equal(document.getElementById("focus-box").style.display, "block")

	document.getElementById("map").dispatchEvent(new window.Event("click", { bubbles: true }))
	assert.equal(document.getElementById("focus-box").style.display, "none")
})

test("map capture closes supply without dismissing a focused stack before counter clicks", () => {
	const source = fs.readFileSync("play.js", "utf8")
	const listenerBlock = source.slice(source.indexOf('const mapElement = document.getElementById("map")'), source.indexOf('set_style(localStorage.getItem("btb.style")'))
	assert.match(listenerBlock, /hideSupplyOverlay\(\)[\s\S]*true/)
	assert.match(listenerBlock, /addEventListener\("click", \(\) => focusStack\(null\)\)/)
	assert.doesNotMatch(listenerBlock, /focusStack\(null\)[\s\S]*true/)
})

test("published chart keeps its aspect ratio and scrolls safely on narrow screens", () => {
	const css = fs.readFileSync("play.css", "utf8")
	assert.match(css, /#reinforcements\s*\{[\s\S]*?width:\s*1320px/)
	assert.match(css, /\.reinforcement_board\s*\{[\s\S]*?width:\s*1320px;[\s\S]*?height:\s*1020px/)
	assert.match(css, /#reinforcements_wrap\s*\{[\s\S]*?overflow-x:\s*auto/)
	assert.match(css, /@media \(max-width: 800px\)[\s\S]*?#reinforcements_wrap\s*\{[\s\S]*?width:\s*calc\(100vw - 24px\)/)
	assert.match(css, /\.reinforcement_card_hotspot\s*\{[\s\S]*?transition:/)
	assert.match(css, /\.reinforcement_board \.piece\s*\{[\s\S]*?box-sizing:\s*border-box/)
	assert.doesNotMatch(css, /\.reinforcement_block|\.rule_box_board|\.reinforcement_catalog|\.force_pool/)
})
