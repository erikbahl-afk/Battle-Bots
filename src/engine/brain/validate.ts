import { CATALOG } from '../../data/catalog';
import type { BotBuild, Catalog, ControllerDef, ModuleDef, Tactics, WeaponDef } from '../../shared/types';
import { lookup, slotList } from '../build';
import { checkExpr, parseExpr } from './expr';
import type { ExprSymbols, Node } from './expr';
import { FUNCS, MOVES, MOVES_NEED_TARGET, hasOwn, isLocation, isSelector, isTeam, isVar, tacticsReference } from './lang';

export { tacticsReference };

export const DEFAULT_TACTICS: Tactics = {
  name: 'Default aggression',
  rules: [
    { if: 'hull < 0.3 && enemies >= 3', do: { move: 'retreat', to: 'repair', fire: 'all' }, label: 'Fall back' },
    { if: 'true', do: { move: 'charge', target: 'nearest', fire: 'all' }, label: 'Attack nearest' },
  ],
};

function symbols(partIds: Set<string>): ExprSymbols {
  return {
    isVar,
    checkCall(name: string, args: Node[]): string | null {
      const f = hasOwn(FUNCS, name) ? FUNCS[name] : undefined;
      if (!f) return `unknown function "${name}"`;
      if (args.length !== f.args.length) return `${name}() takes ${f.args.length} argument(s), got ${args.length}`;
      for (let i = 0; i < args.length; i++) {
        const kind = f.args[i];
        const a = args[i];
        if (kind === 'num') continue;
        if (a.k !== 'var') return `${name}(): argument ${i + 1} must be a bare name`;
        if (kind === 'sel' && !isSelector(a.name)) return `${name}(): unknown selector "${a.name}"`;
        if (kind === 'team' && !isTeam(a.name)) return `${name}(): unknown team "${a.name}"`;
        if (kind === 'loc' && !isLocation(a.name)) return `${name}(): unknown location "${a.name}"`;
        if (kind === 'part' && !partIds.has(a.name)) return `${name}(): "${a.name}" is not a part fitted to this build`;
      }
      return null;
    },
  };
}

export function checkCondition(src: unknown, partIds: Set<string>): string[] {
  if (typeof src !== 'string') return ['condition must be a string'];
  let node: Node;
  try { node = parseExpr(src); } catch (e) { return [(e as Error).message]; }
  const sym = symbols(partIds);
  const errs: string[] = [];
  // numeric args of calls are checked recursively here
  const walk = (n: Node) => {
    if (n.k === 'call') {
      const e = sym.checkCall(n.name, n.args);
      if (e) { errs.push(e); return; }
      const f = FUNCS[n.name];
      n.args.forEach((a, i) => { if (f.args[i] === 'num') walk(a); });
    } else if (n.k === 'var') { if (!isVar(n.name)) errs.push(`unknown variable "${n.name}"`); }
    else if (n.k === 'un') walk(n.a);
    else if (n.k === 'bin') { walk(n.a); walk(n.b); }
  };
  walk(node);
  void checkExpr;
  return errs;
}

