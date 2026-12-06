/**
 * A small Datalog dialect for custom trial-order constraints.
 *
 * A trial order is described by the built-in facts `val(Position, Parameter, Value)`, one per
 * parameter of the trial at each position (positions start at 1). Rules derive helper facts and
 * `violation`; an order is valid when `violation` cannot be derived.
 *
 * ```prolog
 * % The current word may not match the previous trial's ink color.
 * violation :- val(P, word, V), val(P - 1, inkColor, V).
 *
 * % Exactly as many task switches as task repeats.
 * switch(P) :- val(P, task, X), val(P - 1, task, Y), X != Y.
 * repeat(P) :- val(P, task, X), val(P - 1, task, X).
 * violation :- #count { P : switch(P) } != #count { P : repeat(P) }.
 * ```
 *
 * Orders are built one trial at a time, so rules are also checked on partial orders. A partial order only
 * counts as violating when every way of finishing it would violate too:
 * - `not` only succeeds once every position it looks at has been placed.
 * - `#count` is a range, from the positions already counted up to those plus every position that could still
 *   count, and a comparison with a count only holds when it holds across the whole range.
 * On a complete order both are exact.
 */

type Value = number | string;

/** A position bound: the position is at most `anchor + offset`, where a null anchor means the constant `offset`. */
type ReachTerm = { anchor: string | null; offset: number };

type CountExpression = {
  kind: 'count';
  /** The counted variable; it is always a position. */
  variable: string;
  body: Literal[];
  /** Variables shared with the rest of the rule; they are bound before the count is evaluated. */
  globals: string[];
  /** The positions the count body looks at, relative to the counted variable and globals. */
  reach: ReachTerm[] | 'unbounded';
};

type Expression =
  | { kind: 'variable'; name: string }
  | { kind: 'constant'; value: Value }
  | { kind: 'arithmetic'; operator: '+' | '-'; left: Expression; right: Expression }
  | CountExpression;

type ComparisonOperator = '=' | '!=' | '<' | '<=' | '>' | '>=';

type Atom = { kind: 'atom'; predicate: string; args: Expression[]; negated: boolean };

type Literal =
  | Atom
  | { kind: 'comparison'; operator: ComparisonOperator; left: Expression; right: Expression };

type Rule = {
  head: { predicate: string; args: Expression[] };
  body: Literal[];
  source: string;
  /**
   * One body ordering per val atom, starting from that atom, for checking only matches that involve the newest trial.
   * `seed` binds the atom's position variable directly: for `val(P - 1, ...)` at the newest position N, P is N + 1.
   */
  deltaPlans?: { literal: Literal; body: Literal[]; seed?: { variable: string; offset: number } }[];
};

/** The positions a helper predicate looks at, as offsets from its arguments (argIndex null means a constant position). */
type PredicateReach = { argIndex: number | null; offset: number }[] | 'unbounded';

export type DatalogProgram = {
  /** Helper rules grouped by stratum; a stratum only negates predicates from earlier strata. */
  helperStrata: Rule[][];
  violationRules: Rule[];
  helperReach: Map<string, PredicateReach>;
  /** Parameter names that val atoms reference by constant, or 'all' when a rule uses a variable parameter. */
  parameters: string[] | 'all';
  /** Constant values compared against each parameter in val atoms, for validation. */
  parameterValues: Record<string, Value[]>;
};

export type DatalogParseResult =
  | { program: DatalogProgram; error?: undefined }
  | { program?: undefined; error: string };

/** Serializes a value so that deep-equal values, including objects with reordered keys, share a key. */
export function canonicalKey(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalKey).join(',')}]`;
  }
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${canonicalKey(record[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/** Numbers stay numbers so they work in arithmetic; every other value is compared by its canonical key. */
function toValue(value: unknown): Value {
  return typeof value === 'number' ? value : canonicalKey(value);
}

// ---------------------------------------------------------------------------
// Parsing

type Token = { type: 'variable' | 'identifier' | 'number' | 'string' | 'symbol'; text: string; value?: Value };

const SYMBOLS = [':-', '!=', '<=', '>=', '(', ')', '{', '}', ',', '.', ':', '#', '=', '<', '>', '+', '-'];

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let index = 0;
  while (index < source.length) {
    const char = source[index];
    if (/\s/.test(char)) {
      index += 1;
    } else if (char === '%') {
      while (index < source.length && source[index] !== '\n') index += 1;
    } else if (char === '"') {
      let end = index + 1;
      while (end < source.length && source[end] !== '"') end += source[end] === '\\' ? 2 : 1;
      if (end >= source.length) {
        throw new Error('Unterminated string');
      }
      const text = source.slice(index, end + 1);
      tokens.push({ type: 'string', text, value: canonicalKey(JSON.parse(text)) });
      index = end + 1;
    } else if (/[0-9]/.test(char)) {
      const [text] = source.slice(index).match(/^[0-9]+(\.[0-9]+)?/)!;
      tokens.push({ type: 'number', text, value: Number(text) });
      index += text.length;
    } else if (/[A-Za-z_]/.test(char)) {
      const [text] = source.slice(index).match(/^[A-Za-z_][A-Za-z0-9_]*/)!;
      tokens.push({ type: /^[A-Z_]/.test(text) ? 'variable' : 'identifier', text });
      index += text.length;
    } else {
      const start = index;
      const symbol = SYMBOLS.find((candidate) => source.startsWith(candidate, start));
      if (!symbol) {
        throw new Error(`Unexpected character \`${char}\``);
      }
      tokens.push({ type: 'symbol', text: symbol });
      index += symbol.length;
    }
  }
  return tokens;
}

