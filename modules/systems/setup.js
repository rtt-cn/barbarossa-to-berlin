"use strict"

const { ALLIED, AXIS, AXIS_ROLE, DATA_VERSION, MOSCOW_SPACE_ID, RULESET_VERSION, SCHEMA_VERSION, STALIN_PIECE_ID } = require("../core/constants.js")
const { log, logH1, normalizeOptions } = require("../core/state.js")
const { normalizeSeed, shuffle } = require("../core/random.js")
const Cards = require("./cards.js")

const { blitzkriegCards, drawTo, findCard } = Cards

const HIGH_TIDE_AXIS_CONTROL = Object.freeze([
	85, 100, 121, 303, 304, 305, 310, 311, 312, 313, 314, 315, 316, 317, 318, 330, 343, 344, 345, 346, 347, 348, 349, 350, 351, 352, 374, 376, 377, 378, 379, 380, 381, 382, 383, 384, 386, 387, 388, 389, 390, 391, 392, 393, 394, 395, 396, 400, 406, 407, 409,
])
const HIGH_TIDE_TRENCHES = Object.freeze([403, 401, 391, 409, 400])
const HIGH_TIDE_REMOVED = Object.freeze({
	[AXIS]: Object.freeze([1, 3, 4, 7, 8, 9, 14, 16, 22, 23, 24]),
	[ALLIED]: Object.freeze([2, 5, 7, 9, 11, 13, 14, 19, 24]),
})
const HIGH_TIDE_TOTAL_WAR_EXCLUDED = Object.freeze({
	[AXIS]: Object.freeze([36, 44, 45, 52, 54, 55]),
	[ALLIED]: Object.freeze([32, 33, 35, 42, 44, 48, 51]),
})

const CAMPAIGN_TRENCHES = Object.freeze([
	[382, "Bialystok", 1, "soviet"],
	[310, "Lwow", 2, "soviet"],
	[100, "Kishinev", 1, "soviet"],
	[257, "Tobruk", 1, "british"],
	[30, "Saar", 1, "west_wall"],
	[46, "Stuttgart", 1, "west_wall"],
])
function placeCampaignTrenches(game, data) {
	for (const [spaceId, expectedName, level, kind] of CAMPAIGN_TRENCHES) {
		if (data.spaces[spaceId]?.name !== expectedName) throw new Error(`campaign trench space ${spaceId} must be ${expectedName}`)
		game.trench[spaceId] = level
		game.trench_owner[spaceId] = game.control[spaceId]
		game.trench_kind[spaceId] = kind
	}
}

function cardIds(data, side, numbers) {
	return numbers.map((number) => findCard(data, side, number))
}

function placeSetupRows(game, rows) {
	for (const row of rows) {
		game.pieces[row.piece_id] = row.space_id ?? row.location ?? 0
		if (row.reduced) game.reduced.push(row.piece_id)
	}
}

