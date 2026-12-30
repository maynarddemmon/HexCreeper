/*  Materials, solids, surfaces and surface mixes, from data/environs.json5 (see
    Subtypes.js): what a cell's terrain is made of, and what lies on it (see Terrain.js).
    
    A material has a hardness, which is the damage reduction (dr) of anything made of it,
    a density (not used yet), an opacity (0-100, default 100: how much it blocks sight,
    and how solid what's made of it is drawn), a color (any CSS color, or a --variable
    from index.html; null if not given: what's made of it is drawn in, a solid's fill and
    what lies on the ground: see RenderGL.addStands) and its debris: what a blow that damages a
    solid or fixture made of it knocks off, [{kind (an item kind), perDamage (how many a point
    of damage, above 0)}] (none if not given: see Terrain.dropDebris).
    
    A solid is what a cell's column is made of, a wall's (see Terrain.js): its
    composition (a material) and its hit points, since how much a wall can take depends
    on how much material is in it, its coverage (0-100, default 100: how much of the cell
    the material fills; its opacity is the material's times this), its defense (default
    0: how hard it is to hit, as a piece's defense; see Attacks.strikeThing), and
    optionally the colors it's drawn in, fillColor (its material's color if not given:
    Maynard, 12-13) and borderColor (any CSS color, or a --variable from index.html), in
    place of the usual wall colors, and leaves: the
    surface mix it leaves when it's broken (none if not given, or one that isn't known).
    One with a height (in meters: a boulder, rubble) makes a column instead of a wall:
    open ground that high, climbed onto, never broken, drawn in its colors (see
    Terrain.makeWall). climbable (default true): false, and open ground of it can't be
    climbed onto, only stepped onto (a building's walls: see Terrain.climbBarred). named
    (default false): true, and open ground of it is called by its name and description,
    not its surface's, as a column is (the town's buildings' walls, its rocks and its
    mountains: Maynard, 12-11, they were each "Stone floor"; see Terrain.namedOf).
    
    What lies on a cell is a mix: so much of each part, {part:mL}, its parts being the
    fluids and loose materials (the item kinds with "fluid", some "loose": gravel, dirt,
    ice; see Liquids.js). A surface mix (environs.json5's "surfaceMixes") is one by name,
    to put down (a generator's patch of loose stone or pool of water), given in
    millimeters deep: a cell is TERRAIN_CELL_AREA square meters (1), so a millimeter deep
    is a liter.
    
    A surface is what a cell that isn't a wall is like: on open ground, what's underfoot,
    which may be harder (or easier) going, like mud, ice or loose stone. It doesn't block
    sight or movement, but stepping onto it costs its moveCost (default 1) times an action
    (see Combat.moveCost); fillColor is the color it's drawn in (else the usual floor).
    Open ground's is the first surface whose when holds, in the data's order (as a
    liquid's name is: see Liquids.js), for what lies on it and what it's on (see
    surfaceFor), else its map's plain ground's. One without a when is what a hole can be,
    for its name, its fillColor (else the usual hole color) and mix: the surface mix a
    hole of it is made holding (a lava pool's lava, which can be drunk or filled from: see
    Flasks.fluidAt). One with a depth (in meters: a pit, a sinkhole) makes a hollow
    instead: open ground that far down, its floor its map's plain ground, told by its
    depth rather than its name (see Terrain.makeHole).
    
    The light shadows fall from is environs.json5's "shadow" (see defineShadow); a
    shadow is as long as what casts it is high (see cfg.SHADOW). */