/** Anonymous variables (`_`) get generated names that cannot clash with user variables. */
function isAnonymous(name: string) {
  return /^_\d+$/.test(name);
}

class Parser {
  private position = 0;

  private anonymousCount = 0;

  constructor(private readonly tokens: Token[]) {}

  done() {
    return this.position >= this.tokens.length;
  }

  private peek(offset = 0) {
    return this.tokens[this.position + offset];
  }

  private next() {
    const token = this.tokens[this.position];
    if (!token) {
      throw new Error('Unexpected end of rule; rules end with `.`');
    }
    this.position += 1;
    return token;
  }

  private expect(text: string) {
    const token = this.next();
    if (token.text !== text) {
      throw new Error(`Expected \`${text}\` but found \`${token.text}\``);
    }
  }

  private isSymbol(text: string, offset = 0) {
    const token = this.peek(offset);
    return token?.type === 'symbol' && token.text === text;
  }

  parseRule(): Omit<Rule, 'source'> {
    const head = this.next();
    if (head.type !== 'identifier') {
      throw new Error(`A rule must start with a predicate name such as \`violation\`, not \`${head.text}\``);
    }
    const args = this.isSymbol('(') ? this.parseArgs() : [];
    if (args.some((arg) => arg.kind === 'arithmetic' || arg.kind === 'count')) {
      throw new Error(`The head of a \`${head.text}\` rule cannot contain arithmetic or counts`);
    }
    if (!this.isSymbol(':-')) {
      throw new Error(`Expected \`:-\` after \`${head.text}\`; every rule needs a body`);
    }
    this.expect(':-');
    const body = this.parseBody('.');
    this.expect('.');
    return { head: { predicate: head.text, args }, body };
  }

  private parseBody(end: string): Literal[] {
    const body = [this.parseLiteral()];
    while (this.isSymbol(',')) {
      this.next();
      body.push(this.parseLiteral());
    }
    if (!this.isSymbol(end) && !this.done()) {
      throw new Error(`Expected \`,\` or \`${end}\` but found \`${this.peek().text}\``);
    }
    return body;
  }

  private parseArgs(): Expression[] {
    this.expect('(');
    const args = [this.parseExpression()];
    while (this.isSymbol(',')) {
      this.next();
      args.push(this.parseExpression());
    }
    this.expect(')');
    if (args.some((arg) => arg.kind === 'count')) {
      throw new Error('`#count` can only be compared, not passed as an argument');
    }
    return args;
  }

  private parseLiteral(): Literal {
    const token = this.peek();
    if (token?.type === 'identifier' && token.text === 'not' && this.peek(1)?.type === 'identifier' && this.isSymbol('(', 2)) {
      this.next();
      const predicate = this.next().text;
      return {
        kind: 'atom', predicate, args: this.parseArgs(), negated: true,
      };
    }
    if (token?.type === 'identifier' && this.isSymbol('(', 1)) {
      this.next();
      return {
        kind: 'atom', predicate: token.text, args: this.parseArgs(), negated: false,
      };
    }
    const left = this.parseExpression();
    const operator = this.next();
    if (!['=', '!=', '<', '<=', '>', '>='].includes(operator.text)) {
      throw new Error(`Expected a comparison such as \`!=\` but found \`${operator.text}\``);
    }
    return {
      kind: 'comparison', operator: operator.text as ComparisonOperator, left, right: this.parseExpression(),
    };
  }

  private parseExpression(): Expression {
    let left = this.parseTerm();
    while (this.isSymbol('+') || this.isSymbol('-')) {
      const operator = this.next().text as '+' | '-';
      left = {
        kind: 'arithmetic', operator, left, right: this.parseTerm(),
      };
    }
    return left;
  }

  private parseCount(): CountExpression {
    const name = this.next();
    if (name.text !== 'count') {
      throw new Error(`\`#${name.text}\` is not supported; use \`#count\``);
    }
    this.expect('{');
    const variable = this.next();
    if (variable.type !== 'variable' || variable.text === '_') {
      throw new Error('`#count {` must be followed by the variable to count, such as `#count { P : ... }`');
    }
    this.expect(':');
    const body = this.parseBody('}');
    this.expect('}');
    return {
      kind: 'count', variable: variable.text, body, globals: [], reach: 'unbounded',
    };
  }

  private parseTerm(): Expression {
    const token = this.next();
    if (token.type === 'symbol' && token.text === '#') {
      return this.parseCount();
    }
    if (token.type === 'variable') {
      if (token.text === '_') {
        this.anonymousCount += 1;
        return { kind: 'variable', name: `_${this.anonymousCount}` };
      }
      return { kind: 'variable', name: token.text };
    }
    if (token.type === 'number' || token.type === 'string') {
      return { kind: 'constant', value: token.value! };
    }
    if (token.type === 'identifier') {
      // Lowercase names are constants; true and false are booleans.
      const value = token.text === 'true' || token.text === 'false' ? token.text === 'true' : token.text;
      return { kind: 'constant', value: canonicalKey(value) };
    }
    if (token.text === '-' && this.peek()?.type === 'number') {
      return { kind: 'constant', value: -Number(this.next().text) };
    }
    throw new Error(`Unexpected \`${token.text}\``);
  }
}

// ---------------------------------------------------------------------------
// Static analysis

function expressionCounts(expression: Expression): CountExpression[] {
  if (expression.kind === 'count') return [expression];
  if (expression.kind === 'arithmetic') return [...expressionCounts(expression.left), ...expressionCounts(expression.right)];
  return [];
}

function literalCounts(literal: Literal): CountExpression[] {
  return literal.kind === 'comparison' ? [...expressionCounts(literal.left), ...expressionCounts(literal.right)] : [];
}