function setupHighTide(game, data) {
	game.active = AXIS_ROLE
	game.state = "high_tide_stalin_orders"
	game.phase = "action"
	game.turn = 6
	game.action_round = 1
	game.vp = 15
	game.replacement_usage.turn = 6
	game.reinforcement_usage.turn = 6
	game.invasion_usage.turn = 6
	for (const piece of data.pieces) if (piece && piece.size !== "marker") game.pieces[piece.id] = "available"
	placeSetupRows(
		game,
		data.setup.filter((row) => data.pieces[row.piece_id]?.side === "neutral"),
	)
	placeSetupRows(game, data.setups["Axis High Tide"])
	game.pieces[STALIN_PIECE_ID] = 0
	for (const piece of data.pieces) {
		const spaceId = game.pieces[piece?.id]
		if (!Number.isInteger(spaceId) || spaceId <= 0 || ![ALLIED, AXIS].includes(piece.side)) continue
		game.control[spaceId] = piece.side
		game.control_nation[spaceId] = piece.nation
	}
	for (const spaceId of HIGH_TIDE_AXIS_CONTROL) {
		game.control[spaceId] = AXIS
		game.control_nation[spaceId] = "ge"
	}
	for (const spaceId of [157, 182]) {
		game.control[spaceId] = AXIS
		game.control_nation[spaceId] = "ge"
	}
	for (const spaceId of HIGH_TIDE_TRENCHES) {
		game.trench[spaceId] = 1
		game.trench_owner[spaceId] = spaceId === 403 || spaceId === 401 ? ALLIED : AXIS
		game.trench_kind[spaceId] = spaceId === 403 || spaceId === 401 ? "soviet" : "german"
	}
	game.destroyed_forts.push(317)
	game.events = {
		barbarossa: true,
		okh_conference: true,
		okh_conference_turn: 2,
		industrial_evacuation: true,
		industrial_evacuation_turn: 2,
		sorge: true,
		sorge_turn: 2,
		taifun: true,
		taifun_turn: 3,
		us_entry: true,
		us_entry_turn: 3,
		us_entry_source: findCard(data, AXIS, 8),
		hitler_takes_command: true,
		hitler_takes_command_turn: 4,
		partisans: true,
		speer: true,
		speer_turn: 5,
		lend_lease: true,
		lend_lease_turn: 5,
		us_buildup: true,
		us_buildup_turn: 5,
		fall_blau: true,
		fall_blau_turn: 6,
	}
	game.scenario_excluded_cards = {
		[AXIS]: cardIds(data, AXIS, HIGH_TIDE_TOTAL_WAR_EXCLUDED[AXIS]),
		[ALLIED]: cardIds(data, ALLIED, HIGH_TIDE_TOTAL_WAR_EXCLUDED[ALLIED]),
	}
	for (const side of [ALLIED, AXIS]) {
		game.removed[side] = cardIds(data, side, HIGH_TIDE_REMOVED[side])
		game.decks[side] = blitzkriegCards(data, side).filter((cardId) => !game.removed[side].includes(cardId))
		shuffle(game, game.decks[side])
	}
	drawTo(game, ALLIED, 7)
	drawTo(game, AXIS, 6)
	game.orders = {
		axis: { result: "none", fulfilled: true },
		allied: { result: "stalin_orders", fulfilled: true },
		placing: "stalin",
		placements: [],
	}
	game.event = {
		card_id: findCard(data, AXIS, 14),
		combat_markers: 5,
		attack_modifier: { attacker_side: AXIS, defender_nations: ["su"], drm: 1, no_retreat: false },
	}
	game.action = {
		mode: "event",
		track: "other_event",
		card: game.event.card_id,
		event_card: game.event.card_id,
		points: 0,
		move_spaces: [],
		attack_spaces: [],
		activation_cost: {},
		activation_supply: {},
		moved: [],
		attacked: [],
		defended: [],
		used_pieces: [],
		piece: null,
	}
	logH1(game, "turn.phase.turn_heading", { turn: 6, name: { "zh-CN": "1942年夏季", en: "Summer 1942" } })
	log(game, "core.blank")
	log(game, "action.log.phase", {}, "h2")
	log(game, "action.log.round", { turn: 6, round: 1 }, "h3_axis")
	log(game, "action.log.card", { card: `c${game.event.card_id}`, usage: { key: "action.usage.event", params: {} } })
	log(game, "event.log.fall_blau")
	game.turn_heading_turn = 6
	return game
}