(pkg => {
    'use strict';
    
    const {
            Subtypes, isIntOfAtLeast, isObj,
            check:{nonNeg, optString, optPercent, text, pos, optBool}
        } = pkg,
        
        PER_MM = pkg.TERRAIN_CELL_AREA * 1000,
        
        // A material's debris, as above, or null if it doesn't make sense
        parseDebris = (v = []) => Array.isArray(v) &&
            v.every(d => isObj(d) && text(d.kind) && pos(d.perDamage)) ?
            v.map(({kind, perDamage}) => ({kind, perDamage})) : null,
        
        // {id:{name, hardness, density, opacity, color, debris, soaks, organic, burns, metal,
        // description}}: soaks, the mm of liquid a floor of it soaks up (see Flow.js); organic,
        // whether it's earth, dust, plants, fungus or flesh (a shovel digs it faster: see
        // ItemKinds.js, tool); burns, how it burns, or null; metal, whether it's metal, which
        // wears in a fire (see Fires.js); ore, how much of it is metal, %, if it's an ore (0:
        // it isn't; see Veins.js)
        materials = new Subtypes('material', (m, id, at=pkg.check.problems()) => {
            const debris = parseDebris(m.debris), burns = pkg.parseBurnable(m.burns),
                ok = at.all(m, [
                    ['hardness', nonNeg],
                    ['density', m.density === undefined || nonNeg(m.density), 'should be ' + nonNeg.says],
                    ['opacity', optPercent],
                    ['color', optString],
                    ['debris', !!debris, 'should be a list of {kind (an item id), perDamage (above 0)}'],
                    ['soaks', m.soaks === undefined || nonNeg(m.soaks), 'should be ' + nonNeg.says],
                    ['organic', optBool], ['metal', optBool], ['ore', optPercent],
                    ['ore', !m.ore || !!debris?.length, 'needs debris, the chunks it comes away in'],
                    ['burns', burns !== undefined, 'should be {catches (above 0, at most 1), heat, smoke, keeps (true or false), leaves:{kind (an item\'s id), chance (%)}}']
                ]);
            return ok ? {
                hardness:m.hardness, density:m.density ?? 0, opacity:m.opacity ?? 100, color:m.color || null, debris,
                soaks:m.soaks ?? 0,
                organic:!!m.organic, burns, metal:!!m.metal, ore:m.ore ?? 0
            } : null;
        }),
        
        // {id:{name, composition, hp, digHp, coverage, defense, description, fillColor,
        // borderColor, leaves, height, climbable}}: height a column's, in meters (above 0; else
        // null: a wall); digHp, each 10 cm of a floor of it's (dug down: see Digging.js), a
        // quarter of hp if not given
        parseSolid = (s, id, at=pkg.check.problems()) => {
            const material = materials.get(s.composition);
            let own = null;
            if (at.all(s, [
                ['composition', !!material, 'should be a material (see materials)'],
                ['hp', isIntOfAtLeast(s.hp, 1), 'should be a whole number, at least 1'],
                ['coverage', optPercent],
                ['defense', s.defense === undefined || nonNeg(s.defense), 'should be ' + nonNeg.says],
                ['fillColor', optString], ['borderColor', optString], ['leaves', optString],
                ['digHp', s.digHp === undefined || pos(s.digHp), 'should be ' + pos.says],
                ['height', s.height === undefined || pos(s.height), 'should be ' + pos.says],
                ['climbable', s.climbable === undefined || typeof s.climbable === 'boolean', 'should be true or false'],
                ['named', optBool]
            ])) {
                const coverage = s.coverage ?? 100;
                own = {
                    composition:s.composition, hp:s.hp, digHp:s.digHp ?? s.hp / 4, coverage, defense:s.defense ?? 0,
                    fillColor:s.fillColor || material.color || null, borderColor:s.borderColor || null,
                    leaves:s.leaves || null,
                    material, dr:material.hardness, opacity:material.opacity * coverage / 100, height:s.height ?? null,
                    climbable:s.climbable ?? true, named:s.named ?? false
                };
            }
            return own;
        };
    
    /*  The solid subtypes, which also keep the materials: define(materialData, data) takes
        both, getMaterial(id) gives a material, and getMaterials() all of them. */
    pkg.solids = new (new JS.Class('SolidSubtypes', Subtypes, {
        define: function(materialData, data) {
            materials.define(materialData);
            this.callSuper(data);
        },
        getMaterial: function(id) {return materials.get(id);},
        getMaterials: function() {return materials.list();}
    }))('solid', parseSolid);
    
    // {id:{when, name, description, fillColor, moveCost, noJump, hurts, cuts, offenseAdj, defenseAdj,
    // absorbs, icy, tracks, mix, depth}}: when, as above (null: a hole's); noJump, whether a
    // piece on it can't jump (see Movement.jumpCells); hurts, what it does each turn to a
    // piece on it, or null (ice's cold: see Heat.js); cuts, what it does to one that steps or
    // lands on it, less its armor and resistance, or null (broken obsidian: see
    // Heat.cutStep); offenseAdj and defenseAdj, what a
    // piece on it adds to its accuracy and its defense (see Combat.hitChance); absorbs,
    // whether what's spilled on it soaks in, drawn as it is, not as its fluids (mud: see
    // RenderTerrain.spillOf); icy, whether crampons bite in it (see Prone.gripCost); tracks, a
    // loose material a piece walking out of it carries on its feet along with its liquid, as
    // much again (mud, dirt: see Movement.pickUpTrack), or null; mix and depth (meters, above
    // 0; else null), a hole's, as above. (A when is checked once the parts are known: see
    // defineSurfaceMixes.)
    pkg.surfaces = new Subtypes('surface', (f, id, at = pkg.check.problems()) => at.all(f, [
        ['when', optString(f.when) && f.when !== '', 'should be a formula of the parts, if given (not "")'],
        ['fillColor', optString],
        ['moveCost', f.moveCost === undefined || (nonNeg(f.moveCost) && f.moveCost >= 0.1), 'should be a number, at least 0.1'],
        ['noJump', optBool], ['absorbs', optBool], ['icy', optBool], ['mix', optString],
        ['tracks', pkg.check.optText],
        ['hurts', f.hurts === undefined || pkg.Damage.isHarm(f.hurts), 'should be a harm: ' + pkg.Damage.isHarm.says],
        ['cuts', f.cuts === undefined || pkg.Damage.isHarm(f.cuts), 'should be a harm: ' + pkg.Damage.isHarm.says],
        ['offenseAdj', f.offenseAdj === undefined || Number.isFinite(f.offenseAdj), 'should be a number'],
        ['defenseAdj', f.defenseAdj === undefined || Number.isFinite(f.defenseAdj), 'should be a number'],
        ['depth', f.depth === undefined || pos(f.depth), 'should be ' + pos.says]
    ])
        ? {
            when:f.when ?? null, fillColor:f.fillColor || null, moveCost:f.moveCost ?? 1,
            noJump:f.noJump ?? false, hurts:structuredClone(f.hurts ?? null), cuts:structuredClone(f.cuts ?? null), offenseAdj:f.offenseAdj ?? 0, defenseAdj:f.defenseAdj ?? 0,
            absorbs:f.absorbs ?? false, icy:f.icy ?? false, tracks:f.tracks ?? null,
            mix:f.mix || null, depth:f.depth ?? null
        }
        : null);
    
    // The surface mixes (see above), {id:{part:mL}}; and what a surface's when can use,
    // its names (one list, so a formula's compiled once: see Attrs.evaluate), each 0
    let surfaceMixes = {},
        whenNames = [],
        whenZeros = {};
    
    /*  environs.json5's surfaceMixes ({id:{part:mm}}, each part a fluid, a loose material
        or a liquid mix, as its fluids: see Liquids.js), and a check of the surfaces' when
        formulas, which go by the parts: after the liquids. A surface whose when doesn't
        make sense is left out. Returns what's wrong, in words ([] if nothing). */
    pkg.defineSurfaceMixes = data => {
        const problems = [],
            isPart = id => pkg.liquids.isLiquidId(id);
        whenNames = [...pkg.liquids.parts(), 'depth', 'liquid', 'loose', 'bed', ...materials.list().map(m => 'on_' + m.id)];
        whenZeros = Object.fromEntries(whenNames.map(n => [n, 0]));
        surfaceMixes = {};
        for (const [id, m] of Object.entries(isObj(data?.surfaceMixes) ? data.surfaceMixes : {})) {
            if (isObj(m) && Object.entries(m).every(([part, mm]) => isPart(part) && nonNeg(mm))) {
                const mix = {};
                for (const [part, mm] of Object.entries(m)) {
                    for (const [f, share] of Object.entries(pkg.liquids.sharesOf(part))) {
                        mix[f] = (mix[f] ?? 0) + Math.round(share * mm * PER_MM);
                    }
                }
                surfaceMixes[id] = mix;
            } else {
                problems.push(`surface mix ${id} should be {part:mm}, of fluids, loose materials or liquid mixes ` +
                    `there are: ${JSON.stringify(m)}`);
            }
        }
        for (const s of pkg.surfaces.list()) {
            const problem = s.when && s.when !== '*' ? pkg.attrs.formulaProblem(s.when, whenNames) : '';
            if (problem) {
                problems.push(`surface ${s.id} left out: its when ${problem}`);
                pkg.surfaces.byId.delete(s.id);
            }
        }
        return problems;
    };
    
    /*  The surface mix id (see above): {part:mL}, a copy; null if there's none (or no id). */
    pkg.surfaceMix = id => surfaceMixes[id] ? {...surfaceMixes[id]} : null;
    
    /*  The surface mixes' ids, as options for a component attr (see Attrs.choice): a
        function giving [{value, label}], with none ('') first, if none. */
    pkg.surfaceMixOptions = (none = false) => () => [...none ? [{value:'', label:'none'}] : [],
        ...Object.keys(surfaceMixes).map(id => ({value:id, label:id}))];
    
    /*  The first surface whose when holds (see above) for a column of material (an id, or
        none) with mix ({part:mL}, or none) on it, or null if none does. A when's values:
        each part's depth in millimeters, by its id (0 if it isn't there); depth, liquid and
        loose, the whole mix's, its fluids' and its loose materials'; on_<material>, 1
        for the column's material; and bed, 1 if it's a stream's bed (see
        CavernsStreams.bedOf). */
    pkg.surfaceFor = (material, mix, bed = false) => {
        const values = {...whenZeros};
        for (const [part, ml] of Object.entries(mix ?? {})) {
            const mm = ml / PER_MM;
            values[part] = (values[part] ?? 0) + mm;
            values.depth += mm;
            values[pkg.items.get(part)?.loose ? 'loose' : 'liquid'] += mm;
        }
        if (material) values['on_' + material] = 1;
        if (bed) values.bed = 1;
        for (const s of pkg.surfaces.list()) {
            if (s.when && (s.when === '*' || pkg.attrs.evaluate(s.when, whenNames, values))) return s;
        }
        return null;
    };
    
    /*  Sets the light shadows come from (cfg.SHADOW: angle, color, length) from
        environs.json5's "shadow", {id:value}: those given that are usable, with a warning for
        any that aren't. */
    pkg.defineShadow = data => {
        const shadow = pkg.cfg.SHADOW,
            ok = {angle:nonNeg, color:text, length:nonNeg};
        for (const [id, value] of Object.entries(data ?? {})) {
            if (ok[id]?.(value)) {
                shadow[id] = value;
            } else {
                console.warn('environs.json5 shadow', id, 'cannot be', value);
            }
        }
    };
})(hc);