/** Variables of an expression; a count contributes only the variables it shares with the rest of the rule. */
function expressionVariables(expression: Expression): string[] {
  if (expression.kind === 'variable') return [expression.name];
  if (expression.kind === 'arithmetic') return [...expressionVariables(expression.left), ...expressionVariables(expression.right)];
  if (expression.kind === 'count') return expression.globals;
  return [];
}

function literalVariables(literal: Literal): string[] {
  return literal.kind === 'atom' ? literal.args.flatMap(expressionVariables) : [...expressionVariables(literal.left), ...expressionVariables(literal.right)];
}

/** Every variable mentioned by a literal, including inside counts. */
function allVariables(literal: Literal): string[] {
  const inExpression = (expression: Expression): string[] => {
    if (expression.kind === 'count') return [expression.variable, ...expression.body.flatMap(allVariables)];
    if (expression.kind === 'arithmetic') return [...inExpression(expression.left), ...inExpression(expression.right)];
    return expression.kind === 'variable' ? [expression.name] : [];
  };
  return literal.kind === 'atom' ? literal.args.flatMap(inExpression) : [...inExpression(literal.left), ...inExpression(literal.right)];
}

/** All atoms of a body, including those inside counts. */
function allAtoms(body: Literal[]): Atom[] {
  return body.flatMap((literal) => (literal.kind === 'atom' ? [literal] : literalCounts(literal).flatMap((count) => allAtoms(count.body))));
}

function literalCanRun(literal: Literal, bound: Set<string>): boolean {
  const isBound = (expression: Expression) => expressionVariables(expression).every((name) => bound.has(name));
  if (literal.kind === 'atom') {
    if (literal.negated) {
      // Negated atoms only check; their named variables must already be bound, and `_` matches anything.
      return literal.args.flatMap(expressionVariables).every((name) => isAnonymous(name) || bound.has(name));
    }
    // Arguments must be bound unless they are a plain variable, which the atom binds.
    return literal.args.every((arg) => arg.kind === 'variable' || isBound(arg));
  }
  if (isBound(literal.left) && isBound(literal.right)) return true;
  // `X = expression` binds X.
  return literal.operator === '=' && literalCounts(literal).length === 0 && (
    (literal.left.kind === 'variable' && isBound(literal.right))
    || (literal.right.kind === 'variable' && isBound(literal.left))
  );
}

function bindLiteral(literal: Literal, bound: Set<string>) {
  if (literal.kind === 'atom') {
    if (!literal.negated) literal.args.forEach((arg) => arg.kind === 'variable' && bound.add(arg.name));
  } else if (literal.operator === '=' && literalCounts(literal).length === 0) {
    [literal.left, literal.right].forEach((side) => side.kind === 'variable' && bound.add(side.name));
  }
}

/**
 * Orders a body so every literal runs once its inputs are bound, preferring filters first.
 * Throws when a variable is never bound by a positive atom.
 */
function planBody(body: Literal[], headArgs: Expression[], source: string, first?: Literal, initiallyBound: string[] = []): Literal[] {
  const remaining = [...body];
  const bound = new Set<string>(initiallyBound);
  const planned: Literal[] = [];
  while (remaining.length > 0) {
    const runnable = remaining.filter((literal) => literalCanRun(literal, bound));
    const choice = (first && runnable.includes(first) ? first : undefined)
      ?? runnable.find((literal) => literal.kind === 'comparison' && literalCounts(literal).length === 0)
      ?? runnable.find((literal) => literal.kind === 'atom' && !literal.negated)
      ?? runnable[0];
    if (!choice) {
      const unbound = [...new Set(remaining.flatMap(literalVariables))].filter((name) => !bound.has(name) && !isAnonymous(name));
      throw new Error(`In \`${source}\`, ${unbound.map((name) => `\`${name}\``).join(', ')} must appear as a plain argument of a positive atom such as val(...) before it can be used in arithmetic, comparisons, \`not\`, or counts`);
    }
    planned.push(choice);
    bindLiteral(choice, bound);
    remaining.splice(remaining.indexOf(choice), 1);
  }
  const unboundHead = headArgs.flatMap(expressionVariables).filter((name) => !bound.has(name));
  if (unboundHead.length > 0) {
    throw new Error(`In \`${source}\`, head variable \`${unboundHead[0]}\` must also appear in the body`);
  }
  return planned;
}

/**
 * Works out which positions a body looks at, as upper bounds relative to anchor variables (for example the head's
 * position argument). Local position variables are bounded through comparisons such as `Q < P`.
 */
