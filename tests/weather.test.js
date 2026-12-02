"use strict"

const test = require("node:test")
const assert = require("node:assert/strict")
const Engine = require("../modules/engine.js")
const rules = require("../rules.js")

const { data } = Engine
const adjacency = Engine.map.buildAdjacency(data)

function space(name) {
	return data.spaces.find((entry) => entry?.name === name).id
}

test("Spring Thaw blocks OPS cards only in the first two Spring rounds", () => {
	const game = { turn: 1, action_round: 6 }
	assert.equal(Engine.weather.isSpringTurn(game.turn), true)
	assert.equal(Engine.weather.canPlayOpsCard(game), true)
	for (const turn of [5, 9, 13, 17]) {
		game.turn = turn
		game.action_round = 1
		assert.equal(Engine.weather.canPlayOpsCard(game), false)
		game.action_round = 2
		assert.equal(Engine.weather.canPlayOpsCard(game), false)
		game.action_round = 3
		assert.equal(Engine.weather.canPlayOpsCard(game), true)
	}
	for (const turn of [2, 3, 4, 6, 7, 8]) {
		game.turn = turn
		game.action_round = 1
		assert.equal(Engine.weather.canPlayOpsCard(game), true)
	}
})

test("Turn Record Track seasons include June 1941 as Spring round 6", () => {
	const expected = [null, "spring", "summer", "fall", "winter", "spring", "summer", "fall", "winter", "spring", "summer", "fall", "winter", "spring", "summer", "fall", "winter", "spring", "summer"]
	for (let turn = 1; turn <= 18; turn++) assert.equal(Engine.weather.seasonForTurn(turn), expected[turn])
	assert.equal(Engine.weather.seasonForTurn(0), null)
	assert.equal(Engine.weather.seasonForTurn(19), null)
})

test("Spring Thaw is enforced by the Rally legal-action whitelist", () => {
	const game = rules.setup(6, "Campaign", {})
	const cardId = data.cards.find((card) => card?.side === "axis" && card.num === 3).id
	game.turn = 5
	game.action_round = 1
	game.state = "action_select"
	game.active = "Axis"
	game.hands.axis = [cardId]
	assert.equal(rules.view(game, "Axis").actions.play_ops, undefined)
	assert.throws(() => rules.action(game, "Axis", "play_ops", cardId), /illegal action/)
	game.action_round = 3
	assert.deepEqual(rules.view(game, "Axis").actions.play_ops, [cardId])
})

test("Spring Thaw still permits Automatic 1 OPS and printed Yellow Event OPS", () => {
	let game = rules.setup(1501, "Campaign", {})
	const okh = data.cards.find((card) => card?.side === "axis" && card.num === 3).id
	game.turn = 5
	game.action_round = 1
	game.phase = "action"
	game.state = "action_select"
	game.active = "Axis"
	game.events = {}
	game.action_history = { allied: [], axis: [] }
	game.hands.axis = [okh]
	const actions = rules.view(game, "Axis").actions
	assert.equal(actions.auto_ops, 1)
	assert.equal(actions.play_ops, undefined)
	assert.deepEqual(actions.play_event, [okh])
	game = rules.action(game, "Axis", "play_event", okh)
	assert.equal(game.state, "ops_activate")
	assert.equal(game.action.points, 2)

	game = rules.setup(1502, "Campaign", {})
	game.turn = 5
	game.action_round = 1
	game.phase = "action"
	game.state = "action_select"
	game.active = "Axis"
	game.action_history = { allied: [], axis: [] }
	game = rules.action(game, "Axis", "auto_ops")
	assert.equal(game.state, "ops_activate")
	assert.equal(game.action.points, 1)
})

test("Winter 42 gives German units in the USSR Limited Supply unless VPP was played", () => {
	const game = Engine.setup.createInitialState(data, "Campaign", 4, {})
	const german = data.pieces.find((piece) => piece?.nation === "ge" && piece.size === "lcu").id
	const location = space("Brest Litovsk")
	game.pieces[german] = location
	game.control = data.spaces.map((entry) => (entry ? "axis" : null))
	game.turn = 4
	assert.equal(Engine.map.traceSupply(game, data, adjacency, "axis", location, "ge"), "limited")
	game.events.von_paulus_pause = true
	assert.equal(Engine.map.traceSupply(game, data, adjacency, "axis", location, "ge"), "full")
})

test("Winter 42 leaves German movement allowance unchanged while removing mechanized status in the USSR", () => {
	const game = Engine.setup.createInitialState(data, "Campaign", 1503, {})
	const panzer = data.pieces.find((piece) => piece?.nation === "ge" && piece.size === "lcu" && piece.unit_type === "mechanized").id
	const location = space("Brest Litovsk")
	game.turn = 4
	game.pieces[panzer] = location
	game.control = data.spaces.map((entry) => (entry ? "axis" : null))
	game.action = { activation_supply: { [panzer]: "limited" } }
	assert.equal(Engine.map.movementAllowance(game, data, adjacency, panzer), data.pieces[panzer].mf)
	assert.equal(Engine.map.isMechanizedInSupply(game, data, adjacency, panzer), false)
	game.events.von_paulus_pause = true
	assert.equal(Engine.map.isMechanizedInSupply(game, data, adjacency, panzer), true)
})