function createInitialState(data, scenario = "Campaign", seed = 1, options = {}) {
	if (!data.setups?.[scenario]) throw new Error(`unsupported scenario: ${scenario}`)
	const game = {
		schema_version: SCHEMA_VERSION,
		data_version: DATA_VERSION,
		ruleset_version: RULESET_VERSION,
		seed: normalizeSeed(seed),
		initial_seed: normalizeSeed(seed),
		scenario,
		options: normalizeOptions(options, scenario),
		active: AXIS_ROLE,
		state: "axis_setup_occupied_france",
		phase: "setup",
		turn: 1,
		action_round: 0,
		vp: 7,
		stalin_location: MOSCOW_SPACE_ID,
		pieces: Array(data.pieces.length).fill(0),
		italian_8th_corps: null,
		reduced: [],
		control: data.spaces.map((space) => space?.side || null),
		control_nation: data.spaces.map((space) => (space?.kind === "land" ? space.nation || null : null)),
		trench: {},
		trench_owner: {},
		trench_kind: {},
		destroyed_forts: [],
		stand_fast: {},
		stand_fast_round_units: {},
		orders: null,
		partisans: [],
		partisan_vp_adjustment: 0,
		retreat_history: [],
		hands: { [ALLIED]: [], [AXIS]: [] },
		decks: { [ALLIED]: [], [AXIS]: [] },
		discards: { [ALLIED]: [], [AXIS]: [] },
		removed: { [ALLIED]: [], [AXIS]: [] },
		combat_cards: { [ALLIED]: [], [AXIS]: [] },
		combat_card_usage: { [ALLIED]: [], [AXIS]: [] },
		rp: { ge: 0, axis: 0, br: 0, usa: 0, su: 0, tu: 0 },
		replacement_usage: { turn: 1, panzer_steps: 0, wehrkreis_applied: false, wehrkreis_count: 0, wehrkreis_deducted: 0 },
		replacement: null,
		eliminated_theater: {},
		theater_choice: null,
		reinforcement_usage: { turn: 1, [ALLIED]: {}, [AXIS]: {} },
		reinforcement_origin: {},
		action_history: { [ALLIED]: [], [AXIS]: [] },
		action_track: { [ALLIED]: [], [AXIS]: [] },
		events: {},
		beachheads: {},
		invasion_usage: { turn: 1, used: null },
		neutrals: {
			tu: { at_war: false, controller: null },
			sw: { at_war: false, controller: null },
		},
		log: [],
		action_log: [],
		undo: [],
		rollback: [],
		rollback_state: null,
		setup_choice: {
			occupied_france: { pieces: [], spaces: [] },
			turkey: { pieces: [] },
		},
	}
	if (scenario === "Axis High Tide") return setupHighTide(game, data)
	if (data.spaces[MOSCOW_SPACE_ID]?.name !== "Moscow") throw new Error(`Stalin setup space ${MOSCOW_SPACE_ID} must be Moscow`)
	if (data.pieces[STALIN_PIECE_ID]?.name !== "Stalin" || data.pieces[STALIN_PIECE_ID]?.size !== "marker") throw new Error(`Stalin piece ${STALIN_PIECE_ID} must be the Stalin marker`)
	for (const row of data.setup) {
		game.pieces[row.piece_id] = row.space_id ?? row.location ?? 0
		if (row.location === "setup_choice:occupied_france") game.setup_choice.occupied_france.pieces.push(row.piece_id)
		if (row.location === "setup_choice:turkey") game.setup_choice.turkey.pieces.push(row.piece_id)
		if (row.reduced) game.reduced.push(row.piece_id)
	}
	game.pieces[STALIN_PIECE_ID] = 0
	if (game.setup_choice.occupied_france.pieces.length !== 2) throw new Error("Campaign setup requires two Occupied France army choices")
	if (game.setup_choice.turkey.pieces.length !== 2) throw new Error("Campaign setup requires two Turkish corps placement choices")
	placeCampaignTrenches(game, data)
	if (game.options.moscow_trench_axis_rp) {
		game.trench[MOSCOW_SPACE_ID] = 1
		game.trench_owner[MOSCOW_SPACE_ID] = ALLIED
		game.trench_kind[MOSCOW_SPACE_ID] = "soviet"
	}
	game.opening_cards = [findCard(data, AXIS, 1), findCard(data, AXIS, 2)]
	return game
}

module.exports = { createInitialState }