function bodyReach(body: Literal[], anchors: string[], helperReach: Map<string, PredicateReach>): ReachTerm[] | 'unbounded' {
  const bounds = new Map<string, ReachTerm>(anchors.map((anchor) => [anchor, { anchor, offset: 0 }]));
  const termOf = (expression: Expression): ReachTerm | undefined => {
    if (expression.kind === 'constant') return typeof expression.value === 'number' ? { anchor: null, offset: expression.value } : undefined;
    if (expression.kind === 'variable') return bounds.get(expression.name);
    if (expression.kind === 'arithmetic' && expression.right.kind === 'constant' && typeof expression.right.value === 'number') {
      const left = termOf(expression.left);
      const shift = expression.operator === '+' ? expression.right.value : -expression.right.value;
      return left && { anchor: left.anchor, offset: left.offset + shift };
    }
    return undefined;
  };
  // `V + c <= S + d` bounds V by S + d - c; `<` subtracts one more.
  const boundBy = (target: Expression, source: Expression, adjustment: number) => {
    const shift = target.kind === 'arithmetic' && target.right.kind === 'constant' && typeof target.right.value === 'number'
      ? (target.operator === '+' ? target.right.value : -target.right.value)
      : 0;
    const variable = target.kind === 'variable' ? target : target.kind === 'arithmetic' ? target.left : undefined;
    const sourceTerm = termOf(source);
    if (variable?.kind === 'variable' && !bounds.has(variable.name) && sourceTerm) {
      bounds.set(variable.name, { anchor: sourceTerm.anchor, offset: sourceTerm.offset + adjustment - shift });
      return true;
    }
    return false;
  };
  const propagate = () => body.reduce((progress, literal) => {
    if (literal.kind !== 'comparison') return progress;
    const { operator, left, right } = literal;
    const results = [
      operator === '<' && boundBy(left, right, -1),
      (operator === '<=' || operator === '=') && boundBy(left, right, 0),
      operator === '>' && boundBy(right, left, -1),
      (operator === '>=' || operator === '=') && boundBy(right, left, 0),
    ];
    return results.some(Boolean) || progress;
  }, false);
  while (propagate()) {
    // Repeat until no comparison bounds another variable.
  }

  const positions: { expression: Expression; extra: number }[] = [];
  let unbounded = false;
  body.forEach((literal) => {
    if (literal.kind !== 'atom') return;
    if (literal.predicate === 'val') {
      positions.push({ expression: literal.args[0], extra: 0 });
      return;
    }
    const reach = helperReach.get(literal.predicate);
    if (!reach || reach === 'unbounded') {
      unbounded = true;
      return;
    }
    reach.forEach(({ argIndex, offset }) => positions.push({
      expression: argIndex === null ? { kind: 'constant', value: 0 } : literal.args[argIndex],
      extra: offset,
    }));
  });
  const terms: ReachTerm[] = [];
  positions.forEach(({ expression, extra }) => {
    const term = termOf(expression);
    if (!term) {
      unbounded = true;
      return;
    }
    const existing = terms.find((candidate) => candidate.anchor === term.anchor);
    if (existing) {
      existing.offset = Math.max(existing.offset, term.offset + extra);
    } else {
      terms.push({ anchor: term.anchor, offset: term.offset + extra });
    }
  });
  return unbounded ? 'unbounded' : terms;
}

/** Computes each helper predicate's reach, iterating for recursive predicates until the offsets settle. */
function computeHelperReach(helperRules: Rule[]): Map<string, PredicateReach> {
  const helperReach = new Map<string, PredicateReach>(helperRules.map((rule) => [rule.head.predicate, []]));
  const predicates = [...helperReach.keys()];
  const reachOf = (predicate: string): PredicateReach => {
    const terms: { argIndex: number | null; offset: number }[] = [];
    let unbounded = false;
    helperRules.filter((rule) => rule.head.predicate === predicate).forEach((rule) => {
      const anchors = rule.head.args.flatMap((arg) => (arg.kind === 'variable' ? [arg.name] : []));
      const reach = bodyReach(rule.body, anchors, helperReach);
      if (reach === 'unbounded') {
        unbounded = true;
        return;
      }
      reach.forEach(({ anchor, offset }) => {
        const argIndex = anchor === null ? null : rule.head.args.findIndex((arg) => arg.kind === 'variable' && arg.name === anchor);
        const existing = terms.find((term) => term.argIndex === argIndex);
        if (existing) existing.offset = Math.max(existing.offset, offset);
        else terms.push({ argIndex, offset });
      });
    });
    return unbounded ? 'unbounded' : terms;
  };

  for (let round = 0; round < 20; round += 1) {
    const next = predicates.map((predicate) => reachOf(predicate));
    const changed = predicates.filter((predicate, index) => JSON.stringify(next[index]) !== JSON.stringify(helperReach.get(predicate)));
    predicates.forEach((predicate, index) => helperReach.set(predicate, next[index]));
    if (changed.length === 0) return helperReach;
  }
  // Recursion that keeps reaching further forward never settles; treat it as looking at any position.
  predicates.forEach((predicate) => helperReach.set(predicate, 'unbounded'));
  return helperReach;
}

/** Assigns helper predicates to strata so that each one only negates predicates from earlier strata. */
function stratify(helperRules: Rule[]): Rule[][] {
  const predicates = [...new Set(helperRules.map((rule) => rule.head.predicate))];
  const stratum = new Map(predicates.map((predicate) => [predicate, 0]));
  for (let round = 0; round <= predicates.length; round += 1) {
    let changed = false;
    helperRules.forEach((rule) => {
      allAtoms(rule.body).filter((atom) => stratum.has(atom.predicate)).forEach((atom) => {
        const required = stratum.get(atom.predicate)! + (atom.negated ? 1 : 0);
        if (stratum.get(rule.head.predicate)! < required) {
          stratum.set(rule.head.predicate, required);
          changed = true;
        }
      });
    });
    if (!changed) {
      const strata: Rule[][] = [];
      helperRules.forEach((rule) => {
        const level = stratum.get(rule.head.predicate)!;
        strata[level] = [...(strata[level] ?? []), rule];
      });
      return strata.filter(Boolean);
    }
  }
  const cyclic = predicates.find((predicate) => stratum.get(predicate)! > predicates.length) ?? predicates[0];
  throw new Error(`\`${cyclic}\` depends on itself through \`not\`, which is not supported`);
}

