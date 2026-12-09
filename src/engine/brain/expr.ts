// Tiny safe expression language for tactic conditions.
//   numbers, true/false, identifiers (a.b.c), calls f(x, y), ! - * / % + - < <= > >= == != && ||, parentheses.
// Everything evaluates to a number; booleans are 1/0. Call arguments may be bare names (selectors,
// teams, part ids) which are passed to the host as strings.

export type Node =
  | { k: 'num'; v: number }
  | { k: 'var'; name: string }
  | { k: 'call'; name: string; args: Node[] }
  | { k: 'un'; op: '!' | '-'; a: Node }
  | { k: 'bin'; op: string; a: Node; b: Node };

export interface ExprHost {
  /** Value of a variable. */
  v(name: string): number;
  /** Call a function. String args are bare names, number args are evaluated expressions. */
  f(name: string, args: (number | string)[]): number;
}

export interface ExprSymbols {
  isVar(name: string): boolean;
  /** Returns null if valid, or an error message. `argKinds[i]` is 'name' for bare identifiers, 'expr' otherwise. */
  checkCall(name: string, args: Node[]): string | null;
}

type Tok = { t: 'num' | 'id' | 'op' | 'end'; s: string; pos: number };

function lex(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') { i++; continue; }
    if ((c >= '0' && c <= '9') || (c === '.' && src[i + 1] >= '0' && src[i + 1] <= '9')) {
      let j = i + 1;
      while (j < src.length && ((src[j] >= '0' && src[j] <= '9') || src[j] === '.')) j++;
      out.push({ t: 'num', s: src.slice(i, j), pos: i });
      i = j;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i + 1;
      while (j < src.length && /[A-Za-z0-9_.:]/.test(src[j])) j++;
      out.push({ t: 'id', s: src.slice(i, j), pos: i });
      i = j;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (['&&', '||', '<=', '>=', '==', '!='].includes(two)) { out.push({ t: 'op', s: two, pos: i }); i += 2; continue; }
    if ('()+-*/%<>!,'.includes(c)) { out.push({ t: 'op', s: c, pos: i }); i++; continue; }
    throw new Error(`unexpected character "${c}" at position ${i}`);
  }
  out.push({ t: 'end', s: '', pos: src.length });
  return out;
}

const PREC: Record<string, number> = {
  '||': 1, '&&': 2, '==': 3, '!=': 3, '<': 4, '<=': 4, '>': 4, '>=': 4, '+': 5, '-': 5, '*': 6, '/': 6, '%': 6,
};

export function parseExpr(src: string): Node {
  if (typeof src !== 'string') throw new Error('expression must be a string');
  if (src.length > 400) throw new Error('expression too long (max 400 characters)');
  const toks = lex(src);
  let p = 0;
  const peek = () => toks[p];
  const next = () => toks[p++];
  const expect = (s: string) => {
    const t = next();
    if (t.s !== s) throw new Error(`expected "${s}" at position ${t.pos}, found "${t.s || 'end'}"`);
  };
  function primary(): Node {
    const t = next();
    if (t.t === 'num') return { k: 'num', v: parseFloat(t.s) };
    if (t.t === 'id') {
      if (t.s === 'true') return { k: 'num', v: 1 };
      if (t.s === 'false') return { k: 'num', v: 0 };
      if (peek().s === '(') {
        next();
        const args: Node[] = [];
        if (peek().s !== ')') {
          for (;;) {
            args.push(binary(0));
            if (peek().s === ',') { next(); continue; }
            break;
          }
        }
        expect(')');
        return { k: 'call', name: t.s, args };
      }
      return { k: 'var', name: t.s };
    }
    if (t.s === '(') { const e = binary(0); expect(')'); return e; }
    if (t.s === '!') return { k: 'un', op: '!', a: unary() };
    if (t.s === '-') return { k: 'un', op: '-', a: unary() };
    throw new Error(`unexpected "${t.s || 'end of expression'}" at position ${t.pos}`);
  }
  function unary(): Node { return primary(); }
  function binary(minPrec: number): Node {
    let left = unary();
    for (;;) {
      const t = peek();
      const prec = t.t === 'op' ? PREC[t.s] : undefined;
      if (prec === undefined || prec < minPrec) break;
      next();
      const right = binary(prec + 1);
      left = { k: 'bin', op: t.s, a: left, b: right };
    }
    return left;
  }
  const e = binary(0);
  if (peek().t !== 'end') throw new Error(`unexpected "${peek().s}" at position ${peek().pos}`);
  return e;
}

/** Static check against a symbol table; returns error messages. */
export function checkExpr(node: Node, sym: ExprSymbols, errs: string[] = []): string[] {
  switch (node.k) {
    case 'num': break;
    case 'var': if (!sym.isVar(node.name)) errs.push(`unknown variable "${node.name}"`); break;
    case 'call': {
      const e = sym.checkCall(node.name, node.args);
      if (e) errs.push(e);
      else for (const a of node.args) if (a.k !== 'var' || sym.isVar(a.name)) { if (a.k !== 'var') checkExpr(a, sym, errs); }
      break;
    }
    case 'un': checkExpr(node.a, sym, errs); break;
    case 'bin': checkExpr(node.a, sym, errs); checkExpr(node.b, sym, errs); break;
  }
  return errs;
}

export type Compiled = (h: ExprHost) => number;

/** `isVar` decides whether a bare identifier used as a call argument is a variable or a name. */
export function compile(node: Node, isVar: (name: string) => boolean): Compiled {
  switch (node.k) {
    case 'num': { const v = node.v; return () => v; }
    case 'var': { const n = node.name; return (h) => h.v(n); }
    case 'call': {
      const name = node.name;
      const args = node.args.map((a) => (a.k === 'var' && !isVar(a.name) ? a.name : compile(a, isVar)));
      return (h) => h.f(name, args.map((a) => (typeof a === 'string' ? a : a(h))));
    }
    case 'un': {
      const a = compile(node.a, isVar);
      return node.op === '!' ? (h) => (a(h) ? 0 : 1) : (h) => -a(h);
    }
    case 'bin': {
      const a = compile(node.a, isVar);
      const b = compile(node.b, isVar);
      switch (node.op) {
        case '||': return (h) => (a(h) || b(h) ? 1 : 0);
        case '&&': return (h) => (a(h) && b(h) ? 1 : 0);
        case '==': return (h) => (Math.abs(a(h) - b(h)) < 1e-9 ? 1 : 0);
        case '!=': return (h) => (Math.abs(a(h) - b(h)) < 1e-9 ? 0 : 1);
        case '<': return (h) => (a(h) < b(h) ? 1 : 0);
        case '<=': return (h) => (a(h) <= b(h) ? 1 : 0);
        case '>': return (h) => (a(h) > b(h) ? 1 : 0);
        case '>=': return (h) => (a(h) >= b(h) ? 1 : 0);
        case '+': return (h) => a(h) + b(h);
        case '-': return (h) => a(h) - b(h);
        case '*': return (h) => a(h) * b(h);
        case '/': return (h) => { const d = b(h); return d === 0 ? 0 : a(h) / d; };
        case '%': return (h) => { const d = b(h); return d === 0 ? 0 : a(h) % d; };
      }
      throw new Error(`unknown operator ${node.op}`);
    }
  }
}
