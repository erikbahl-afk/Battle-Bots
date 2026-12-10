export const meta = {
  name: 'iron-summit-season',
  description: 'Play an Iron Summit season: LLM team principals decide each phase, a clerk advances the league',
  phases: [
    { title: 'League', detail: 'clerk runs the season CLI to advance the state' },
    { title: 'Principals', detail: 'team principals read briefings and write decisions' },
  ],
}

const ROOT = '/home/user/battle-bots'
const id = args.id
const models = args.models || {}
const maxPhases = args.maxPhases || 200
const effort = args.effort || 'medium'
const NAMES = { KOR: 'Team South Korea', JPN: 'Team Japan', GER: 'Team Germany', USA: 'Team USA', FRA: 'Team France', BRA: 'Team Brazil' }

const STATUS = {
  type: 'object',
  properties: {
    phase: { type: 'string' },
    done: { type: 'boolean' },
    waitingTeams: { type: 'array', items: { type: 'string' } },
    invalidTeams: { type: 'array', items: { type: 'object', properties: { team: { type: 'string' }, errors: { type: 'array', items: { type: 'string' } } }, required: ['team'] } },
    error: { type: 'string' },
  },
  required: ['done', 'waitingTeams'],
}
const DECIDED = { type: 'object', properties: { summary: { type: 'string' }, valid: { type: 'boolean' } }, required: ['summary', 'valid'] }

function clerk(n, force) {
  const cmd = `cd ${ROOT} && npx tsx src/cli/season.ts step --id ${id}${force ? ' --force' : ''}`
  return agent(
    `You are the league clerk (call ${n}). Run exactly this one shell command and nothing else:\n\n${cmd}\n\nIt prints one JSON object on stdout with the fields phase, waiting (a list of {team, briefing, decision}), invalid (a list of {team, errors}) and done. Return through structured output: phase and done copied exactly, waitingTeams = the team codes from waiting in the same order, invalidTeams = the invalid list copied exactly. If the command exits with an error or prints no JSON, return {"done": false, "waitingTeams": [], "error": "<the last lines of its output>"}. Do not read or edit any file, do not run any other command, do not retry.`,
    { label: `clerk ${n}${force ? ' (force)' : ''}`, phase: 'League', schema: STATUS, model: args.clerkModel, effort: 'low', agentType: 'general-purpose' },
  )
}

function principal(team, phaseKey, errors, round) {
  const briefing = `${ROOT}/seasons/${id}/briefings/${phaseKey}-${team}.md`
  const decision = `${ROOT}/seasons/${id}/decisions/${phaseKey}-${team}.json`
  const fix = errors && errors.length
    ? `\n\nThe league REJECTED your decision file for this phase:\n- ${errors.join('\n- ')}\nFix the file and validate it again.`
    : ''
  return agent(
    `You are the team principal of ${NAMES[team]} (${team}) in Iron Summit: a season of six-bot free-for-all robot combat between six AI-run national teams. You run the team: what it buys, what bot it fields, how the bot fights, and what you say to rivals. You want to win the season, and the season is broadcast: your statements and messages are shown to viewers.

Your briefing for this phase (${phaseKey}) is the file:
${briefing}

Do exactly this:
1. Read the briefing completely. It holds the situation, the rules for this phase, your own private notes from earlier phases, and the exact JSON schema to return. If you need more detail on a part or a rule, read ${ROOT}/seasons/${id}/rulebook.md.
2. Decide like a competitor: use what you learned in earlier battles (your notes and the battle report), look at what rivals field and how they have treated you, and adapt. There is no single correct strategy: counters exist for everything, money is tight, and deals with rivals are enforceable.
3. Write your decision as one JSON object to:
${decision}
4. Check it: run \`cd ${ROOT} && npx tsx src/cli/season.ts validate --id ${id} --team ${team}\` and fix the file until it reports no errors.
5. Answer with a one- or two-sentence summary of what you decided and why.

Your \`notes\` field is the only memory you carry into the next phase: record what you learned, what worked and what failed, your plan, your team's identity and style, and how each rival behaved (who kept or broke deals). Give your team a recognisable voice and keep it consistent.

Fair play: read only your own briefing, your own decision files and the rulebook. Do not open other teams' files, state.json, the show or replay files, or the source code, and run no season command other than validate.${fix}`,
    { label: `${team} ${phaseKey}${round ? ' (fix)' : ''}`, phase: 'Principals', schema: DECIDED, model: models[team], effort, agentType: 'general-purpose' },
  )
}

const history = []
let n = 0
let phases = 0
let idle = 0
let st = await clerk(++n, false)
while (st && !st.done && !st.error && phases < maxPhases) {
  const key = st.phase
  const teams = st.waitingTeams || []
  if (!teams.length) {
    idle++
    if (idle > 2) break
    st = await clerk(++n, false)
    continue
  }
  idle = 0
  const errs = {}
  for (const iv of st.invalidTeams || []) errs[iv.team] = iv.errors || []
  log(`${key}: ${teams.length} decisions wanted`)
  const res = await parallel(teams.map((t) => () => principal(t, key, errs[t], 0)))
  const entry = { phase: key, decisions: teams.map((t, i) => ({ team: t, summary: res[i] ? res[i].summary : null })), repaired: [], forced: false }
  let next = await clerk(++n, false)
  if (next && !next.done && !next.error && next.phase === key) {
    const bad = {}
    for (const iv of next.invalidTeams || []) bad[iv.team] = iv.errors || []
    const redo = Array.from(new Set([...(next.waitingTeams || []), ...Object.keys(bad)]))
    log(`${key}: repair round for ${redo.join(', ')}`)
    entry.repaired = redo
    await parallel(redo.map((t) => () => principal(t, key, bad[t] && bad[t].length ? bad[t] : ['No valid decision file was found for you. Write it and validate it.'], 1)))
    next = await clerk(++n, true)
    entry.forced = true
  }
  history.push(entry)
  st = next
  phases++
}
return { id, phases, done: !!(st && st.done), error: st ? st.error || null : 'clerk returned nothing', lastPhase: st ? st.phase || null : null, history }