/** Parses one or more rules. Each rule ends with `.`; `%` starts a comment. */
export function parseDatalog(source: string | string[]): DatalogParseResult {
  const sources = Array.isArray(source) ? source : [source];
  const rules: Rule[] = [];
  try {
    sources.forEach((text) => {
      const parser = new Parser(tokenize(text));
      while (!parser.done()) {
        const rule = parser.parseRule();
        rules.push({ ...rule, source: `${rule.head.predicate}${rule.head.args.length ? '(…)' : ''} :- …` });
      }
    });

    const arities = new Map<string, number>([['val', 3], ['violation', 0]]);
    const defined = new Set<string>();
    rules.forEach((rule) => {
      const { predicate, args } = rule.head;
      if (predicate === 'val') throw new Error('`val` is built in and cannot be defined by a rule');
      if (arities.has(predicate) && arities.get(predicate) !== args.length) {
        throw new Error(`\`${predicate}\` is used with ${args.length} arguments but expects ${arities.get(predicate)}`);
      }
      arities.set(predicate, args.length);
      defined.add(predicate);
      if (predicate !== 'violation' && rule.body.some((literal) => literalCounts(literal).length > 0)) {
        throw new Error(`\`#count\` can only be used in \`violation\` rules, not in \`${predicate}\``);
      }
    });
    rules.forEach((rule) => allAtoms(rule.body).forEach((atom) => {
      if (atom.predicate === 'violation') {
        throw new Error('`violation` cannot be used inside a rule body');
      } else if (atom.predicate !== 'val' && !defined.has(atom.predicate)) {
        throw new Error(`\`${atom.predicate}\` is used but no rule defines it`);
      } else if (arities.get(atom.predicate) !== atom.args.length) {
        throw new Error(`\`${atom.predicate}\` is used with ${atom.args.length} arguments but expects ${arities.get(atom.predicate)}`);
      }
    }));
    if (!defined.has('violation')) {
      throw new Error('At least one rule must define `violation`');
    }

    const helperRules = rules.filter((rule) => rule.head.predicate !== 'violation');
    const violationRules = rules.filter((rule) => rule.head.predicate === 'violation');
    const helperStrata = stratify(helperRules);
    const helperReach = computeHelperReach(helperRules);

    rules.forEach((rule) => {
      // Variables outside counts are shared with them; everything else inside a count is local to it.
      const outside = new Set([
        ...rule.head.args.flatMap(expressionVariables),
        ...rule.body.flatMap((literal) => (literal.kind === 'atom' ? literal.args.flatMap(expressionVariables) : [])),
        ...rule.body.flatMap((literal) => (literal.kind === 'comparison'
          ? [literal.left, literal.right].filter((side) => side.kind !== 'count').flatMap(expressionVariables)
          : [])),
      ]);
      rule.body.flatMap(literalCounts).forEach((count) => {
        if (count.body.some((literal) => literalCounts(literal).length > 0)) {
          throw new Error('`#count` cannot be nested inside another `#count`');
        }
        if (outside.has(count.variable)) {
          throw new Error(`The counted variable \`${count.variable}\` can only be used inside its \`#count\``);
        }
        if (!count.body.some((literal) => literal.kind === 'atom' && !literal.negated && (
          literal.predicate === 'val'
            ? literal.args[0].kind === 'variable' && literal.args[0].name === count.variable
            : literal.args.some((arg) => arg.kind === 'variable' && arg.name === count.variable)
        ))) {
          throw new Error(`\`#count { ${count.variable} : ... }\` must count positions: use \`${count.variable}\` as the position in val(${count.variable}, ...) or as an argument of a helper`);
        }
        const globals = [...new Set(count.body.flatMap(allVariables))].filter((name) => outside.has(name));

        count.globals = globals;

        count.body = planBody(count.body, [{ kind: 'variable', name: count.variable }], rule.source, undefined, globals);

        count.reach = bodyReach(count.body, [count.variable, ...globals], helperReach);
      });

      rule.body = planBody(rule.body, rule.head.args, rule.source);
    });

    rules
      .filter((rule) => !rule.body.some((literal) => (literal.kind === 'atom' && literal.negated) || literalCounts(literal).length > 0))
      .forEach((rule) => {
        rule.deltaPlans = rule.body
          .filter((literal): literal is Atom => literal.kind === 'atom')
          .map((literal) => {
            const position = literal.args[0];
            let seed: { variable: string; offset: number } | undefined;
            if (literal.predicate === 'val' && position.kind === 'variable') {
              seed = { variable: position.name, offset: 0 };
            } else if (literal.predicate === 'val' && position.kind === 'arithmetic' && position.left.kind === 'variable' && position.right.kind === 'constant' && typeof position.right.value === 'number') {
              seed = { variable: position.left.name, offset: position.operator === '+' ? -position.right.value : position.right.value };
            }
            return {
              literal, seed, body: planBody(rule.body, rule.head.args, rule.source, literal, seed ? [seed.variable] : []),
            };
          });
      });

    const valAtoms = allAtoms(rules.flatMap((rule) => rule.body)).filter((atom) => atom.predicate === 'val');
    const parameterValues: Record<string, Value[]> = {};
    valAtoms.forEach((atom) => {
      const [, parameter, value] = atom.args;
      if (parameter.kind === 'constant') {
        const name = String(typeof parameter.value === 'number' ? parameter.value : JSON.parse(parameter.value));
        parameterValues[name] ??= [];
        if (value.kind === 'constant') parameterValues[name].push(value.value);
      }
    });

    return {
      program: {
        helperStrata,
        violationRules,
        helperReach,
        parameters: valAtoms.some((atom) => atom.args[1].kind !== 'constant') ? 'all' : Object.keys(parameterValues),
        parameterValues,
      },
    };
  } catch (error) {
    return { error: (error as Error).message };
  }
}

// ---------------------------------------------------------------------------
// Evaluation