export function validateTactics(t: Tactics, build: BotBuild, catalog: Catalog = CATALOG): { errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!t || typeof t !== 'object') return { errors: ['tactics must be an object'], warnings };
  if (!build || typeof build !== 'object') return { errors: ['build must be an object'], warnings };
  const slots = slotList(build, catalog);
  const partIds = new Set(slots.map((s) => s.partId));
  const ct = lookup(catalog, build.controller) as ControllerDef | undefined;
  const maxRules = ct?.maxRules ?? 5;
  if (!Array.isArray(t.rules) || t.rules.length === 0) errors.push('tactics.rules must be a non-empty array');
  else {
    if (t.rules.length > maxRules) errors.push(`tactics.rules has ${t.rules.length} rules but your controller (${ct?.name ?? '?'}) runs at most ${maxRules}`);
    t.rules.forEach((r, i) => {
      const at = `rules[${i}]`;
      if (!r || typeof r !== 'object') { errors.push(`${at} must be an object`); return; }
      for (const e of checkCondition(r.if, partIds)) errors.push(`${at}.if: ${e}`);
      const d = r.do;
      if (!d || typeof d !== 'object') { errors.push(`${at}.do is required`); return; }
      if (!hasOwn(MOVES, d.move)) { errors.push(`${at}.do.move: unknown move "${typeof d.move === 'string' ? d.move : JSON.stringify(d.move)}" (valid: ${Object.keys(MOVES).join(', ')})`); return; }
      if (d.target !== undefined && (typeof d.target !== 'string' || !isSelector(d.target))) errors.push(`${at}.do.target: unknown selector "${d.target}"`);
      if (d.to !== undefined && (typeof d.to !== 'string' || !isLocation(d.to))) errors.push(`${at}.do.to: unknown location "${d.to}"`);
      if (d.range !== undefined && (typeof d.range !== 'number' || d.range < 0 || d.range > 60)) errors.push(`${at}.do.range must be a number between 0 and 60`);
      if (d.speed !== undefined && (typeof d.speed !== 'number' || d.speed <= 0 || d.speed > 1)) errors.push(`${at}.do.speed must be in (0, 1]`);
      if (d.face !== undefined && !['front', 'rear', 'left', 'right'].includes(d.face)) errors.push(`${at}.do.face must be front, rear, left or right`);
      if (d.side !== undefined && !['rear', 'left', 'right', 'any'].includes(d.side)) errors.push(`${at}.do.side must be rear, left, right or any`);
      if (d.fire !== undefined && !['all', 'target', 'none'].includes(d.fire)) errors.push(`${at}.do.fire must be all, target or none`);
      if (d.set !== undefined) {
        if (typeof d.set !== 'object' || d.set === null) errors.push(`${at}.do.set must be an object`);
        else for (const [k, v] of Object.entries(d.set)) {
          if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(k)) errors.push(`${at}.do.set: bad name "${k}"`);
          if (typeof v !== 'number') errors.push(`${at}.do.set.${k} must be a number`);
        }
      }
      if (r.label !== undefined && (typeof r.label !== 'string' || r.label.length > 40)) errors.push(`${at}.label must be a string of at most 40 characters`);
      if (MOVES_NEED_TARGET.includes(d.move) && d.target === 'ally') warnings.push(`${at}: "${d.move}" on an ally does nothing useful`);
    });
    const last = t.rules[t.rules.length - 1];
    if (last && typeof last.if === 'string' && last.if.trim() !== 'true') warnings.push('the last rule is not a catch-all ("if": "true"); the bot idles when no rule matches');
  }
  if (t.truces !== undefined) {
    if (!Array.isArray(t.truces)) errors.push('tactics.truces must be an array');
    else t.truces.forEach((tr, i) => {
      if (!tr || !isTeam(tr.with)) { errors.push(`truces[${i}].with must be a team id`); return; }
      if (tr.until !== undefined) for (const e of checkCondition(tr.until, partIds)) errors.push(`truces[${i}].until: ${e}`);
    });
  }
  if (t.modules !== undefined) {
    if (typeof t.modules !== 'object' || t.modules === null) errors.push('tactics.modules must be an object');
    else for (const [id, cond] of Object.entries(t.modules)) {
      const def = lookup(catalog, id);
      if (!def) { errors.push(`modules: unknown part "${id}"`); continue; }
      if (!partIds.has(id)) { warnings.push(`modules: "${id}" is not fitted to this build; its trigger is ignored`); continue; }
      const triggerable = (def.category === 'module' && (def as ModuleDef).active) || (def.category === 'weapon' && ['deployer', 'emp'].includes((def as WeaponDef).kind));
      if (!triggerable) warnings.push(`modules: "${id}" is not a triggered part; its trigger is ignored`);
      for (const e of checkCondition(cond, partIds)) errors.push(`modules.${id}: ${e}`);
    }
  }
  if (t.name !== undefined && (typeof t.name !== 'string' || t.name.length > 40)) errors.push('tactics.name must be a string of at most 40 characters');
  return { errors, warnings };
}
