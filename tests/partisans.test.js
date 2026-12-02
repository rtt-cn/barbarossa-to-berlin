"use strict"

const test = require("node:test")
const assert = require("node:assert/strict")
const Engine = require("../modules/engine.js")
const rules = require("../rules.js")

const { data } = Engine

test("Partisan automatic operations are limited to the rule 16.1 countries", () => {
	const game = Engine.setup.createInitialState(data, "Campaign", 5, {})
	game.events.partisans = true
	game.turn = 2
	game.phase = "action"
	game.state = "action_select"
	game.active = "Allied"
	let next = rules.action(game, "Allied", "place_partisan")
	const actions = rules.view(next, "Allied").actions
	assert.ok(actions.space.length > 0)
	for (const spaceId of actions.space) assert.ok(["su", "yu", "gr", "tu"].includes(data.spaces[spaceId].nation))
	const chosen = actions.space[0]
	next = rules.action(next, "Allied", "space", chosen)
	assert.equal(next.partisans.includes(chosen), true)
	assert.equal(next.active, "Axis")
})

test("the Partisans event (card 19) allows immediately placing one Partisan marker", () => {
	const game = Engine.setup.createInitialState(data, "Campaign", 5, {})
	game.turn = 2
	game.phase = "action"
	game.state = "action_select"
	game.active = "Allied"
	game.hands.allied = [19]
	let next = rules.action(game, "Allied", "play_event", "19")
	assert.equal(next.events.partisans, true)
	assert.equal(next.action.placements, 1)
	assert.equal(next.action.placed.length, 0)
	assert.equal(next.state, "partisan_space")

	let view = rules.view(next, "Allied")
	assert.ok(view.actions.space.length > 0)
	for (const spaceId of view.actions.space) assert.ok(["su", "yu", "gr", "tu"].includes(data.spaces[spaceId].nation))
	next = rules.action(next, "Allied", "space", view.actions.space[0])
	assert.equal(next.partisans.includes(view.actions.space[0]), true)
	assert.equal(next.action.placed.length, 1)

	// placement is now exhausted, so the player may finish the action
	view = rules.view(next, "Allied")
	assert.ok(view.actions.done)
	next = rules.action(next, "Allied", "done")
	assert.equal(next.active, "Axis")
})

test("an Axis supply line crossing a Partisan space becomes Limited", () => {
	const game = Engine.setup.createInitialState(data, "Campaign", 5, {})
	const adjacency = Engine.map.buildAdjacency(data)
	const berlin = data.spaces.find((space) => space?.name === "Berlin").id
	const neighbor = adjacency[berlin].find((edge) => edge.type !== "sr").to
	// Isolate the chain: make all land Allied except the test chain, to enforce "through" vs "into" per FAQ Q378/Q390
	for (const s of data.spaces) if (s?.kind === "land") game.control[s.id] = "allied"
	game.control[berlin] = "axis"
	// Find a second hop beyond neighbor that is not directly connected to Berlin
	let beyond = null
	for (const edge of adjacency[neighbor]) {
		if (edge.to === berlin || edge.type === "sr" || data.spaces[edge.to]?.kind !== "land") continue
		const backEdges = adjacency[edge.to] || []
		const connectsToBerlin = backEdges.some((e) => e.to === berlin)
		if (!connectsToBerlin) {
			beyond = edge.to
			break
		}
	}
	beyond = beyond || adjacency[neighbor].find((edge) => edge.to !== berlin && edge.type !== "sr" && data.spaces[edge.to]?.kind === "land")?.to
	if (beyond) {
		game.control[neighbor] = "axis"
		game.control[beyond] = "axis"
		assert.equal(Engine.map.traceSupply(game, data, adjacency, "axis", neighbor, "ge"), "full")
		assert.equal(Engine.map.traceSupply(game, data, adjacency, "axis", beyond, "ge"), "full")
		game.partisans.push(neighbor)
		// Occupant of partisan space remains Full (FAQ Q378 through not into)
		assert.equal(Engine.map.traceSupply(game, data, adjacency, "axis", neighbor, "ge"), "full")
		// Unit beyond that must trace through partisan becomes Limited
		assert.equal(Engine.map.traceSupply(game, data, adjacency, "axis", beyond, "ge"), "limited")
	} else {
		game.control[neighbor] = "axis"
		assert.equal(Engine.map.traceSupply(game, data, adjacency, "axis", neighbor, "ge"), "full")
		game.partisans.push(neighbor)
		assert.equal(Engine.map.traceSupply(game, data, adjacency, "axis", neighbor, "ge"), "full")
	}
})