type Bindings = Map<string, Value>;

type Range = { low: number; high: number };

function evaluate(expression: Expression, bindings: Bindings): Value | undefined {
  if (expression.kind === 'constant') return expression.value;
  if (expression.kind === 'variable') return bindings.get(expression.name);
  if (expression.kind === 'count') return undefined;
  const left = evaluate(expression.left, bindings);
  const right = evaluate(expression.right, bindings);
  if (typeof left !== 'number' || typeof right !== 'number') return undefined;
  return expression.operator === '+' ? left + right : left - right;
}

function compare(operator: ComparisonOperator, left: Value, right: Value): boolean {
  if (operator === '=') return left === right;
  if (operator === '!=') return left !== right;
  if (typeof left !== 'number' || typeof right !== 'number') return false;
  if (operator === '<') return left < right;
  if (operator === '<=') return left <= right;
  if (operator === '>') return left > right;
  return left >= right;
}

/** True when the comparison holds for every pair of values in the two ranges. */
function holdsForAll(operator: ComparisonOperator, left: Range, right: Range): boolean {
  if (operator === '<') return left.high < right.low;
  if (operator === '<=') return left.high <= right.low;
  if (operator === '>') return left.low > right.high;
  if (operator === '>=') return left.low >= right.high;
  if (operator === '=') return left.low === left.high && right.low === right.high && left.low === right.low;
  return left.high < right.low || left.low > right.high;
}

/** The trials of an order, indexed for val lookups. Trials can be added and removed at the end. */
class OrderFacts {
  /** values[position - 1] maps each parameter key to its value. */
  readonly values: Map<string, Value>[] = [];

  /** positions[parameterKey][valueKey] lists the positions holding that value, in increasing order. */
  readonly positions = new Map<string, Map<Value, number[]>>();

  readonly helpers = new Map<string, { tuples: Value[][]; keys: Set<string> }>();

  /** The length of the complete order; positions after the placed trials are still unknown. */
  constructor(readonly total: number, trials: (Record<string, unknown> | undefined)[] = []) {
    trials.forEach((trial) => this.push(trial));
  }

  push(trial: Record<string, unknown> | undefined) {
    const position = this.values.length + 1;
    const entries = new Map<string, Value>();
    Object.entries(trial ?? {}).forEach(([name, raw]) => {
      if (raw === undefined) return;
      const parameter = canonicalKey(name);
      const value = toValue(raw);
      entries.set(parameter, value);
      if (!this.positions.has(parameter)) this.positions.set(parameter, new Map());
      const byValue = this.positions.get(parameter)!;
      if (!byValue.has(value)) byValue.set(value, []);
      byValue.get(value)!.push(position);
    });
    this.values.push(entries);
  }

  pop() {
    const entries = this.values.pop();
    entries?.forEach((value, parameter) => this.positions.get(parameter)?.get(value)?.pop());
  }

  /** A position is settled once it is placed, or when it lies outside the complete order. */
  settled(positions: number[]): boolean {
    const placed = this.values.length;
    return placed >= this.total || positions.every((position) => position <= placed || position > this.total || position < 1);
  }

  removeHelper(predicate: string, tuple: Value[]) {
    const facts = this.helpers.get(predicate);
    const key = JSON.stringify(tuple);
    if (facts?.keys.delete(key)) {
      // Facts are removed in the reverse order they were added, so the match is almost always last.
      let index = facts.tuples.length - 1;
      while (index >= 0 && JSON.stringify(facts.tuples[index]) !== key) index -= 1;
      facts.tuples.splice(index, 1);
    }
  }

  addHelper(predicate: string, tuple: Value[]): boolean {
    if (!this.helpers.has(predicate)) this.helpers.set(predicate, { tuples: [], keys: new Set() });
    const facts = this.helpers.get(predicate)!;
    const key = JSON.stringify(tuple);
    if (facts.keys.has(key)) return false;
    facts.keys.add(key);
    facts.tuples.push(tuple);
    return true;
  }
}

/** Unifies atom arguments with a fact; returns the extended bindings or undefined on mismatch. */
function unify(args: Expression[], fact: Value[], bindings: Bindings): Bindings | undefined {
  let extended = bindings;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg.kind === 'variable' && !extended.has(arg.name)) {
      if (extended === bindings) extended = new Map(bindings);
      extended.set(arg.name, fact[index]);
    } else if (evaluate(arg, extended) !== fact[index]) {
      return undefined;
    }
  }
  return extended;
}

function valFacts(args: Expression[], bindings: Bindings, facts: OrderFacts): Value[][] {
  const position = args[0].kind === 'variable' && !bindings.has(args[0].name) ? undefined : evaluate(args[0], bindings);
  const parameter = args[1].kind === 'variable' && !bindings.has(args[1].name) ? undefined : evaluate(args[1], bindings);
  const value = args[2].kind === 'variable' && !bindings.has(args[2].name) ? undefined : evaluate(args[2], bindings);
  const factsAt = (pos: number) => {
    const entries = facts.values[pos - 1];
    if (!entries) return [];
    if (parameter !== undefined) {
      return entries.has(String(parameter)) ? [[pos, parameter, entries.get(String(parameter))!]] : [];
    }
    return [...entries].map(([name, entry]) => [pos, name, entry]);
  };

  if (position !== undefined) {
    return typeof position === 'number' && Number.isInteger(position) ? factsAt(position) : [];
  }
  if (parameter !== undefined && value !== undefined) {
    return (facts.positions.get(String(parameter))?.get(value) ?? []).map((pos) => [pos, parameter, value]);
  }
  return facts.values.flatMap((_, index) => factsAt(index + 1));
}

