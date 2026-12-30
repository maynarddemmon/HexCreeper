(pkg => {
    'use strict';
    
    /*  A small expression language for conditions in the data: a subset of JS expressions
        that can only reach the names it's given, so an expression from a file (or an imported
        save) can't run code.
        
        Numbers, strings in '' or "" (no escapes: for ids, as a function's argument;
        Maynard, 12-20), true and false, names, calls of named functions, parentheses, and, from
        loosest to tightest: ? :, ||, &&, == != (=== !== mean the same), < <= > >=, + -,
        * / %, and the unary ! - +. && and || give true or false.
        
        A name may go on with others after dots, a path (scratch.told, quests.find_cave.done:
        Maynard, 12-29, for quests and conversations): what its first name is must be plain
        data, and each name after it one of its own properties, or the path is undefined
        (never what every object has, such as constructor). */
    
    const BINARY = [
            ['||'],
            ['&&'],
            ['==', '!=', '===', '!=='],
            ['<', '<=', '>', '>='],
            ['+', '-'],
            ['*', '/', '%']
        ],
        OPS = {
            '||':(a, b) => !!(a() || b()),
            '&&':(a, b) => !!(a() && b()),
            '==':(a, b) => a() === b(),
            '!=':(a, b) => a() !== b(),
            '<':(a, b) => a() < b(),
            '<=':(a, b) => a() <= b(),
            '>':(a, b) => a() > b(),
            '>=':(a, b) => a() >= b(),
            '+':(a, b) => a() + b(),
            '-':(a, b) => a() - b(),
            '*':(a, b) => a() * b(),
            '/':(a, b) => a() / b(),
            '%':(a, b) => a() % b()
        },
        
        // Longest first, so <= is read before <.
        PUNCTUATION = ['===', '!==', '==', '!=', '<=', '>=', '&&', '||', '<', '>', '+', '-', '*', '/', '%', '!', '?', ':', '(', ')', ',', '.'],
        
        // What o's own property k is, o plain data (an object, not a function): else undefined.
        member = (o, k) => o !== null && typeof o === 'object' && Object.hasOwn(o, k) ? o[k] : undefined,
        
        tokenize = src => {
            const tokens = [];
            let i = 0;
            while (i < src.length) {
                const rest = src.slice(i),
                    space = /^\s+/.exec(rest),
                    num = /^(\d+\.?\d*|\.\d+)/.exec(rest),
                    str = /^'([^'\\]*)'|^"([^"\\]*)"/.exec(rest),
                    name = /^[A-Za-z_]\w*/.exec(rest);
                if (space) {
                    i += space[0].length;
                } else if (num) {
                    tokens.push({type:'num', value:Number(num[0]), at:i});
                    i += num[0].length;
                } else if (str) {
                    tokens.push({type:'str', value:str[1] ?? str[2], at:i});
                    i += str[0].length;
                } else if (name) {
                    tokens.push({type:'name', value:name[0], at:i});
                    i += name[0].length;
                } else {
                    const p = PUNCTUATION.find(op => rest.startsWith(op));
                    if (!p) throw new Error(`Unexpected "${rest[0]}" at ${i}`);
                    tokens.push({type:'op', value:p === '===' ? '==' : p === '!==' ? '!=' : p, at:i});
                    i += p.length;
                }
            }
            tokens.push({type:'end', value:'', at:src.length});
            return tokens;
        };
    
    pkg.expr = {
        /*  Compiles src into a function of a scope, {value(name), call(name, args)}, that
            evaluates it. names and functions are the names it may use. Throws an Error that
            says what's wrong if src isn't an expression or uses another name. For whoever checks
            them, the function has paths, the paths src reads, each a list of names (['scratch',
            'told']; a name alone too, ['turn']), and calls, the functions it calls, each [its
            name, its arguments] (a string's what it is, an id say; anything else null). */
        compile: (src, names, functions) => {
            if (typeof src !== 'string') throw new Error('An expression must be a string');
            const tokens = tokenize(src), paths = [], calls = [];
            let pos = 0, scope;
            
            const peek = () => tokens[pos],
                isOp = v => peek().type === 'op' && peek().value === v,
                expect = v => {
                    if (!isOp(v)) fail(`Expected "${v}"`);
                    pos++;
                },
                fail = msg => {
                    const t = peek();
                    throw new Error(`${msg} at ${t.at}${t.type === 'end' ? ' (the end)' : ` ("${t.value}")`}`);
                },
                
                ternary = () => {
                    const test = binary(0);
                    if (!isOp('?')) return test;
                    pos++;
                    const yes = ternary();
                    expect(':');
                    const no = ternary();
                    return () => test() ? yes() : no();
                },
                binary = level => {
                    if (level === BINARY.length) return unary();
                    let left = binary(level + 1);
                    while (peek().type === 'op' && BINARY[level].includes(peek().value)) {
                        const op = OPS[tokens[pos++].value],
                            a = left, b = binary(level + 1);
                        left = () => op(a, b);
                    }
                    return left;
                },
                unary = () => {
                    if (isOp('!') || isOp('-') || isOp('+')) {
                        const op = tokens[pos++].value, a = unary();
                        return op === '!' ? () => !a() : op === '-' ? () => -a() : () => +a();
                    }
                    return primary();
                },
                primary = () => {
                    const t = peek();
                    if (t.type === 'num' || t.type === 'str') {
                        pos++;
                        return () => t.value;
                    }
                    if (t.type === 'name') {
                        pos++;
                        if (t.value === 'true') return () => true;
                        if (t.value === 'false') return () => false;
                        if (isOp('(')) {
                            if (!functions.includes(t.value)) {
                                throw new Error(`Unknown function "${t.value}" at ${t.at}`);
                            }
                            pos++;
                            const args = [], said = [];
                            if (!isOp(')')) {
                                do {
                                    const at = pos;
                                    args.push(ternary());
                                    said.push(pos === at + 1 && tokens[at].type === 'str' ? tokens[at].value : null);
                                } while (isOp(',') && ++pos);
                            }
                            expect(')');
                            calls.push([t.value, said]);
                            return () => scope.call(t.value, args.map(a => a()));
                        }
                        if (!names.includes(t.value)) {
                            throw new Error(`Unknown name "${t.value}" at ${t.at}`);
                        }
                        // (A path: the names after its dots)
                        const more = [];
                        while (isOp('.')) {
                            pos++;
                            if (peek().type !== 'name') fail('Expected a name');
                            more.push(tokens[pos++].value);
                        }
                        paths.push([t.value, ...more]);
                        return more.length ? () => more.reduce(member, scope.value(t.value)) : () => scope.value(t.value);
                    }
                    if (isOp('(')) {
                        pos++;
                        const inner = ternary();
                        expect(')');
                        return inner;
                    }
                    fail('Unexpected');
                };
            
            const root = ternary();
            if (peek().type !== 'end') fail('Unexpected');
            // (The scope it had put back after: an expression's function may evaluate it again)
            const fn = s => {
                const was = scope;
                scope = s;
                try {
                    return root();
                } finally {
                    scope = was;
                }
            };
            return Object.assign(fn, {paths, calls});
        },
        
        /*  Compiles text with expressions in it, each in braces ("{min(n, 50)}/50 mL"), into
            a function of a scope (see compile) that gives the text with what each comes to in
            its place (a number to one decimal place at most). Its paths and calls are all
            theirs. Throws as compile does. */
        template: (text, names, functions) => {
            if (typeof text !== 'string') throw new Error('Text must be a string');
            const parts = text.split(/\{([^{}]*)\}/).map((part, i) => i % 2 ? pkg.expr.compile(part, names, functions) : part),
                shown = v => typeof v === 'number' ? String(Math.round(v * 10) / 10) : String(v),
                fn = s => parts.map(part => typeof part === 'string' ? part : shown(part(s))).join('');
            for (const what of ['paths', 'calls']) fn[what] = parts.flatMap(part => part[what] ?? []);
            return fn;
        }
    };
})(hc);
