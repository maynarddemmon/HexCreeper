(pkg => {
    'use strict';
    
    const M = myt,
        
        DOM_PARSER = new DOMParser(), // Used by stripMarkup
        
        // Localization
        {get:i18n} = (locale => {
            const I18N = M.I18N,
                getResource = I18N.getResource;
            I18N.setLocale(locale);
            
            for (const funcName of ['getOrdinal','concatenate']) {
                I18N[funcName] = getResource(funcName);
            }
            
            return I18N;
        })(LOCALE_KEY),
        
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
            
            fontFamilyMono:'SpaceMono, ui-monospace, monospace',
            
            colorHeaderBg:'var(--header-bg)',
            colorHeaderText:'var(--header-text)',
            colorPanel:'var(--dlg-bg)',
            colorMenu:'var(--menu-bg)',
            colorPanelHeader:'var(--dlg-header)',
            colorPanelFooter:'var(--dlg-footer)',
            colorText:'var(--ink)',
            colorTextMuted:'var(--muted)',
            colorBtn:'var(--core-dark)',
            colorAccent:'var(--core)',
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
        ITEM_GOLD:'gold_coin', // gold: found on the ground and on the fallen; placing a piece costs it
        ITEM_BANDAGE:'bandage', // what First Aid uses (see SkillUses.js)
        ITEM_LOCK_PICK:'lock_pick', // what Lockpicking uses
        // Where a piece can equip things (an item kind's equip.slot: see Items.js)
        EQUIP_SLOTS:['weapon', 'offhand', 'body', 'head', 'hands', 'feet'],
        MAX_INCREMENT:6, // the most a weapon's range increment can be, in hexes (see Attacks.js)
        
        // What your pieces need (see Needs.js)
        NEEDS:['thirst', 'hunger', 'fatigue'],
        
        // Status Effects (the ones the code uses: see Effects.js)
        EFFECT_EXHAUSTED:'exhausted',
        EFFECT_OFF_BALANCE:'off_balance', // after a fumble (see Combat.fumble)
        EFFECT_RALLYING:'rallying',
        EFFECT_RALLIED:'rallied',
        EFFECT_SETTLING:'settling',
        EFFECT_RESTING:'resting',
        EFFECT_NODDING_OFF:'nodding_off',
        EFFECT_SLEEPING:'sleeping',
        EFFECT_RESTLESS:'restless',
        EFFECT_WAKEFUL:'wakeful',
        MODIFIER_WEARINESS:'weariness',
        MODIFIER_CRITICAL:'critical', // what critical wounds take off HP's max (see Vitals.js: Wounds)
        DAMAGE_BLUDGEONING:'bludgeoning', // the damage type of a fall, and of HP lost to no other (see Damage.js)
        
        // Move Modes (see Movement.js)
        MOVE_MODES:['fixed', 'free', 'follow'],
        
        // Expression Vars
        VAR_XP,
        VAR_LEVEL,
        
        STAT_VARS: [VAR_LEVEL, ...STATS],
        // the sleep rules' (see Needs.sleepRule)
        SLEEP_VARS: [VAR_LEVEL, ...STATS, 'fatigue', 'lowerFatigue', 'upperFatigue'],
        // the cooldown rules' (see Needs.startCooldowns): turns rested and slept
        COOLDOWN_VARS: [VAR_LEVEL, ...STATS, 'restTurns', 'sleepTurns'],
        // the bloodAlcohol rule's (see Liquids.js: Bodies): alcohol and blood, in milliliters
        BLOOD_ALCOHOL_VARS: ['alcohol', 'blood'],
        // the alcoholBurn rule's: blood, and the piece's level and stats
        ALCOHOL_BURN_VARS: ['blood', VAR_LEVEL, ...STATS],
        // the bloodLoss rule's (see Liquids.js: Bodies): HP lost (or healed), the piece's max
        // HP, and its whole blood, in milliliters
        BLOOD_LOSS_VARS: ['hp', 'maxHp', 'blood'],
        // the climbCost, climbDifficulty and climbExhaustion rules' (see Terrain.js:
        // Heights): the meters a step climbs up, or down (one of them 0)
        CLIMB_VARS: ['up', 'down'],
        // the fallDamage rule's (see SkillUses.js: Climbing): the meters a piece falls
        FALL_VARS: ['height'],
        // the fallCushion rule's (see Liquids.fallCushion): how deep the liquid fallen into is
        // (m), and its density (water 1)
        FALL_CUSHION_VARS: ['depth', 'density'],
        // What wears an item (see model/Durability.js): the wearChance rule's (its kind's
        // chance, %; the DR of what it hit, and its own material's hardness; whether that's
        // a wall or floor, and its digging tool's work: 1 or 0), and the wearLoss rule's (a
        // roll of its kind's loss; and whether it's a fumble)
        WEAR_VARS: ['chance', 'hard', 'own', 'solid', 'tool'],
        WEAR_LOSS_VARS: ['loss', 'solid', 'tool', 'fumble'],
        WADE_VARS: ['depth'], // the wadeCost and swimCost rules': how deep the liquid is, a share of the piece's height
        SWIM_VARS: ['depth', 'load'], // the swimDifficulty rule's: as WADE_VARS, and the share of its most it carries
        // the currentPush rule's (see Liquids.currentStep): as WADE_VARS; how fast the current
        // runs (cells a turn); the liquid's density (water 1) and flow (how runny: water 1);
        // and how much the piece weighs, with what it carries (kg)
        CURRENT_VARS: ['depth', 'speed', 'density', 'flow', 'weight'],
        // the currentSpeed rule's (see Liquids.currentSpeed): how fast the flow moves the
        // liquid, cells a turn (what runs through a cell over how deep it is)
        CURRENT_SPEED_VARS: ['rate'],
        // the climbFallShare rule's (see SkillUses.fallHeight): how far a failed climb's
        // d100 roll was over its chance
        CLIMB_FALL_VARS: ['miss'],
        // the stepHeight rule's (see Terrain.stepHeightOf): how tall a piece is, in meters
        STEP_VARS: ['height'],
        // the trackedLiquid rule's (see Movement.pickUpTrack): the liquid lying where a
        // piece walks out of (mL), and how tall it is (meters)
        TRACK_VARS: ['ml', 'height'],
        // the eyeHeight rule's (see Sight.js): how tall a piece is, in meters
        EYE_VARS: ['height'],
        // the interactUp and interactDown rules' (see Terrain.reachOf): how tall a piece is,
        // in meters
        INTERACT_VARS: ['height'],
        // the highGround rule's (see Combat.hitChance): the meters an attacker stands above
        // its target (below: negative)
        HIGH_GROUND_VARS: ['height'],
        // the meleeHeightReach rule's (see Attacks.meleeReaches): the most hexes a piece's
        // melee reaches (its weapon's; 1 without one), and how tall it is, in meters
        MELEE_HEIGHT_VARS: ['reach', 'height'],
        // the reachCrowdingPenalty rule's (see Attacks.reachCrowdingAdj): the attacker's
        // accuracy, its skill's value with what it adds
        REACH_CROWDING_VARS: ['skill'],
        // the rangePenalty rule's (see Attacks.js): which range increment a target is in
        RANGE_VARS: ['rangeIncrement'],
        // the carryCapacity rule's (see Items.inventoryLimits): a piece's stats, and its
        // slots (its species', with its backgrounds' slotAdj: see Combat.slotsOf)
        CAPACITY_VARS: [VAR_LEVEL, ...STATS, 'slots'],
        // the misfitPenalty rule's (see Attacks.accuracyOf): how many points a piece's
        // stats are outside what its weapon requires
        MISFIT_VARS: ['misfit'],
        XP_VARS: [VAR_XP, 'rank', 'parentRank', VAR_LEVEL], // the parentXPShare and childXPBonus rules'
        MULTI_KILL_VARS: [VAR_XP, 'killCount', VAR_LEVEL], // the multiKillBonusXP rule's
        SKILL_LEVEL_VARS: [VAR_LEVEL], // the skillLevelXp rule's: a skill's level from its XP
        SKILL_VALUE_VARS: ['skill', 'ability', 'modifiers'], // the baseSkillValue rule's (see Skills.skillValue)
        DEFEND_VARS: ['stopped'], // the xpDefendStep rule's: how much of an attack was stopped
        // the accuracy and damage bonus rules' (see Skills.attackRule): a piece's level and
        // stats, and its attack's skill's level and value
        ATTACK_VARS: [VAR_LEVEL, ...STATS, 'skill', 'value'],
        DEFENSE_VARS: [VAR_LEVEL, ...STATS, 'dodge'], // the defense rule's: with its Dodge's value
        WORN_VARS: ['skill'], // the wornArmorBonus and wornDefenseBonus rules': a skill's level
        BOUGHT_VARS: ['earned'], // the skillBoughtMax rule's: a skill's level from its XP
        FAVORED_VARS: ['base', VAR_LEVEL], // the favoredSkillsByLevel rule's: how many a piece favored when made
        // the skillCheck rule's (see SkillUses.js): the skill's value, and the task's difficulty
        CHECK_VARS: ['value', 'difficulty'],
        USE_XP_VARS: ['difficulty', 'value', 'success'], // the useXp rule's: with the skill's value
        // the firstAidDifficulty rule's (see SkillUses.js): the wound's amount, and 1 if it's
        // critical (else 0)
        FIRST_AID_VARS: ['amount', 'crit'],
        // the firstAidBonus rule's: the healer's level and stats, and First Aid's level and value
        FIRST_AID_BONUS_VARS: [VAR_LEVEL, ...STATS, 'skill', 'value'],
        LOCK_VARS: ['skill'], // the lockPickBreak rule's: Lockpicking's level
        DAMAGE_VARS: ['min', 'max', 'roll', 'roll2'], // the damageRoll rule's
        // the critChance and fumbleChance rules' (see Combat.critOdds): the hit chance (in
        // %), and the attacker's luck less its target's (-100 to 100)
        CRIT_VARS: ['chance', 'luck'],
        // What an attack's roll comes to (see Combat.outcomeOf)
        OUTCOME_CRIT: 'crit',
        OUTCOME_HIT: 'hit',
        OUTCOME_MISS: 'miss',
        OUTCOME_FUMBLE: 'fumble',
        COST_VARS: ['coreLevel', 'maxLevel', 'levels'], // the cost rules': your core's level, your highest, and your pieces' together (see Game.costRule)
        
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
            FOOTER_HEIGHT:32,
            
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
            
            // Open ground's grid lines (see RenderTerrain.drawTerrain): only in sight, and none zoomed
            // out past this (a hex this many px across), where they'd crowd the board.
            GRID_MIN_SIZE:12,
            
            // Whether the combat log shows (a preference; K toggles it).
            COMBAT_LOG:true,
            
            // Whether the info panel lists the goals of the maps in play the selected piece
            // isn't on (a preference), as well as its own map's.
            OTHER_MAPS_GOALS:false,
            
            // Testing levels: ?testing=true in the page's address. The Maps dialog lists every
            // map, not only those a new game starts in (see data/init.json5: origin), so a
            // map that takes a while to reach can be tried straight away.
            TESTING:new URLSearchParams(globalThis.location?.search ?? '').get('testing') === 'true',
            
            // What weights and volumes are shown in (a preference): "metric" (kilograms and
            // liters) or "imperial" (pounds and US gallons). The game keeps them in grams
            // and cubic centimeters.
            UNITS:'metric',
            
            // Shadows (see RenderTerrain.drawTerrain), from one light: angle (degrees clockwise from
            // pointing right, so 90 is straight down), color, and length: how far a shadow
            // reaches, in hexes for each meter what casts it stands above where it falls (a
            // wall or a hole as high or as deep as it's drawn: see PERSPECTIVE).
            // data/environs.json5's "shadow" goes over these. on: whether they're drawn (a
            // preference); minSize: zoomed out past this (a hex this many px across), they
            // aren't (they'd hardly show).
            SHADOW:{
                on:true,
                minSize:12,
                angle:90,
                color:'#0003',
                length:0.35
            },
            
            // The board, drawn in perspective (see View.scaleAt): CAMERA, how high the camera
            // is over the ground you're looking at, in the view's diagonals (1: as high as the
            // view is across, corner to corner); CUT, what share of that height up the board is
            // cut off (a fifth: see View.cutZ), so walls, which go up to their map's ceiling,
            // show cut faces; and HOLE_DEPTH, how far below the ground a hole is drawn, in
            // meters (in the model it goes down to its map's bottom: see Terrain.js).
            PERSPECTIVE:{
                CAMERA:1,
                CUT:0.2,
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
                JUMP_MS:500,
                JUMP_GROW:0.35,
                BUMP_MS:250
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
            
            // Bubbles drifting on running water (see RenderTerrain.drawBubbles): whether
            // they're drawn (a preference), and how often the board's drawn again while
            // they're on the screen (ms; teleporters turning, the oftener).
            BUBBLES:{
                on:true,
                FRAME_MS:80
            },
            
            // Look //
            PIECE_R:0.25, // piece radius as a fraction of a cell
            CORE_BORDER:0.08, // your core's thick border; the core is bigger by this much
            RING_GAP:0.07, // the gap between a piece's edge and a ring around it (selection etc.)
            
            OWNERS:{
                player:{fill:'--core',  stroke:'--core-dark'},
                enemy: {fill:'--enemy', stroke:'--enemy-dark'},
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
            // its visionRadius rule's steps (of its stats: see Sight.visionOf), with the line between the two cell centers not
            // blocked by walls. Terrain stays shown once seen.
            VISION:{
                fog:true
            }
        },
        
        // Icons
        ICON_SEPARATOR:'\u00A0·\u00A0',
        ICON_CHECKED:'✓',
        ICON_UNCHECKED:'✗',
        ICON_CANCEL:'X',
        ICON_OPEN:'○',      // a goal not met yet, or a penalty not incurred
        ICON_ALERT:'!',     // a penalty incurred
        ICON_DIR:'./img/icons/', // the icons (Lucide SVGs) buttons and the board use, by name
        // The pictures drawn on the board (see Sprites.js), by path under SPRITE_DIR, of the
        // SPRITE_EXT kind
        SPRITE_DIR:'./img/sprites/',
        SPRITE_EXT:'.webp',
        
        // What's kept in localStorage, under these keys (shared with TimeCorps on GitHub
        // Pages, so all start with "hc."): the saved game (see Persistence.js), the
        // preferences (Settings.js), the last character made, whether the help's been seen,
        // and, for tests, whether to start straight away (App.js: quickStart)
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
        
        stripMarkup: str => str ? DOM_PARSER.parseFromString(str, 'text/html').body.textContent || '' : '',
        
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
            many, numbered from 0 after an underscore, or one with no number if not given), in
            dir ("creature/"); undefined or null for none ([]). Or null if v isn't one. */
        imagePaths: (v, dir, id) => {
            if (v === undefined || v === null) return [];
            const {name = id, count} = v === true ? {} : pkg.hc.isObj(v) ? v : {name:null};
            if (typeof name !== 'string' || !name || !(count === undefined || (Number.isInteger(count) && count >= 1))) {
                return null;
            }
            return count === undefined ? [dir + name] : Array.from({length:count}, (_, i) => dir + name + '_' + i);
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
        // A depth (millimeters), likewise: "8 mm", "40 cm", "1.6 in"; and a height (meters):
        // "1.2 m", "3.94 ft"
        formatDepth: mm => pkg.hc.cfg.UNITS === 'imperial' ? roughly(mm / MM_PER_INCH) + ' in' :
            mm < 10 ? roughly(mm) + ' mm' : roughly(mm / 10) + ' cm',
        formatHeight: m => pkg.hc.cfg.UNITS === 'imperial' ? roughly(m / M_PER_FOOT) + ' ft' : roughly(m) + ' m'
    };
})(window);