test("Winter 42 applies the German one-column penalty and removes non-trench defensive terrain", () => {
	const localData = {
		spaces: [null, { id: 1, nation: "su", terrain: "clear" }, { id: 2, nation: "su", terrain: "mountain" }],
		pieces: [
			null,
			{
				id: 1,
				side: "allied",
				nation: "su",
				size: "lcu",
				cf: 5,
				lf: 3,
				rcf: 3,
				rlf: 3,
			},
			{
				id: 2,
				side: "axis",
				nation: "ge",
				size: "lcu",
				cf: 5,
				lf: 3,
				rcf: 3,
				rlf: 3,
			},
		],
	}
	const game = {
		seed: 9,
		turn: 4,
		pieces: [0, 1, 2],
		reduced: [],
		trench: {},
		events: {},
		options: {},
	}
	const combat = {
		origin_spaces: [1],
		defender_space: 2,
		attackers: [1],
		defenders: [2],
	}
	Engine.combat.resolve(game, localData, { traceSupply: () => "full" }, [[], [{ to: 2 }], [{ to: 1 }]], combat)
	assert.equal(combat.attacker_shift, 0)
	assert.equal(combat.defender_shift, -1)
	assert.equal(Engine.combat.canCancelRetreat(game, localData, combat), false)
	game.trench[2] = 1
	assert.equal(Engine.combat.canCancelRetreat(game, localData, combat), true)
	delete game.trench[2]
	game.events.hedgehogs_turn = 4
	assert.equal(Engine.combat.canCancelRetreat(game, localData, combat), true)
})

test("Rule 15.2 removes river defense for Winter 42 Germans while retaining trench effects", async (t) => {
	const cases = [
		{ name: "Winter 42 in the USSR", attackerShift: 0, defenderShift: -1, riverShift: false },
		{ name: "Winter 42 with a level-1 trench", trench: 1, attackerShift: -1, defenderShift: 0, riverShift: false },
		{ name: "Winter 42 with a level-2 trench", trench: 2, attackerShift: -2, defenderShift: 0, riverShift: false },
		{ name: "von Paulus Pause cancels Winter 42", events: { von_paulus_pause: true }, attackerShift: -1, defenderShift: 0 },
		{ name: "explicit Winter 42 cancellation", events: { cancel_winter_42: true }, attackerShift: -1, defenderShift: 0 },
		{ name: "Fall 1941", turn: 3, attackerShift: -1, defenderShift: 0 },
		{ name: "Spring 1942", turn: 5, attackerShift: -1, defenderShift: 0 },
		{ name: "Winter 1943", turn: 8, attackerShift: -1, defenderShift: 0 },
		{ name: "German defense outside the USSR", spaceNation: "pl", attackerShift: -1, defenderShift: 0 },
		{ name: "Romanian defense in the USSR", defenderNation: "ro", attackerShift: -1, defenderShift: 0 },
	]
	for (const { name, turn = 4, events = {}, spaceNation = "su", defenderNation = "ge", trench = 0, attackerShift, defenderShift, riverShift = true } of cases) {
		await t.test(name, () => {
			const localData = {
				spaces: [null, { id: 1, nation: "su", terrain: "clear" }, { id: 2, nation: spaceNation, terrain: "clear" }],
				pieces: [null, { id: 1, side: "allied", nation: "su", size: "lcu", cf: 5 }, { id: 2, side: "axis", nation: defenderNation, size: "lcu", cf: 5 }],
			}
			const game = { seed: 9, turn, pieces: [0, 1, 2], reduced: [], trench: { 2: trench }, events }
			const combat = { origin_spaces: [1], defender_space: 2, attackers: [1], defenders: [2] }
			const map = { traceSupply: () => "full" }
			const riverAdjacency = [[], [{ to: 2, type: "river" }], [{ to: 1, type: "river" }]]
			const preview = Engine.combat.preview(game, localData, map, riverAdjacency, combat)
			assert.equal(game.seed, 9)
			Engine.combat.resolve(game, localData, map, riverAdjacency, combat)
			for (const profile of [preview, combat]) {
				assert.equal(profile.river_attack, true)
				assert.equal(profile.attacker_shift, attackerShift)
				assert.equal(profile.defender_shift, defenderShift)
				assert.equal(
					profile.attacker_shift_factors.some((factor) => factor.reason === "river"),
					riverShift,
				)
				assert.equal(
					profile.attacker_shift_factors.some((factor) => factor.reason === "trench"),
					trench > 0,
				)
			}
			assert.equal(combat.attacker_column, preview.attacker_column)
			assert.equal(combat.defender_column, preview.defender_column)
		})
	}
})