function atomFacts(atom: Atom, bindings: Bindings, facts: OrderFacts): Value[][] {
  return atom.predicate === 'val' ? valFacts(atom.args, bindings, facts) : facts.helpers.get(atom.predicate)?.tuples ?? [];
}

type EvaluationContext = { facts: OrderFacts; helperReach: Map<string, PredicateReach> };

/** Positions a negated atom looks at for the current bindings, or undefined when they cannot be bounded. */
function negatedPositions(atom: Atom, bindings: Bindings, context: EvaluationContext): number[] | undefined {
  if (atom.predicate === 'val') {
    const position = evaluate(atom.args[0], bindings);
    return typeof position === 'number' ? [position] : undefined;
  }
  const reach = context.helperReach.get(atom.predicate);
  if (!reach || reach === 'unbounded') return undefined;
  const positions = reach.map(({ argIndex, offset }) => {
    const base = argIndex === null ? 0 : evaluate(atom.args[argIndex], bindings);
    return typeof base === 'number' ? base + offset : undefined;
  });
  return positions.every((position) => position !== undefined) ? positions as number[] : undefined;
}

type SolveBody = typeof solveBody;

/** The range a count can still end up in: the positions counted so far, up to those plus every unsettled position. */
function countRange(count: CountExpression, bindings: Bindings, context: EvaluationContext, solve: SolveBody): Range {
  const counted = new Set<number>();
  solve(count.body, 0, bindings, context, (match) => {
    const position = match.get(count.variable);
    if (typeof position === 'number') counted.add(position);
    return false;
  });
  const { facts } = context;
  if (facts.values.length >= facts.total) {
    return { low: counted.size, high: counted.size };
  }
  if (count.reach === 'unbounded') {
    return { low: counted.size, high: Math.max(counted.size, facts.total) };
  }
  let open = 0;
  for (let position = 1; position <= facts.total; position += 1) {
    if (!counted.has(position)) {
      const reached = (count.reach as ReachTerm[]).map(({ anchor, offset }) => {
        const base = anchor === null ? 0 : anchor === count.variable ? position : bindings.get(anchor);
        return typeof base === 'number' ? base + offset : Infinity;
      });
      if (!facts.settled(reached)) open += 1;
    }
  }
  return { low: counted.size, high: counted.size + open };
}

function expressionRange(expression: Expression, bindings: Bindings, context: EvaluationContext, solve: SolveBody): Range | undefined {
  if (expression.kind === 'count') return countRange(expression, bindings, context, solve);
  if (expression.kind === 'arithmetic') {
    const left = expressionRange(expression.left, bindings, context, solve);
    const right = expressionRange(expression.right, bindings, context, solve);
    if (!left || !right) return undefined;
    return expression.operator === '+'
      ? { low: left.low + right.low, high: left.high + right.high }
      : { low: left.low - right.high, high: left.high - right.low };
  }
  const value = evaluate(expression, bindings);
  return typeof value === 'number' ? { low: value, high: value } : undefined;
}

/** Calls `onMatch` for every way the body holds; stops early when `onMatch` returns true. */
function solveBody(
  body: Literal[],
  index: number,
  bindings: Bindings,
  context: EvaluationContext,
  onMatch: (bindings: Bindings) => boolean,
  delta?: { literal: Literal; position?: number; keys?: Set<string> },
): boolean {
  if (index === body.length) return onMatch(bindings);
  const literal = body[index];
  const next = (nextBindings: Bindings) => solveBody(body, index + 1, nextBindings, context, onMatch, delta);

  if (literal.kind === 'comparison') {
    if (literalCounts(literal).length > 0) {
      const left = expressionRange(literal.left, bindings, context, solveBody);
      const right = expressionRange(literal.right, bindings, context, solveBody);
      return left !== undefined && right !== undefined && holdsForAll(literal.operator, left, right) && next(bindings);
    }
    const left = evaluate(literal.left, bindings);
    const right = evaluate(literal.right, bindings);
    if (literal.operator === '=' && literal.left.kind === 'variable' && left === undefined && right !== undefined) {
      return next(new Map(bindings).set(literal.left.name, right));
    }
    if (literal.operator === '=' && literal.right.kind === 'variable' && right === undefined && left !== undefined) {
      return next(new Map(bindings).set(literal.right.name, left));
    }
    return left !== undefined && right !== undefined && compare(literal.operator, left, right) && next(bindings);
  }

  if (literal.negated) {
    // `not` only succeeds once everything it looks at is placed, so later trials cannot make it false.
    const positions = negatedPositions(literal, bindings, context);
    const settled = context.facts.values.length >= context.facts.total || (positions !== undefined && context.facts.settled(positions));
    return settled
      && !atomFacts(literal, bindings, context.facts).some((fact) => unify(literal.args, fact, bindings) !== undefined)
      && next(bindings);
  }

  // The delta literal only matches the newest trial, so the search only finds matches involving it.
  const isDelta = delta?.literal === literal;
  const candidates = atomFacts(literal, bindings, context.facts).filter((fact) => (
    !isDelta
    || (delta!.position !== undefined ? fact[0] === delta!.position : delta!.keys!.has(JSON.stringify(fact)))
  ));
  return candidates.some((fact) => {
    const extended = unify(literal.args, fact, bindings);
    return extended !== undefined && next(extended);
  });
}

