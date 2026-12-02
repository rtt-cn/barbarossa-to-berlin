"use strict"

const test = require("node:test")
const assert = require("node:assert/strict")
const rules = require("../rules.js")
const Engine = require("../modules/engine.js")

const { data } = Engine
const card = (side, number) => data.cards.find((entry) => entry?.side === side && entry.num === number).id
const space = (name) => data.spaces.find((entry) => entry?.name === name).id

test("Axis High Tide opens on Turn 6 with the published forces, cards, events, and Fall Blau action", () => {
	const game = rules.setup(194206, "Axis High Tide", {})
	assert.equal(game.scenario, "Axis High Tide")
	assert.equal(game.turn, 6)
	assert.equal(game.action_round, 1)
	assert.equal(game.vp, 15)
	assert.equal(game.state, "high_tide_stalin_orders")
	assert.equal(game.active, "Axis")
	assert.equal(game.hands.allied.length, 7)
	assert.equal(game.hands.axis.length, 6)
	assert.deepEqual(
		game.removed.axis.slice().sort((a, b) => a - b),
		[1, 3, 4, 7, 8, 9, 14, 16, 22, 23, 24].map((number) => card("axis", number)).sort((a, b) => a - b),
	)
	assert.deepEqual(
		game.removed.allied.slice().sort((a, b) => a - b),
		[2, 5, 7, 9, 11, 13, 14, 19, 24].map((number) => card("allied", number)).sort((a, b) => a - b),
	)
	for (const key of ["barbarossa", "okh_conference", "industrial_evacuation", "sorge", "taifun", "hitler_takes_command", "partisans", "speer", "lend_lease", "us_buildup", "fall_blau"]) assert.equal(game.events[key], true, key)
	assert.equal(game.event.card_id, card("axis", 14))
	assert.equal(game.event.combat_markers, 5)
	assert.equal(game.action.event_card, card("axis", 14))
	assert.equal(game.control[space("Tobruk")], "axis")
	assert.equal(game.control[space("Sevastopol")], "axis")
	assert.equal(game.destroyed_forts.includes(space("Sevastopol")), true)
	for (const name of ["Moscow", "Tula", "Smolensk", "Bryansk", "Orel"]) assert.equal(game.trench[space(name)], 1, name)
	assert.equal(game.trench[space("Tobruk")], undefined)
	assert.equal(game.pieces[501], space("Mersa Matruh"))
	assert.equal(game.reduced.includes(501), true)
	assert.equal(game.pieces[444], space("Stalingrad"))
	assert.equal(game.reduced.includes(444), true)
})

test("Axis High Tide forces every optional rule off while preserving language choices", () => {
	const game = rules.setup(194206, "Axis High Tide", {
		ui_locale: "en",
		card_language: "EN",
		allied_2_24_exclusive_1941: true,
		moscow_trench_axis_rp: true,
		no_invasions_before_summer_42: true,
		sunny_italy: true,
		time_of_mud: true,
	})
	assert.equal(game.options.ui_locale, "en")
	assert.equal(game.options.card_language, "EN")
	for (const name of ["allied_2_24_exclusive_1941", "moscow_trench_axis_rp", "no_invasions_before_summer_42", "sunny_italy", "time_of_mud"]) assert.equal(game.options[name], false, name)
	game.options.time_of_mud = true
	const normalized = Engine.state.normalizeGame(game)
	assert.equal(normalized.options.time_of_mud, false)
	assert.deepEqual(rules.replay(game.initial_seed, game.scenario, game.options, []), normalized)
})

test("Axis High Tide Stalin Orders are optional and continue into Fall Blau marker placement", () => {
	let game = rules.setup(194207, "Axis High Tide", {})
	const initial = rules.view(game, "Axis")
	assert.ok(initial.actions.space.length)
	assert.equal(initial.actions.continue, 1)
	game = rules.action(game, "Axis", "space", initial.actions.space[0])
	game = rules.action(game, "Axis", "continue")
	assert.equal(game.state, "event_combat_markers")
	assert.equal(Object.keys(game.stand_fast).length, 1)
	assert.equal(rules.view(game, "Axis").actions.attack.length > 0, true)
})

test("Axis High Tide adds Total War on Turn 7 without the cards assigned to the bottom of the deck", () => {
	const game = rules.setup(194208, "Axis High Tide", {})
	// The Turn 6 Draw Strategy Phase prepares the combined deck used on Turn 7.
	assert.equal(Engine.cards.totalWarDue(game), true)
	Engine.cards.addTotalWarDecks(game, data)
	assert.equal(game.events.total_war_decks, true)
	for (const number of [36, 44, 45, 52, 54, 55]) assert.equal(game.decks.axis.includes(card("axis", number)), false)
	for (const number of [32, 33, 35, 42, 44, 48, 51]) assert.equal(game.decks.allied.includes(card("allied", number)), false)
	assert.equal(game.decks.axis.includes(card("axis", 26)), true)
})

test("Axis High Tide applies its Totaler Krieg threshold and Turn 11 victory conditions", () => {
	const failedTotaler = rules.setup(194209, "Axis High Tide", {})
	failedTotaler.vp = 16
	failedTotaler.events.total_war_decks = true
	failedTotaler.hands.axis.push(card("axis", 26))
	failedTotaler.action = { mode: "event", event_card: card("axis", 26) }
	Engine.events.playEvent(failedTotaler, data, card("axis", 26))
	Engine.turn.finishAction(failedTotaler, "axis")
	assert.equal(failedTotaler.state, "game_over")
	assert.equal(failedTotaler.result, "Allied")

	for (const [vp, totaler, qualified, result] of [
		[30, true, true, "Axis"],
		[29, true, true, "Allied"],
		[19, false, false, "Allied"],
	]) {
		const game = rules.setup(194210 + vp, "Axis High Tide", {})
		game.turn = 11
		game.vp = vp
		game.events.totaler_krieg = totaler
		game.events.high_tide_totaler_krieg_qualified = qualified
		Engine.turn.finishTurn(game)
		assert.equal(game.state, "game_over")
		assert.equal(game.result, result)
	}
})
