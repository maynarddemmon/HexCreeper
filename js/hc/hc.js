(pkg => {
    'use strict';
    
    const M = myt,
        {I18N} = M,
        
        VAR_LEVEL = 'level',
        VAR_XP = 'xp',
        
        AP_UNIT = 100, // Action Points are kept to the hundredth of a point.
        XP_UNIT = 100, // Experience Points are kept to the hundredth of a point.
        VITAL_UNIT = 100, // Vitals (HP, thirst, hunger, fatigue) are kept to the hundredth of a point.
        STATS = ['str', 'agl', 'con', 'dex', 'int', 'wis', 'wil', 'cha'],
        
        FIXTURE_HEAL = 'heal',
        FIXTURE_HARM = 'harm',
        FIXTURE_FEATURE = 'feature',
        
        // Units: what weights (grams), volumes (cubic centimeters), depths (millimeters) and
        // heights (meters) are shown in
        GRAMS_PER_POUND = 453.59237,
        CM3_PER_GALLON = 3785.411784,
        MM_PER_INCH = 25.4,
        M_PER_FOOT = 0.3048,
        // n to 3 significant figures, but no more than 2 decimals (a whole number from 100),
        // as text: "<0.01" for less than that
        roughly = n => n > 0 && n < 0.005 ? '<0.01' :
            String(n >= 100 ? Math.round(n) : Number(Number(n.toPrecision(3)).toFixed(2)));
    
    // The language, and what it has as functions, to call by name
    I18N.setLocale(LOCALE_KEY);
    for (const name of ['getOrdinal', 'concatenate']) I18N[name] = I18N.getResource(name);
    
    pkg.hc = {
        app:null, // Holds the App instance.
        
        /*  Colors are the page's CSS variables (see index.html), so the UI follows the same
            color scheme. */
        theme:{
            layoutSpacing:1,
            spacing:2,
            padding:8,
            cornerRadius:6,
            btnHeight:24,
            rowHeight:28,
            lineHeight:22, // a line of a sheet or a grid (the character sheet's, the Inventory's)
            
            fontSizeMicro:'10px',
            fontSizeSmall:'12px',
            fontSizeMedium:'14px',
            fontSizeLarge:'16px',
            fontSizeVeryLarge:'20px',
            
            // The game's font (index.html: --font), and as a canvas takes it
            fontFamily:'var(--font)',
            canvasFont:'Metamorphous, ui-sans-serif, system-ui, sans-serif',
            
            colorHeaderText:'var(--header-text)',
            colorPanel:'var(--dlg-bg)',
            colorMenu:'var(--menu-bg)',
            colorPanelHeader:'var(--dlg-header)',
            colorPanelFooter:'var(--dlg-footer)',
            colorText:'var(--ink)',
            colorTextMuted:'var(--muted)',
            colorBtn:'var(--core-dark)',
            colorAccent:'var(--core)',
            colorAccentMuted:'var(--core-muted)',
            colorSuccess:'var(--gain)',
            colorError:'var(--dmg)'
        },
        
        
        // Entities and Characters //
        AP_UNIT,
        XP_UNIT,
        VITAL_UNIT,
        STATS,
        CHARACTER_NAME_MAX:64, // the longest a character's name can be
        CHARACTER_DESCRIPTION_MAX:1024, // and its description
        
        // Items (see Items.js)
        ITEM_GOLD:'gold_coin', // gold: found on the ground and on the fallen, and what things and followers cost
        ITEM_BANDAGE:'bandage', // what First Aid uses (see SkillUses.js)
        ITEM_LOCK_PICK:'lock_pick', // what Lockpicking uses
        MAX_INCREMENT:6, // the most a weapon's range increment can be, in hexes (see Attacks.js)
        
        // What your pieces need (see Needs.js)
        NEEDS:['thirst', 'hunger', 'fatigue'],
        
        // Status Effects (the ones the code uses: see Effects.js)
        EFFECT_EXHAUSTED:'exhausted',
        EFFECT_OFF_BALANCE:'off_balance', // after a fumble (see Combat.fumble)
        EFFECT_PINNED:'pinned',           // by a critical shot (see Combat.strike; Movement.isPinned)
        EFFECT_RALLYING:'rallying',
        EFFECT_RALLIED:'rallied',
        EFFECT_VAULTED:'vaulted',         // with a pole (see Vaulting.js)
        EFFECT_SETTLING:'settling',
        EFFECT_RESTING:'resting',
        EFFECT_NODDING_OFF:'nodding_off',
        EFFECT_SLEEPING:'sleeping',
        EFFECT_PRONE:'prone',                   // lying on the ground (see Prone.js)
        EFFECT_RESTLESS:'restless',
        EFFECT_WAKEFUL:'wakeful',
        EFFECT_FOCUSING:'focusing',             // after praying (see Prayer.js)
        MODIFIER_WEARINESS:'weariness',
        MODIFIER_WASTED:'wasted', // what parasites have taken off hunger's max (see Ailments.js)
        MODIFIER_CRITICAL:'critical', // what critical wounds take off HP's max (see Vitals.js: Wounds)
        DAMAGE_BLUDGEONING:'bludgeoning', // the damage type of a fall, and of HP lost to no other (see Damage.js)
        
        // Skills (the ones the code uses: see Skills.js, which warns of any the data hasn't)
        SKILL_LUCK:'luck',                      // where XP for no skill goes, without a favored one
        SKILL_DODGE:'dodge',                    // what a miss by an enemy is
        SKILL_THROWING:'throwing',              // what throwing anything is
        SKILL_UNARMED:'unarmed',                // what attacking with no weapon is
        SKILL_FIRST_AID:'first_aid',            // what treating wounds is (see SkillUses.js)
        SKILL_LOCKPICKING:'lockpicking',
        SKILL_BUTCHERING:'butchering',
        SKILL_HARVESTING:'harvesting',
        SKILL_CLIMBING:'climbing',              // what a climb is a check of (see SkillUses.climbCheck)
        SKILL_SWIMMING:'swimming',              // what a swim is a check of (see Swimming.swimStep)
        SKILL_WEAPONSMITHING:'weaponsmithing',  // what repairing a weapon is (see Repair.js)
        SKILL_ARMORSMITHING:'armorsmithing',    // armor or a shield
        SKILL_LEATHERWORKING:'leatherworking',  // what's of leather, and making it (see Crafts.js)
        SKILL_TINKERING:'tinkering',            // a digging tool
        SKILL_HAGGLE:'haggle',                  // what buying and selling earn XP for (see Trade.js)
        SKILL_INFLUENCE:'influence',            // talking people into things (see Recruits.js)
        SKILL_PERCEPTION:'perception',          // noticing what's hidden (see Secrets.js, Stealth.js)
        SKILL_STEALTH:'stealth',                // not being noticed (see Stealth.js)
        
        // What happens to a piece's children when it dies (an enemy group's parentDeath:
        // see Enemies.js, Game.hurt): the first, if it doesn't say
        PARENT_DEATHS:['detach', 'death'],
        
        // Expression Vars
        VAR_XP,
        VAR_LEVEL,
        
        // A piece's level and stats: what most rules' formulas (see Settings.js: RULES) are
        // of, and a skill's abilityExpr (see Skills.js). (Each rule's variables are
        // declared with it, in Settings.js.)
        STAT_VARS: [VAR_LEVEL, ...STATS],
        
        // What an attack's roll comes to (see Combat.outcomeOf)
        OUTCOME_CRIT: 'crit',
        OUTCOME_HIT: 'hit',
        OUTCOME_MISS: 'miss',
        OUTCOME_FUMBLE: 'fumble',
        
        // Terrain heights (see Terrain.js): a cell's top is in steps of a tenth of a meter
        // from its map's base (0). A map's frame is its bottom and its ceiling (its tile
        // generator's attrs, in meters), by default these: a top at the ceiling is a wall,
        // at the bottom a hole.
        TERRAIN_STEPS_PER_METER:10,
        TERRAIN_BOTTOM:-6.3, // About 20.7 feet.
        TERRAIN_CEILING:6.3, // About 20.7 feet.
        // A cell's area, in square meters: a millimeter deep on it is this many liters
        // (what lies on a cell is a mix of so many milliliters: see Solids.js, surfaceMixes).
        TERRAIN_CELL_AREA:1,
        
        // Fixture Types (see Fixtures.js)
        FIXTURE_HEAL,
        FIXTURE_HARM,
        FIXTURE_FEATURE,
        FIXTURE_TYPES:[FIXTURE_HEAL, FIXTURE_HARM, FIXTURE_FEATURE],
        
        cfg:{
            // Where help.txt is loaded from.
            DATA_BASE_DIR:'./data/',
            
            // The height of the top "header" view in the App.
            HEADER_HEIGHT:32,
            
            // Dialogs
            DEFAULT_TALL_DIALOG_WIDTH:560,
            DIALOG_HEADER_HEIGHT:32,
            DIALOG_FOOTER_HEIGHT:32,
            
            // How exported save files are written: "compact" (as small as possible, one line)
            // or "pretty" (indented, to read). Either can be imported.
            EXPORT_FORMAT:'pretty',
            
            // The project's home, linked from the header's GitHub mark.
            GITHUB_URL:'https://github.com/maynarddemmon/HexCreeper',
            
            // The camera. It pans (animated) to keep your core at least FOLLOW_MARGIN % of the
            // way from the edges of the board to its middle (a preference), one hex at a
            // time, and pans over PAN_MS. Its zoom (px a hex) is from ZOOM_MIN to ZOOM_MAX.
            // When an enemy stops Go to, Explore or Rest, it pans and zooms over FRAME_MS to
            // frame the piece and the enemy (see View.frame).
            FOLLOW_MARGIN:30,
            PAN_MS:250,
            FRAME_MS:500,
            ZOOM_MIN:8,
            ZOOM_MAX:140,
            
            // What's spilled (see RenderTerrain.drawSpill, pieceOf): cells next to each other
            // with the same fluid on them, each covering at least
            // drawnTogetherFluidCoverageThreshold of its cell (a share, 0 to 1), are drawn as
            // one shape, smooth across the edges between them; in the band below it
            // (drawnTogetherFluidCoverageBand, a share too) less and less so, the necks
            // between them narrowing and parting as they thin.
            SPILL:{
                drawnTogetherFluidCoverageThreshold:0.5,
                drawnTogetherFluidCoverageBand:0.15
            },
            
            // Whether shadows fall on the sides of things too (see view/RenderGL.js: the
            // board's terrain and fixtures, drawn with WebGL: Maynard, 12-21).
            SIDE_SHADOWS:true,
            
            // Open ground's grid lines (see RenderGL.js): only in sight, and none zoomed
            // out past this (a hex this many px across), where they'd crowd the board.
            GRID_MIN_SIZE:12,
            
            // Whether the combat log shows (a preference; K toggles it).
            COMBAT_LOG:true,
            
            // Whether the Inventory does an action as soon as it's said whole (a preference;
            // see RagdollSay.js, the Inventory's sentence: Maynard, 12-19), or waits for Do it.
            ACT_AT_ONCE:true,
            
            // How low your pieces' hunger and thirst get, % of their max, before they eat and
            // drink something they carry by themselves (preferences; 0: never; see AutoEat.js).
            AUTO_EAT:{
                eat:40,
                drink:30
            },
            
            // Testing levels: ?testing=true in the page's address. The Maps dialog lists every
            // map, not only those a new game starts in (see data/init.json5: origin), so a
            // map that takes a while to reach can be tried straight away.
            TESTING:new URLSearchParams(globalThis.location?.search ?? '').get('testing') === 'true',
            
            // What weights and volumes are shown in (a preference): "metric" (kilograms and
            // liters) or "imperial" (pounds and US gallons). The game keeps them in grams
            // and cubic centimeters.
            UNITS:'metric',
            
            // Shadows (see RenderGL.js), from one light: angle (degrees clockwise from
            // pointing right, so 90 is straight down), color, and length: how far a shadow
            // reaches, in hexes for each meter what casts it stands above where it falls (a
            // wall or a hole as high or as deep as it's drawn: see PERSPECTIVE).
            // data/environs.json5's "shadow" goes over these. on: whether they're drawn (a
            // preference).
            SHADOW:{
                on:true,
                angle:90,
                color:'#0003',
                length:0.35
            },
            
            // The board, drawn in perspective (see View.scaleAt): CAMERA, how high the camera
            // is over the ground you're looking at, in the view's diagonals (2: twice as high as
            // the view is across, corner to corner, so what's high leans out and grows less);
            // CUT, what share of that height up the board is cut off (see View.cutZ: just under
            // the camera, so all but what would come too near it is drawn as high as it is;
            // Maynard, 12-11, was a fifth, with the camera half as high); and HOLE_DEPTH, how
            // far below the ground a hole is drawn, in meters (in the model it goes down to its
            // map's bottom: see Terrain.js).
            PERSPECTIVE:{
                CAMERA:2,
                CUT:0.85,
                HOLE_DEPTH:3
            },
            
            // Animation: a piece's step takes MOVE_MS and a jump JUMP_MS, during which it grows
            // by up to JUMP_GROW (as if rising towards you) and back. An attack's bump takes
            // BUMP_MS. on: whether pieces' moves are animated at all; speed: how fast, in %
            // (the times are divided by it: see animMs). Both are preferences.
            ANIM:{
                on:true,
                speed:100,
                MOVE_MS:250,
                SLIDE_MS:600, // (a turn's sliding: see Slides.js)
                GLIDE_MS:700, // (a turn's way of an elevator: see Elevators.js)
                JUMP_MS:500,
                JUMP_GROW:0.35,
                BUMP_MS:250,
                BLAST_MS:600, // (a crystal's burst: see Discharges.js)
                GUST_MS:1400  // (a gust of wind: see Gusts.js)
            },
            
            // A thrown or shot item's flight (see Animation.missileFx): HEX_MS a hex, from
            // MIN_MS to MAX_MS (at the Animation speed preference); one that spins turns
            // SPIN turns a second. What has no missile of its own (items.json5) is line (a
            // spear's), its length times its weight over WEIGHT (a spear's), from MIN_SCALE
            // to MAX_SCALE.
            MISSILE:{
                HEX_MS:35,
                MIN_MS:120,
                MAX_MS:400,
                SPIN:2,
                line:{shape:'line', length:0.9, width:0.07, size:0.1, spin:false},
                WEIGHT:1600,
                MIN_SCALE:0.3,
                MAX_SCALE:1.5
            },
            
            // A teleporter that's on: its rings turn SPIN turns a second (each the other way
            // from the next), redrawn at most every FRAME_MS while one's on screen (only with
            // moves animated: see ANIM.on). See RenderCells.drawTeleporter.
            TELEPORTER:{
                SPIN:0.12,
                FRAME_MS:50
            },
            
            // Bubbles drifting on running water (see RenderAir.layBubbles): whether
            // they're drawn (a preference), and how often the board's drawn again while
            // they're on the screen (ms; teleporters turning, the oftener).
            BUBBLES:{
                on:true,
                FRAME_MS:80
            },
            
            // Lights that swell or writhe (an altar's: see RenderGL.js, GLOW_LIGHT), with moves
            // animated (see ANIM.on): how often the board's drawn again while one's on the
            // screen, ms.
            GLOW:{
                FRAME_MS:80
            },
            
            // How dark dark maps are drawn, % (a preference: Maynard, 12-22): 100, as their files
            // say (see GameMap: light), 0, as light as the rest.
            DARKNESS:100,
            
            // Look //
            PIECE_R:0.25, // piece radius as a fraction of a cell
            CORE_BORDER:0.08, // your core's thick border; the core is bigger by this much
            RING_GAP:0.07, // the gap between a piece's edge and a ring around it (selection etc.)
            
            OWNERS:{
                player:{fill:'--core',  stroke:'--core-dark'},
                enemy: {fill:'--enemy', stroke:'--enemy-dark'},
                person:{fill:'--person', stroke:'--person-dark'} // (neither: see People.js)
            },
            
            // Gameplay //
            // How far a map reaches from its cell (0, 0), each way along each axis
            WORLD_LIMIT:25000,
            // How far apart the maps in play are in the world: map n's cell (0, 0) is at
            // (n * MAP_SPACING, 0) (see GameMap.js, World), more than twice WORLD_LIMIT
            MAP_SPACING:65536,
            
            // The gameplay values a map can set, its rules, have their defaults in
            // Settings.js (RULES), and the map components' tuning is in their attrs (see
            // MapComponent.js).
            
            // Enemy spawning (the rest is the spawn generator's attrs; see Generators.js).
            SPAWN:{
                clearance:4 // never spawn closer than this to any player piece
            },
            
            // Fog of war: you see enemies only on cells in sight of one of your pieces: within
            // its visionRadius rule's steps (of its stats: see Sight.visionOf), with the line
            // between the two cell centers not blocked by walls. Terrain stays shown once seen.
            VISION:{
                fog:true
            }
        },
        
        // Icons
        ICON_SEPARATOR:'\u00A0·\u00A0',
        ICON_CHECKED:'✓',
        ICON_UNCHECKED:'✗',
        ICON_CANCEL:'X',
        ICON_OPEN:'○',      // something still to do (a quest's objective: see CharacterSheet.js)
        ICON_DIR:'./img/icons/', // the icons (Lucide SVGs) buttons and the board use, by name
        // The pictures drawn on the board (see Sprites.js), by path under SPRITE_DIR, of the
        // SPRITE_EXT kind
        SPRITE_DIR:'./img/sprites/',
        SPRITE_EXT:'.webp',
        
        // What's kept in localStorage, under these keys (shared with TimeCorps on GitHub
        // Pages, so all start with "hc."): the preferences (Settings.js), the last character
        // made, whether the help's been seen, and, for tests, whether to start straight away
        // (App.js: quickStart). The saved game's kept in the browser's database, by its key
        // (see Persistence.js)
        STORAGE_KEYS:{
            save:'hc.save', prefs:'hc.prefs', character:'hc.character', helpSeen:'hc.helpSeen',
            quickStart:'hc.quickStart'
        },
        
        loadTxt: (url, callback) => {
            M.doFetch(url, {}, true,
                response => {
                    callback?.(true, response);
                },
                err => {
                    console.error('err', err);
                    callback?.(false, err);
                }
            );
        },
        
        wrapInStyledSpan: (txt, color, fontFamily, fontSize) => {
            let css = '';
            if (color) css += 'color:' + color + ';';
            if (fontFamily) css += 'font-family:' + fontFamily + ';';
            if (fontSize) css += 'font-size:' + fontSize + ';';
            return '<span style="' + css + '">' + txt + '</span>';
        },
        
        /*  A seeded pseudo-random number generator (mulberry32): a function returning numbers
            in [0, 1), the same sequence for the same 32-bit seed. */
        makeRng: seed => {
            let a = seed >>> 0;
            return () => {
                a = (a + 0x6D2B79F5) >>> 0;
                let t = a;
                t = Math.imul(t ^ (t >>> 15), t | 1);
                t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
                return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
            };
        },
        
        /*  A 32-bit hash of a string (FNV-1a), e.g. to make a seed for one part of a map. */
        hashString: str => {
            let h = 0x811C9DC5;
            for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 0x01000193);
            return h >>> 0;
        },
        
        /*  The pictures an "image" in the data names, as paths under SPRITE_DIR (see
            Sprites.js): v, {"name", "count"} (or true for {}: name id if not given; count, how
            many, numbered from 0 after an underscore, or one with no number if not given; tint,
            a color to wash them with, "#rrggbb", which ends each path: see Sprites.js), in
            dir ("creature/"); undefined or null for none ([]). Or null if v isn't one. */
        imagePaths: (v, dir, id) => {
            if (v === undefined || v === null) return [];
            const {name = id, count, tint} = v === true ? {} : pkg.hc.isObj(v) ? v : {name:null};
            if (typeof name !== 'string' || !name || !(count === undefined || (Number.isInteger(count) && count >= 1)) ||
                !(tint === undefined || /^#[0-9a-f]{6}$/i.test(tint))) {
                return null;
            }
            return (count === undefined ? [dir + name] : Array.from({length:count}, (_, i) => dir + name + '_' + i))
                .map(path => path + (tint ?? ''));
        },
        
        /*  One of paths (see imagePaths) for the thing whose id is id, always the same one: by
            a hash of its id. Null if there are none. */
        pickImage: (paths, id) => paths?.length ? paths[pkg.hc.hashString(String(id)) % paths.length] : null,
        
        /*  A new seed for a map: a random whole number below a million, easy to note down. */
        randomSeed: () => Math.floor(Math.random() * 1000000),
        
        /*  An animation time (ms, one of cfg.ANIM's) at the Animation speed preference. */
        animMs: ms => ms * 100 / pkg.hc.cfg.ANIM.speed,
        
        // Object Utility
        isObj: v => v !== null && typeof v === 'object' && !Array.isArray(v),
        
        // Math Utility
        isNatNum: v => Number.isInteger(v) && v >= 0,
        isIntOfAtLeast: (v, min=0) => Number.isInteger(v) && v >= min,
        isIntBetween: (v, min=0, max=Infinity) => Number.isInteger(v) && v >= min && v <= max,
        // v, kept from min to max
        clamp: (v, min, max) => Math.min(max, Math.max(min, v)),
        
        /*  The S-curve (a logistic): from 0 (x far below 0) to 1 (far above), 0.5 at x = 0,
                logistic(x, slope) = 1 / (1 + e^(-slope * x)).
            slope says how fast it rises: near 0 it climbs slope / 4 for each 1 of x, then
            flattens out toward 0 and 1, so x far past 0 gets ever less more. With slope 0.07
            (the hitChance and skillCheck rules' curve, times 100): 50% at x 0, 65% at 9,
            85% at 25, 95% at 42; the same below 0, the other way (35% at -9). */
        logistic: (x, slope = 1) => 1 / (1 + Math.exp(-slope * x)),
        
        /*  Where v ends up moving toward limit by t, each bit of t closing the same part of
            what's left of the gap (exponential approach),
                approach(v, limit, t) = limit - (limit - v) * e^(-t).
            It never gets past limit, only ever closer: t 1 closes 63% of the gap, 2 86%, 3
            95%. t below 0 opens the gap instead (away from limit). Used by drinking and
            eating (see Needs.consumedGain): a bit of a need's gain is worth more the
            emptier the need is, nothing at its max. */
        approach: (v, limit, t) => limit - (limit - v) * Math.exp(-t),
        
        // A whole number from min to max (both can come up), by rng (Math.random if not given)
        rollBetween: (min, max, rng=Math.random) => min + Math.floor(rng() * (max - min + 1)),
        // A d100 roll, from 1 to 100, by rng
        rollD100: rng => 1 + Math.floor(rng() * 100),
        // Whether id is a fine pick from list: one of it, or none if it's empty
        pickFits: (list, id) => list.length ? list.includes(id) : id == null,
        
        // Formatting
        // Text with its first letter a capital
        capitalize: text => String(text ?? '').replace(/^./, c => c.toUpperCase()),
        // Text to put in HTML, as it is
        escapeHtml: text => String(text ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c])),
        formatAp: ap => String(ap / AP_UNIT),
        // A range of whole numbers: "2–4", or "3" if it's one
        formatRange: ([min, max]) => min === max ? String(min) : min + '–' + max,
        // n with its sign: "+2", "−3" (a minus sign), "0"
        signed: n => n > 0 ? '+' + n : n < 0 ? '−' + -n : '0',
        formatXp: xp => String(xp / XP_UNIT),
        // A weight (grams) or a volume (cubic centimeters) in the Units preference's units,
        // e.g. "2.36 kg", "5.2 lb", "0.3 L", "0.08 gal"
        formatWeight: g => pkg.hc.cfg.UNITS === 'imperial' ?
            roughly(g / GRAMS_PER_POUND) + ' lb' : roughly(g / 1000) + ' kg',
        formatVolume: cm3 => pkg.hc.cfg.UNITS === 'imperial' ?
            roughly(cm3 / CM3_PER_GALLON) + ' gal' : roughly(cm3 / 1000) + ' L',
        // How a volume's typed (Maynard, 12-20: the Inventory's sentence, how much), in the
        // Units preference's units: {unit, cm3 (in one of it), step (the arrow keys')}: mL,
        // ten at a time, or US fluid ounces, one
        fineVolume: () => pkg.hc.cfg.UNITS === 'imperial' ? {unit:'fl oz', cm3:CM3_PER_GALLON / 128, step:1} :
            {unit:'mL', cm3:1, step:10},
        // A depth (millimeters), likewise: "8 mm", "40 cm", "1.6 in"; and a height (meters):
        // "1.2 m", "3.94 ft"
        formatDepth: mm => pkg.hc.cfg.UNITS === 'imperial' ? roughly(mm / MM_PER_INCH) + ' in' :
            mm < 10 ? roughly(mm) + ' mm' : roughly(mm / 10) + ' cm',
        formatHeight: m => pkg.hc.cfg.UNITS === 'imperial' ? roughly(m / M_PER_FOOT) + ' ft' : roughly(m) + ' m'
    };
})(window);