function deriveHelpers(program: DatalogProgram, context: EvaluationContext) {
  context.facts.helpers.clear();
  program.helperStrata.forEach((stratum) => {
    // Each stratum is derived until nothing new appears; heads hold only bound values, so this terminates.
    const deriveRound = () => stratum.reduce((changed, rule) => {
      const derived: Value[][] = [];
      solveBody(rule.body, 0, new Map(), context, (bindings) => {
        derived.push(rule.head.args.map((arg) => evaluate(arg, bindings)!));
        return false;
      });
      return derived.reduce((added, tuple) => context.facts.addHelper(rule.head.predicate, tuple) || added, false) || changed;
    }, false);
    while (deriveRound()) {
      // Keep deriving until a round adds no facts.
    }
  });
}

function violationDerivable(program: DatalogProgram, facts: OrderFacts): boolean {
  const context = { facts, helperReach: program.helperReach };
  deriveHelpers(program, context);
  return program.violationRules.some((rule) => solveBody(rule.body, 0, new Map(), context, () => true));
}

/** True when a violation rule uses `#count`, which constrains the whole order rather than nearby trials. */
export function programUsesCount(program: DatalogProgram): boolean {
  return program.violationRules.some((rule) => rule.body.some((literal) => literalCounts(literal).length > 0));
}

/**
 * Returns true when `violation` can be derived. With `total` longer than the order, the order is treated as the start
 * of a longer one, and only violations that hold for every way of finishing it count.
 */
export function datalogViolates(program: DatalogProgram, trials: (Record<string, unknown> | undefined)[], total = trials.length): boolean {
  return violationDerivable(program, new OrderFacts(total, trials));
}

/**
 * Checks an order of `total` trials as it is built one trial at a time. `push` and `pop` add and remove the last trial.
 * `violates` assumes the order before the newest trial did not violate.
 *
 * Helper facts stay true as trials are added, so each push only derives the new ones: matches that use the newest
 * trial or a helper fact added in the same push. Rules with `not` are re-evaluated in full because a newly placed
 * trial can settle a negation without appearing in the rule's other atoms. Each push records what it added for `pop`.
 */
export class DatalogChecker {
  private readonly facts: OrderFacts;

  private readonly added: { predicate: string; tuple: Value[] }[][] = [];

  constructor(private readonly program: DatalogProgram, total: number) {
    this.facts = new OrderFacts(total);
  }

  push(trial: Record<string, unknown> | undefined) {
    this.facts.push(trial);
    this.added.push(this.deriveNewHelpers());
  }

  pop() {
    [...(this.added.pop() ?? [])].reverse().forEach(({ predicate, tuple }) => this.facts.removeHelper(predicate, tuple));
    this.facts.pop();
  }

  clear() {
    while (this.facts.values.length > 0) this.pop();
  }

  private deriveNewHelpers() {
    const context = { facts: this.facts, helperReach: this.program.helperReach };
    const position = this.facts.values.length;
    const added: { predicate: string; tuple: Value[] }[] = [];
    const newKeys = new Map<string, Set<string>>();
    this.program.helperStrata.forEach((stratum) => {
      const deriveRound = () => stratum.reduce((changed, rule) => {
        const derived: Value[][] = [];
        const collect = (bindings: Bindings) => {
          derived.push(rule.head.args.map((arg) => evaluate(arg, bindings)!));
          return false;
        };
        if (!rule.deltaPlans) {
          solveBody(rule.body, 0, new Map(), context, collect);
        } else {
          rule.deltaPlans.forEach((plan) => {
            const atom = plan.literal as Atom;
            if (atom.predicate === 'val') {
              const bindings: Bindings = plan.seed ? new Map([[plan.seed.variable, position + plan.seed.offset]]) : new Map();
              solveBody(plan.body, 0, bindings, context, collect, { literal: plan.literal, position });
            } else if (newKeys.get(atom.predicate)?.size) {
              solveBody(plan.body, 0, new Map(), context, collect, { literal: plan.literal, keys: newKeys.get(atom.predicate) });
            }
          });
        }
        return derived.reduce((progress, tuple) => {
          if (!this.facts.addHelper(rule.head.predicate, tuple)) return progress;
          added.push({ predicate: rule.head.predicate, tuple });
          if (!newKeys.has(rule.head.predicate)) newKeys.set(rule.head.predicate, new Set());
          newKeys.get(rule.head.predicate)!.add(JSON.stringify(tuple));
          return true;
        }, false) || changed;
      }, false);
      while (deriveRound()) {
        // Keep deriving until a round adds no facts.
      }
    });
    return added;
  }

  violates(): boolean {
    const context = { facts: this.facts, helperReach: this.program.helperReach };
    const position = this.facts.values.length;
    const newKeys = new Map<string, Set<string>>();
    (this.added[this.added.length - 1] ?? []).forEach(({ predicate, tuple }) => {
      if (!newKeys.has(predicate)) newKeys.set(predicate, new Set());
      newKeys.get(predicate)!.add(JSON.stringify(tuple));
    });
    return this.program.violationRules.some((rule) => {
      if (!rule.deltaPlans) {
        // Rules with `not` or counts can be completed by trials outside their atoms, so they are checked in full.
        return solveBody(rule.body, 0, new Map(), context, () => true);
      }
      // Other rules can only newly match through the newest trial or a helper fact added with it.
      return rule.deltaPlans.some((plan) => {
        const atom = plan.literal as Atom;
        if (atom.predicate !== 'val') {
          const keys = newKeys.get(atom.predicate);
          return keys !== undefined && solveBody(plan.body, 0, new Map(), context, () => true, { literal: plan.literal, keys });
        }
        const bindings: Bindings = plan.seed ? new Map([[plan.seed.variable, position + plan.seed.offset]]) : new Map();
        return solveBody(plan.body, 0, bindings, context, () => true, { literal: plan.literal, position });
      });
    });
  }
}