test("Rule 15.3 blocks winter invasions only at beaches A-I", () => {
	const game = Engine.setup.createInitialState(data, "Campaign", 1504, {})
	const spec = { letters: ["A", "I", "J", "K"] }
	game.beachheads = {}
	game.control = data.spaces.map((entry) => entry?.side || null)
	for (const candidate of data.spaces.filter((entry) => ["dz", "tn", "ly", "eg"].includes(entry?.nation))) game.control[candidate.id] = "allied"
	game.control[space("Syracuse")] = "allied"
	for (const turn of [4, 8, 12, 16]) {
		game.turn = turn
		assert.deepEqual(Engine.invasions.legalBeachLetters(game, data, spec), ["J", "K"])
	}
	game.turn = 3
	assert.deepEqual(Engine.invasions.legalBeachLetters(game, data, spec), ["A", "I", "J", "K"])
})


test("Winter 42 removes river crossing penalty when attacking German defenders in the USSR", () => {
	const localData = {
		spaces: [
			null,
			{ id: 1, nation: "su", terrain: "clear" },
			{ id: 2, nation: "su", terrain: "clear" },
			{ id: 3, nation: "ro", terrain: "clear" },
		],
		pieces: [
			null,
			{
				id: 1,
				side: "allied",
				nation: "su",
				size: "lcu",
				cf: 5,
				lf: 3,
				rcf: 3,
				rlf: 3,
			},
			{
				id: 2,
				side: "axis",
				nation: "ge",
				size: "lcu",
				cf: 5,
				lf: 3,
				rcf: 3,
				rlf: 3,
			},
		],
	}
	const riverAdjacency = [
		[],
		[
			{ to: 2, type: "river" },
			{ to: 3, type: "river" },
		],
		[{ to: 1, type: "river" }],
		[{ to: 1, type: "river" }],
	]

	// 1. Winter 42: attacking German defender in USSR across river has no river shift
	const gameWinter42 = {
		seed: 9,
		turn: 4,
		pieces: [0, 1, 2],
		reduced: [],
		trench: {},
		events: {},
		options: {},
	}
	const combatWinter42 = {
		origin_spaces: [1],
		defender_space: 2,
		attackers: [1],
		defenders: [2],
	}
	const preview = Engine.combat.preview(gameWinter42, localData, { traceSupply: () => "full" }, riverAdjacency, combatWinter42)
	assert.equal(preview.attacker_shift, 0)
	assert.equal(preview.attacker_shift_factors.some((f) => f.reason === "river"), false)

	Engine.combat.resolve(gameWinter42, localData, { traceSupply: () => "full" }, riverAdjacency, combatWinter42)
	assert.equal(combatWinter42.attacker_shift, 0)
	assert.equal(combatWinter42.attacker_shift_factors.some((f) => f.reason === "river"), false)
	assert.equal(combatWinter42.defender_shift, -1)

	// 2. Control: Not Winter 42 (e.g. Fall 42 / Turn 3), river crossing shift applies
	const gameFall42 = {
		seed: 9,
		turn: 3,
		pieces: [0, 1, 2],
		reduced: [],
		trench: {},
		events: {},
		options: {},
	}
	const combatFall42 = {
		origin_spaces: [1],
		defender_space: 2,
		attackers: [1],
		defenders: [2],
	}
	Engine.combat.resolve(gameFall42, localData, { traceSupply: () => "full" }, riverAdjacency, combatFall42)
	assert.equal(combatFall42.attacker_shift, -1)
	assert.equal(combatFall42.attacker_shift_factors.some((f) => f.reason === "river"), true)

	// 3. Control: Winter 42 with von Paulus Pause, river crossing shift applies
	const gameVpp = {
		seed: 9,
		turn: 4,
		pieces: [0, 1, 2],
		reduced: [],
		trench: {},
		events: { von_paulus_pause: true },
		options: {},
	}
	const combatVpp = {
		origin_spaces: [1],
		defender_space: 2,
		attackers: [1],
		defenders: [2],
	}
	Engine.combat.resolve(gameVpp, localData, { traceSupply: () => "full" }, riverAdjacency, combatVpp)
	assert.equal(combatVpp.attacker_shift, -1)
	assert.equal(combatVpp.attacker_shift_factors.some((f) => f.reason === "river"), true)

	// 4. Control: German defender outside USSR (e.g. Romania space 3), river crossing shift applies
	const gameOutsideUSSR = {
		seed: 9,
		turn: 4,
		pieces: [0, 1, 3],
		reduced: [],
		trench: {},
		events: {},
		options: {},
	}
	const combatOutsideUSSR = {
		origin_spaces: [1],
		defender_space: 3,
		attackers: [1],
		defenders: [2],
	}
	Engine.combat.resolve(gameOutsideUSSR, localData, { traceSupply: () => "full" }, riverAdjacency, combatOutsideUSSR)
	assert.equal(combatOutsideUSSR.attacker_shift, -1)
	assert.equal(combatOutsideUSSR.attacker_shift_factors.some((f) => f.reason === "river"), true)
})
