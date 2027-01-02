JS.Packages(file => {
    const HC_ROOT = globalThis.HC_ROOT ?? '',
        COMPONENT_ROOT = HC_ROOT + 'component/',
        MODEL_ROOT = HC_ROOT + 'model/',
        MAP_ROOT = MODEL_ROOT + 'map/',
        MAP_TILE_ROOT = MAP_ROOT + 'tile/',
        MAP_SPAWN_ROOT = MAP_ROOT + 'spawn/',
        MAP_ENEMY_AI_ROOT = MAP_ROOT + 'enemy_ai/',
        TILE_ROOT = MODEL_ROOT + 'tile/',
        VIEW_ROOT = HC_ROOT + 'view/',
        CONTROL_ROOT = HC_ROOT + 'control/';
    
    file(HC_ROOT + 'hc.js').provides('hc','hc.theme','hc.cfg',
        'hc.AP_UNIT','hc.XP_UNIT','hc.STATS','hc.CHARACTER_NAME_MAX','hc.CHARACTER_DESCRIPTION_MAX','hc.ITEM_GOLD','hc.ITEM_BANDAGE','hc.ITEM_LOCK_PICK','hc.MAX_INCREMENT',
        'hc.NEEDS','hc.VITAL_UNIT',
        'hc.EFFECT_EXHAUSTED','hc.EFFECT_PINNED','hc.EFFECT_RALLYING','hc.EFFECT_RALLIED','hc.EFFECT_VAULTED','hc.EFFECT_SETTLING','hc.EFFECT_RESTING',
        'hc.EFFECT_NODDING_OFF','hc.EFFECT_SLEEPING','hc.EFFECT_RESTLESS','hc.EFFECT_WAKEFUL','hc.EFFECT_PRONE','hc.EFFECT_FOCUSING',
        'hc.MODIFIER_WEARINESS','hc.MODIFIER_WASTED','hc.SKILL_LUCK','hc.SKILL_DODGE','hc.SKILL_THROWING','hc.SKILL_UNARMED','hc.SKILL_FIRST_AID','hc.SKILL_LOCKPICKING',
        'hc.SKILL_BUTCHERING','hc.SKILL_HARVESTING','hc.SKILL_CLIMBING','hc.SKILL_SWIMMING','hc.SKILL_WEAPONSMITHING',
        'hc.SKILL_ARMORSMITHING','hc.SKILL_LEATHERWORKING','hc.SKILL_TINKERING','hc.SKILL_HAGGLE','hc.SKILL_INFLUENCE','hc.SKILL_STEALTH','hc.SKILL_PERCEPTION',
        'hc.PARENT_DEATHS',
        'hc.VAR_XP','hc.VAR_LEVEL','hc.STAT_VARS',
        'hc.FIXTURE_TYPES','hc.FIXTURE_HEAL','hc.FIXTURE_HARM','hc.FIXTURE_FEATURE',
        'hc.TERRAIN_STEPS_PER_METER','hc.TERRAIN_BOTTOM','hc.TERRAIN_CEILING','hc.TERRAIN_CELL_AREA'
    );
    
    file(HC_ROOT + '../../lib/json5.min.js').provides('JSON5');
    
    
    // Component //
    file(COMPONENT_ROOT + 'Misc.js').provides(
        'hc.WideView','hc.Spacer','hc.Panel','hc.LabeledValue','hc.Bar'
    ).requires('hc.theme');
    file(COMPONENT_ROOT + 'Btn.js').provides(
        'hc.Btn','hc.UnderlineBtn','hc.TabBtn','hc.SquareBtn','hc.IconBtn','hc.ToggleBtn','hc.ToggleIconBtn'
    ).requires('hc.theme');
    file(COMPONENT_ROOT + 'Grid.js').provides('hc.Grid','hc.GridCell','hc.GridHeading','hc.GridRowView','hc.GridWideRow')
        .requires('hc.Btn','hc.theme');
    file(COMPONENT_ROOT + 'Dialogs.js').provides(
        'hc.dialogUtil','hc.ModalDialog','hc.AckDialog','hc.ConfirmDialog','hc.ThreeColFooter'
    ).requires('hc.IconBtn','hc.UnderlineBtn','hc.Spacer','hc.WideView','hc.Panel');
    
    
    // Model //
    file(MODEL_ROOT + 'Grid.js').provides('hc.hex','hc.makeChunks','hc.hexDist','hc.cellKey','hc.keyCell').requires('hc.cfg');
    file(MODEL_ROOT + 'PieceTypes.js').provides('hc.PIECE_TYPES').requires('hc.hex');
    file(MODEL_ROOT + 'Movement.js').provides('hc.Movement').requires('hc.hex','hc.EFFECT_EXHAUSTED','hc.EFFECT_PINNED','hc.Parts');
    file(MODEL_ROOT + 'Navigation.js').provides('hc.Navigation').requires('hc.hex','hc.cfg','hc.FIXTURE_HEAL');
    file(MODEL_ROOT + 'Follow.js').provides('hc.Follow').requires('hc');
    file(MODEL_ROOT + 'AutoFight.js').provides('hc.AutoFight').requires('hc');
    file(MODEL_ROOT + 'Boons.js').provides('hc.Boons','hc.boonTraits','hc.boonSized').requires('hc');
    file(MODEL_ROOT + 'Expr.js').provides('hc.expr').requires('hc');
    file(MODEL_ROOT + 'Quests.js').provides('hc.quests','hc.Quests').requires('hc.expr','hc.dayOf');
    file(MODEL_ROOT + 'Talks.js').provides('hc.personae','hc.Talks').requires('hc.quests','hc.check');
    file(MODEL_ROOT + 'Attrs.js').provides('hc.attrs').requires('hc');
    
    file(MODEL_ROOT + 'Check.js').provides('hc.check').requires('hc');
    file(MODEL_ROOT + 'Parts.js').provides('hc.Parts').requires('hc');
    
    // Tile
    file(TILE_ROOT + 'Subtypes.js').provides('hc.Subtypes').requires('hc','hc.check');
    file(TILE_ROOT + 'Solids.js').provides('hc.solids','hc.surfaces','hc.defineShadow','hc.defineSurfaceMixes','hc.surfaceMix',
        'hc.surfaceMixOptions','hc.surfaceFor').requires('hc.Subtypes','hc.cfg','hc.parseBurnable');
    file(MODEL_ROOT + 'Daytime.js').provides('hc.defineDay','hc.tintOf','hc.dayOf','hc.dayText','hc.skyOf').requires('hc');
    file(TILE_ROOT + 'FixtureKinds.js').provides('hc.fixtures','hc.variantOf','hc.fixtureOptions','hc.glowLevel','hc.parsePlacedFixtures','hc.SPAWNER_VARS','hc.SPAWN_XP_VARS').requires(
        'hc.parseDischarge','hc.parseKeeper','hc.parseBlows','hc.parseLifts','hc.signs','hc.Subtypes','hc.solids','hc.itemKinds','hc.Decayable'
    );
    file(TILE_ROOT + 'Fixtures.js').provides('hc.Fixtures').requires('hc.fixtures','hc.Parts','hc.Decayable','hc.Schedule');
    
    // Map
    file(MAP_ROOT + 'MapComponent.js').provides('hc.MapComponent').requires('hc.attrs');
    file(MAP_ROOT + 'DataCheck.js').provides('hc.checkData').requires('hc.FIXTURE_TYPES','hc.ITEM_GOLD','hc.warnTraits','hc.warnSkills','hc.boonTraits','hc.traitsRequired');
    file(MAP_ROOT + 'Maps.js').provides('hc.maps').requires('hc.cfg','hc.parseElevators','hc.parseLightsOf','hc.parseTrails','hc.quests','hc.personae','hc.defineDay','hc.checkData','hc.litter','hc.parseVeins','hc.recipes','hc.crafts','hc.hides','hc.traits','hc.checkTraitLoops','hc.checkTraitLiquids','hc.dolls','hc.Slots','hc.durability','hc.qualities','JSON5','hc.bridges','hc.solids','hc.Fixtures','hc.gases','hc.effects','hc.gods','hc.damageTypes','hc.items','hc.Items','hc.defineSkills','hc.defineEnemies','hc.settings','hc.ProximityTileGenerator','hc.CavernsTileGenerator','hc.LayoutTileGenerator','hc.PassagesTileGenerator','hc.layoutKit','hc.ProximitySpawnGenerator','hc.SquadAI');
    file(MAP_ROOT + 'Generators.js').provides('hc.TileGenerator','hc.SpawnGenerator').requires('hc.MapComponent','hc.enemyTrees','hc.hex','hc.hexDist');
    
    // Map Spawn Generators
    file(MAP_SPAWN_ROOT + 'ProximitySpawnGenerator.js').provides('hc.ProximitySpawnGenerator').requires('hc.SpawnGenerator','hc.hexDist');
    file(MAP_SPAWN_ROOT + 'CavernsSpawnGenerator.js').provides('hc.CavernsSpawnGenerator').requires('hc.SpawnGenerator','hc.hexDist','hc.attrs','hc.enemies');
    file(MAP_SPAWN_ROOT + 'LocalizedSpawnGenerator.js').provides('hc.LocalizedSpawnGenerator').requires('hc.SpawnGenerator','hc.hex','hc.hexDist','hc.attrs','hc.SPAWNER_VARS','hc.SPAWN_XP_VARS','hc.XP_UNIT');
    
    // Map Tile Generators
    file(MAP_TILE_ROOT + 'ProximityTileGenerator.js').provides('hc.ProximityTileGenerator').requires('hc.TileGenerator','hc.makeChunks','hc.solids','hc.Fixtures','hc.hexDist','hc.ITEM_GOLD','hc.TERRAIN_BOTTOM','hc.TERRAIN_CEILING');
    // (The caverns: what their parts share, their layout, streams and cells, and the generator)
    file(MAP_TILE_ROOT + 'CavernsKit.js').provides('hc.cavernsKit').requires('hc.hex');
    file(MAP_TILE_ROOT + 'CavernsLayout.js').provides('hc.CavernsLayout').requires('hc.cavernsKit','hc.attrs');
    file(MAP_TILE_ROOT + 'CavernsStreams.js').provides('hc.CavernsStreams').requires(
        'hc.cavernsKit','hc.TERRAIN_STEPS_PER_METER'
    );
    file(MAP_TILE_ROOT + 'CavernsLakes.js').provides('hc.CavernsLakes').requires(
        'hc.cavernsKit','hc.hexDist','hc.TERRAIN_STEPS_PER_METER'
    );
    file(MAP_TILE_ROOT + 'CavernsShelves.js').provides('hc.CavernsShelves').requires('hc.cavernsKit','hc.hexDist','hc.TERRAIN_STEPS_PER_METER');
    file(MAP_TILE_ROOT + 'CavernsPerches.js').provides('hc.CavernsPerches').requires('hc.cavernsKit','hc.hexDist','hc.TERRAIN_STEPS_PER_METER');
    file(MAP_TILE_ROOT + 'CavernsWinds.js').provides('hc.CavernsWinds').requires('hc.cavernsKit','hc.attrs','hc.hexDist','hc.Fixtures','hc.TERRAIN_STEPS_PER_METER');
    file(MAP_TILE_ROOT + 'CavernsCells.js').provides('hc.CavernsCells').requires(
        'hc.cavernsKit','hc.attrs','hc.hexDist','hc.Fixtures','hc.ITEM_GOLD','hc.Parts','hc.layoutKit'
    );
    file(MAP_TILE_ROOT + 'CavernsLayouts.js').provides('hc.CavernsLayouts').requires('hc.cavernsKit','hc.attrs','hc.hexDist','hc.layoutKit');
    // (Passages: their plan, and the map made of them)
    file(MAP_TILE_ROOT + 'PassagesPlan.js').provides('hc.PassagesPlan').requires('hc.hex','hc.hexDist');
    file(MAP_TILE_ROOT + 'PassagesTileGenerator.js').provides('hc.PassagesTileGenerator').requires('hc.TileGenerator','hc.PassagesPlan','hc.solids','hc.Fixtures','hc.ITEM_GOLD','hc.TERRAIN_BOTTOM','hc.TERRAIN_CEILING','hc.TERRAIN_STEPS_PER_METER');
    // (Layouts, laid out by hand: what a map laid out and one placed share; a map laid out)
    file(MAP_TILE_ROOT + 'LayoutKit.js').provides('hc.layoutKit').requires('hc.hex','hc.solids','hc.Fixtures','hc.Items','hc.enemyTrees','hc.TERRAIN_STEPS_PER_METER');
    file(MAP_TILE_ROOT + 'LayoutTileGenerator.js').provides('hc.LayoutTileGenerator').requires('hc.TileGenerator','hc.layoutKit','hc.solids','hc.Fixtures','hc.TERRAIN_BOTTOM','hc.TERRAIN_CEILING');
    file(MAP_TILE_ROOT + 'CavernsTileGenerator.js').provides('hc.CavernsTileGenerator').requires('hc.TileGenerator','hc.makeChunks','hc.solids','hc.Fixtures','hc.ITEM_GOLD','hc.TERRAIN_BOTTOM','hc.TERRAIN_CEILING','hc.Parts','hc.CavernsLayout','hc.CavernsStreams','hc.CavernsLakes','hc.CavernsShelves','hc.CavernsPerches','hc.CavernsWinds','hc.CavernsCells','hc.CavernsLayouts','hc.layoutKit','hc.expr');
    
    // Map EnemyAI Generators
    file(MAP_ENEMY_AI_ROOT + 'EnemyAI.js').provides('hc.EnemyAI').requires('hc.MapComponent');
    file(MAP_ENEMY_AI_ROOT + 'SquadAI.js').provides('hc.SquadAI').requires('hc.EnemyAI','hc.hex','hc.PIECE_TYPES');
    
    file(MODEL_ROOT + 'Effects.js').provides('hc.Effects','hc.effects').requires(
        'hc.parseWastes',
        'hc.Subtypes','hc.STATS','hc.EFFECT_SETTLING','hc.EFFECT_NODDING_OFF'
    );
    file(MODEL_ROOT + 'Liquids.js').provides('hc.Liquids','hc.liquids').requires(
        'hc.check','hc.Parts','hc.attrs','hc.items','hc.effects','hc.species'
    );
    file(MODEL_ROOT + 'Vaulting.js').provides('hc.Vaulting').requires('hc.hex','hc.EFFECT_VAULTED');
    file(MODEL_ROOT + 'Swimming.js').provides('hc.Swimming').requires(
        'hc.liquids','hc.Parts','hc.hex','hc.SKILL_SWIMMING'
    );
    file(MODEL_ROOT + 'Bodies.js').provides('hc.Bodies').requires(
        'hc.liquids','hc.Parts','hc.effects','hc.species',
        'hc.EFFECT_SETTLING','hc.EFFECT_RESTING','hc.EFFECT_NODDING_OFF','hc.EFFECT_SLEEPING'
    );
    file(MODEL_ROOT + 'TraitPoints.js').provides('hc.TraitPoints','hc.isTraitRequires','hc.traitsRequired').requires('hc.STATS');
    file(MODEL_ROOT + 'Traits.js').provides('hc.Traits','hc.traits','hc.isTraitList','hc.warnTraits','hc.traitAttrChecks','hc.composeAttrs','hc.isStatRange','hc.parseTrait','hc.traitById','hc.expandTraits','hc.checkTraitLoops','hc.checkTraitLiquids').requires(
        'hc.Subtypes','hc.check','hc.Damage','hc.STATS','hc.Slots','hc.isTraitRequires'
    );
    file(MODEL_ROOT + 'Characters.js').provides('hc.Characters','hc.species','hc.backgrounds','hc.enemies').requires(
        'hc.qualities','hc.Subtypes','hc.Damage','hc.Items','hc.isTraitList','hc.traitAttrChecks','hc.composeAttrs','hc.isStatRange','hc.parseTrait','hc.traitById','hc.expandTraits'
    );
    file(MODEL_ROOT + 'Combat.js').provides('hc.Combat').requires(
        'hc.EFFECT_EXHAUSTED','hc.EFFECT_PINNED','hc.EFFECT_RALLYING','hc.EFFECT_RALLIED','hc.SKILL_LUCK','hc.SKILL_DODGE'
    );
    file(MODEL_ROOT + 'SkillUses.js').provides('hc.SkillUses').requires(
        'hc.ITEM_LOCK_PICK','hc.SKILL_FIRST_AID','hc.SKILL_LOCKPICKING','hc.SKILL_BUTCHERING','hc.SKILL_HARVESTING',
        'hc.SKILL_CLIMBING'
    );
    file(MODEL_ROOT + 'Skills.js').provides(
        'hc.Skills','hc.skills','hc.defineSkills','hc.skillGroups','hc.subcategorySkill','hc.needsSkill','hc.warnSkills'
    ).requires(
        'hc.Subtypes','hc.attrs','hc.STAT_VARS','hc.SKILL_LUCK','hc.SKILL_THROWING','hc.SKILL_UNARMED'
    );
    file(MODEL_ROOT + 'NumericStat.js').provides('hc.NumericStat','hc.AbsoluteMaxModifier').requires('hc.VITAL_UNIT');
    file(MODEL_ROOT + 'Damage.js').provides('hc.Damage','hc.damageTypes').requires('hc.Subtypes','hc.attrs','hc.STAT_VARS');
    file(MODEL_ROOT + 'Vitals.js').provides('hc.Vitals').requires('hc.NumericStat','hc.NEEDS','hc.VITAL_UNIT','hc.Damage');
    file(MODEL_ROOT + 'Needs.js').provides('hc.Needs').requires(
        'hc.NEEDS','hc.VITAL_UNIT','hc.NumericStat',
        'hc.EFFECT_SETTLING','hc.EFFECT_RESTING','hc.EFFECT_RALLYING','hc.EFFECT_RALLIED',
        'hc.EFFECT_NODDING_OFF','hc.EFFECT_SLEEPING','hc.EFFECT_RESTLESS','hc.EFFECT_WAKEFUL','hc.EFFECT_FOCUSING',
        'hc.MODIFIER_WEARINESS'
    );
    file(MODEL_ROOT + 'Schedule.js').provides('hc.Schedule').requires('hc');
    file(MODEL_ROOT + 'Decayable.js').provides('hc.Decayable').requires('hc.Subtypes','hc.Schedule');
    file(MODEL_ROOT + 'Dolls.js').provides('hc.Dolls','hc.dolls','hc.Slots').requires('hc.Subtypes');
    file(MODEL_ROOT + 'Items.js').provides('hc.Items').requires('hc.itemKinds','hc.STATS','hc.ITEM_GOLD','hc.Decayable','hc.attrs');
    file(MODEL_ROOT + 'ItemKinds.js').provides('hc.items','hc.itemKinds','hc.groundIconCount','hc.GROUND_ICONS').requires(
        'hc.qualities','hc.Subtypes','hc.solids','hc.STATS','hc.MAX_INCREMENT','hc.Decayable','hc.Slots','hc.attrs','hc.STAT_VARS',
        'hc.parseBurns','hc.parseBurnable','hc.parseLights','hc.parseLit','hc.parseInfects','hc.parseCooks'
    );
    file(MODEL_ROOT + 'Equipment.js').provides('hc.Equipment').requires('hc.Items','hc.Slots','hc.ITEM_GOLD');
    file(MODEL_ROOT + 'Reach.js').provides('hc.Reach').requires('hc.Items','hc.ITEM_GOLD');
    file(MODEL_ROOT + 'Eating.js').provides('hc.Eating').requires('hc.Items','hc.VITAL_UNIT','hc.STAT_VARS','hc.attrs');
    file(MODEL_ROOT + 'Flasks.js').provides('hc.Flasks').requires('hc.Items');
    file(MODEL_ROOT + 'Enemies.js').provides('hc.enemyGroups','hc.defineEnemies','hc.enemyTrees').requires(
        'hc.Subtypes','hc.enemies','hc.PARENT_DEATHS','hc.warnTraits'
    );
    file(MODEL_ROOT + 'Terrain.js').provides('hc.Terrain').requires('hc.cfg','hc.hex','hc.hexDist','hc.Parts');
    file(MODEL_ROOT + 'Flow.js').provides('hc.Flow').requires('hc.hex','hc.keyCell','hc.Parts');
    file(MODEL_ROOT + 'Ailments.js').provides('hc.Ailments','hc.parseWastes','hc.parseInfects').requires(
        'hc.NumericStat','hc.attrs','hc.NEEDS','hc.STAT_VARS','hc.MODIFIER_WASTED'
    );
    file(MODEL_ROOT + 'Fires.js').provides('hc.Fires','hc.parseBurnable').requires('hc.check','hc.TERRAIN_CELL_AREA');
    file(MODEL_ROOT + 'Lighting.js').provides('hc.Lighting','hc.parseLights','hc.parseLit').requires('hc.check','hc.TERRAIN_CELL_AREA');
    file(MODEL_ROOT + 'Cooking.js').provides('hc.Cooking','hc.parseCooks','hc.isCooking').requires('hc.check');
    file(MODEL_ROOT + 'Recipes.js').provides('hc.Recipes','hc.recipes').requires('hc.Subtypes','hc.check','hc.Cooking');
    file(MODEL_ROOT + 'Crafts.js').provides('hc.Crafts','hc.crafts').requires('hc.hides','hc.Subtypes','hc.check','hc.Items');
    file(MODEL_ROOT + 'Gases.js').provides('hc.Gases','hc.gases').requires('hc.Subtypes','hc.TERRAIN_CELL_AREA','hc.Parts');
    file(MODEL_ROOT + 'Light.js').provides('hc.Light').requires('hc.skyOf','hc.hex','hc.cfg');
    file(MODEL_ROOT + 'Sight.js').provides('hc.Sight').requires('hc.skyOf','hc.cfg','hc.hex','hc.hexDist','hc.STATS','hc.NEEDS');
    file(MODEL_ROOT + 'Links.js').provides('hc.Links').requires('hc.hexDist');
    file(MODEL_ROOT + 'Saving.js').provides('hc.Saving').requires('hc.check','hc.PIECE_TYPES','hc.FIXTURE_TYPES');
    file(MODEL_ROOT + 'Animation.js').provides('hc.Animation').requires('hc.cfg');
    file(MODEL_ROOT + 'Attacks.js').provides('hc.Attacks').requires('hc.hexDist','hc.SKILL_DODGE','hc.Items','hc.attrs');
    file(MODEL_ROOT + 'AutoEat.js').provides('hc.AutoEat').requires('hc.cfg');
    file(MODEL_ROOT + 'Collect.js').provides('hc.Collect').requires('hc.hex','hc.ITEM_GOLD');
    file(MODEL_ROOT + 'Absorbents.js').provides('hc.Absorbents').requires('hc.items','hc.liquids','hc.Parts');
    file(MODEL_ROOT + 'Verbs.js').provides('hc.Verbs').requires('hc');
    file(MODEL_ROOT + 'Digging.js').provides('hc.Digging').requires('hc.solids','hc.TERRAIN_STEPS_PER_METER');
    file(MODEL_ROOT + 'Heat.js').provides('hc.Heat').requires('hc');
    file(MODEL_ROOT + 'Knockback.js').provides('hc.Knockback').requires('hc.hex','hc.Damage');
    file(MODEL_ROOT + 'Lamps.js').provides('hc.Lamps','hc.parseBurns').requires('hc.check');
    file(MODEL_ROOT + 'Gusts.js').provides('hc.Gusts','hc.parseGusts').requires('hc.hex','hc.TERRAIN_STEPS_PER_METER');
    file(MODEL_ROOT + 'Signs.js').provides('hc.signs','hc.Signs').requires('hc.check');
    file(MODEL_ROOT + 'Winds.js').provides('hc.Winds','hc.parseBlows','hc.parseLifts').requires('hc.hex','hc.check');
    file(MODEL_ROOT + 'Discharges.js').provides('hc.Discharges','hc.parseDischarge').requires('hc.check','hc.Damage','hc.Schedule');
    file(MODEL_ROOT + 'Harms.js').provides('hc.Harms').requires('hc.Damage','hc.attrs','hc.STAT_VARS');
    file(MODEL_ROOT + 'Risks.js').provides('hc.Risks').requires('hc.FIXTURE_HARM','hc.SKILL_SWIMMING','hc.Parts');
    file(MODEL_ROOT + 'Prone.js').provides('hc.Prone').requires('hc.EFFECT_PRONE','hc.Parts','hc.items');
    file(MODEL_ROOT + 'Durability.js').provides('hc.Durability','hc.durability').requires('hc.check');
    file(MODEL_ROOT + 'Hides.js').provides('hc.Hides','hc.hides').requires('hc.check','hc.Damage','hc.items');
    file(MODEL_ROOT + 'Quality.js').provides('hc.Quality','hc.qualities').requires('hc.check');
    file(MODEL_ROOT + 'Repair.js').provides('hc.Repair').requires(
        'hc.durability','hc.SKILL_WEAPONSMITHING','hc.SKILL_ARMORSMITHING','hc.SKILL_LEATHERWORKING','hc.SKILL_TINKERING'
    );
    file(MODEL_ROOT + 'Bound.js').provides('hc.Bound').requires('hc.quests');
    file(MODEL_ROOT + 'Secrets.js').provides('hc.secrets','hc.Secrets').requires('hc.quests','hc.solids','hc.fixtures','hc.SKILL_PERCEPTION');
    file(MODEL_ROOT + 'Slides.js').provides('hc.Slides','hc.slides').requires('hc.hex','hc.SKILL_CLIMBING','hc.cfg');
    file(MODEL_ROOT + 'Hauling.js').provides('hc.Hauling').requires('hc.hex');
    file(MODEL_ROOT + 'Ladders.js').provides('hc.Ladders').requires('hc.hex');
    file(MODEL_ROOT + 'Beds.js').provides('hc.Beds').requires('hc.hex');
    file(MODEL_ROOT + 'Elevators.js').provides('hc.Elevators','hc.parseElevators','hc.elevatorsOf').requires('hc.TERRAIN_STEPS_PER_METER');
    // (Praying, gods and altars: Maynard, 12-20)
    file(MODEL_ROOT + 'Prayer.js').provides('hc.Prayer','hc.gods').requires('hc.Subtypes','hc.Schedule','hc.EFFECT_FOCUSING');
    file(MODEL_ROOT + 'People.js').provides('hc.People').requires('hc');
    file(MODEL_ROOT + 'Wander.js').provides('hc.Wander').requires('hc');
    file(MODEL_ROOT + 'Keepers.js').provides('hc.Keepers','hc.parseKeeper').requires('hc.crafts','hc.hides','hc.Items','hc.ITEM_GOLD','hc.SKILL_HAGGLE','hc.check');
    file(MODEL_ROOT + 'Recruits.js').provides('hc.Recruits').requires('hc.ITEM_GOLD','hc.SKILL_HAGGLE','hc.SKILL_INFLUENCE','hc.XP_UNIT');
    file(MODEL_ROOT + 'Trade.js').provides('hc.Trade').requires('hc.ITEM_GOLD','hc.SKILL_HAGGLE','hc.XP_UNIT');
    file(MODEL_ROOT + 'Bridges.js').provides('hc.bridges').requires('hc.check','hc.hex');
    file(MODEL_ROOT + 'Teleporters.js').provides('hc.teleporters').requires('hc.check','hc.hex');
    file(MODEL_ROOT + 'MapCells.js').provides('hc.MapCells').requires('hc.cfg');
    file(MODEL_ROOT + 'GameMap.js').provides('hc.GameMap','hc.World').requires('hc.settings','hc.elevatorsOf','hc.bridges','hc.teleporters','hc.MapCells');
    file(MODEL_ROOT + 'Stealth.js').provides('hc.Stealth').requires('hc.SKILL_STEALTH','hc.SKILL_PERCEPTION','hc.ITEM_GOLD','hc.XP_UNIT');
    file(MODEL_ROOT + 'Veins.js').provides('hc.Veins','hc.parseVeins').requires('hc.hex','hc.attrs','hc.solids','hc.TERRAIN_STEPS_PER_METER');
    file(MODEL_ROOT + 'CaveLights.js').provides('hc.CaveLights','hc.parseLightsOf').requires('hc.hex','hc.fixtures');
    file(MODEL_ROOT + 'Litter.js').provides('hc.Litter','hc.litter').requires('hc');
    file(MODEL_ROOT + 'Trails.js').provides('hc.Trails','hc.parseTrails').requires('hc');
    file(MODEL_ROOT + 'Devourers.js').provides('hc.Devourers').requires('hc.ITEM_GOLD');
    file(MODEL_ROOT + 'Spawners.js').provides('hc.Spawners').requires('hc.LocalizedSpawnGenerator');
    file(MODEL_ROOT + 'Game.js').provides('hc.Game').requires('hc.GameMap','hc.Quests','hc.Bound','hc.Secrets','hc.Slides','hc.Hauling','hc.Ladders','hc.Beds','hc.Elevators','hc.Light','hc.CaveLights','hc.Talks','hc.Wander','hc.hex','hc.PARENT_DEATHS','hc.Attacks','hc.Stealth','hc.Devourers','hc.Keepers','hc.Hides','hc.Litter','hc.Trails','hc.Veins','hc.Spawners','hc.Collect','hc.AutoEat','hc.Absorbents','hc.Verbs','hc.Digging','hc.Prone','hc.Harms','hc.Heat','hc.Knockback','hc.Winds','hc.Signs','hc.Discharges','hc.Gusts','hc.Lamps','hc.Lighting','hc.Ailments','hc.Cooking','hc.Recipes','hc.Crafts','hc.Risks','hc.Durability','hc.Quality','hc.Repair','hc.Prayer','hc.Trade','hc.People','hc.Recruits','hc.PIECE_TYPES','hc.Terrain','hc.Sight','hc.Links','hc.Saving','hc.Animation','hc.Movement','hc.Vaulting','hc.Navigation','hc.Follow','hc.AutoFight','hc.Boons','hc.Characters','hc.Combat','hc.Skills','hc.SkillUses','hc.solids','hc.Fixtures','hc.Effects','hc.Liquids','hc.Swimming','hc.Bodies','hc.Flow','hc.Gases','hc.Items','hc.Equipment','hc.Reach','hc.Eating','hc.Flasks','hc.Vitals','hc.Needs','hc.Schedule','hc.Decayable','hc.Traits','hc.TraitPoints','hc.Dolls','hc.settings','hc.ProximityTileGenerator','hc.CavernsTileGenerator','hc.LayoutTileGenerator','hc.PassagesTileGenerator','hc.ProximitySpawnGenerator','hc.CavernsSpawnGenerator','hc.SquadAI');
    file(MODEL_ROOT + 'Settings.js').provides('hc.settings').requires(
        'hc.cfg','hc.attrs','hc.STATS','hc.NEEDS','hc.VAR_XP','hc.VAR_LEVEL','hc.STAT_VARS'
    );
    file(MODEL_ROOT + 'Persistence.js').provides('hc.PersistenceManager').requires('hc.Game');
    
    
    // View //
    file(VIEW_ROOT + 'Sprites.js').provides('hc.sprites').requires('hc');
    file(VIEW_ROOT + 'View.js').provides('hc.view').requires('hc.Game','hc.settings','hc.sprites');
    // (The board's drawing: what's shared, what stands on a cell, the terrain, then the rest)
    file(VIEW_ROOT + 'RenderKit.js').provides('hc.renderKit').requires('hc.view');
    file(VIEW_ROOT + 'RenderCells.js').provides('hc.renderCells').requires('hc.renderKit');
    file(VIEW_ROOT + 'RenderTerrain.js').provides('hc.renderTerrain').requires('hc.renderCells');
    file(VIEW_ROOT + 'RenderShaders.js').provides('hc.renderShaders').requires('hc.renderTerrain');
    file(VIEW_ROOT + 'RenderAir.js').provides('hc.renderAir').requires('hc.renderShaders');
    file(VIEW_ROOT + 'RenderGL.js').provides('hc.glBoard').requires('hc.renderAir');
    file(VIEW_ROOT + 'RenderMarks.js').provides('hc.renderMarks').requires('hc.renderKit');
    file(VIEW_ROOT + 'RenderLinks.js').provides('hc.renderLinks').requires('hc.renderKit');
    file(VIEW_ROOT + 'RenderPieces.js').provides('hc.renderPieces').requires('hc.renderKit');
    file(VIEW_ROOT + 'RenderEffects.js').provides('hc.renderEffects').requires('hc.renderPieces');
    file(VIEW_ROOT + 'Render.js').provides('hc.view.render').requires(
        'hc.glBoard','hc.renderMarks','hc.renderLinks','hc.renderPieces','hc.renderEffects'
    );
    file(VIEW_ROOT + 'GameView.js').provides('hc.GameView').requires('hc.view.render','hc.LabeledValue');
    file(VIEW_ROOT + 'StatusText.js').provides('hc.statusText').requires('hc.view','hc.liquids','hc.theme');
    file(VIEW_ROOT + 'InfoPanel.js').provides('hc.InfoPanel').requires('hc.view','hc.Btn','hc.statusText','hc.logText');
    file(VIEW_ROOT + 'SheetRows.js').provides('hc.describePiece').requires('hc.view','hc.statusText','hc.logText');
    file(VIEW_ROOT + 'BoardModes.js').provides('hc.boardModes').requires('hc.view');
    file(VIEW_ROOT + 'LogText.js').provides('hc.logText').requires('hc.VAR_XP','hc.VAR_LEVEL','hc.boonSized');
    file(VIEW_ROOT + 'SettingsDialog.js').provides('hc.SettingsDialog','hc.SettingsList').requires(
        'hc.AckDialog','hc.settings','hc.ToggleBtn','hc.IconBtn','hc.WideView'
    );
    file(VIEW_ROOT + 'MapsDialog.js').provides('hc.MapsDialog').requires(
        'hc.AckDialog','hc.maps','hc.UnderlineBtn','hc.WideView'
    );
    file(VIEW_ROOT + 'TalkDialog.js').provides('hc.TalkDialog').requires('hc.AckDialog','hc.Btn','hc.WideView');
    file(VIEW_ROOT + 'KeeperDialog.js').provides('hc.KeeperDialog').requires('hc.TalkDialog','hc.WideView','hc.HireDialog','hc.ConverseDialog');
    file(VIEW_ROOT + 'ConverseDialog.js').provides('hc.ConverseDialog').requires('hc.TalkDialog','hc.Btn','hc.dayText','hc.HireDialog');
    file(VIEW_ROOT + 'HireDialog.js').provides('hc.HireDialog').requires('hc.TalkDialog','hc.WideView','hc.logText');
    file(VIEW_ROOT + 'PieceMenu.js').provides('hc.PieceMenu').requires('hc.Btn','hc.theme');
    // (The Inventory: Maynard, 12-16, the Ragdoll, a figure to drag things onto, in place of
    // the list it was; 12-18, a page of the character sheet's)
    // (Maynard, 12-20: split into the files it includes, sharing RagdollKit.js)
    file(VIEW_ROOT + 'RagdollKit.js').provides('hc.ragdollKit').requires('hc.Grid','hc.GridRowView');
    file(VIEW_ROOT + 'RagdollSay.js').provides('hc.RagdollSay').requires('hc.ragdollKit');
    file(VIEW_ROOT + 'RagdollList.js').provides('hc.RagdollList').requires('hc.ragdollKit','hc.GridWideRow');
    file(VIEW_ROOT + 'RagdollCanvas.js').provides('hc.RagdollCanvas').requires('hc.ragdollKit');
    file(VIEW_ROOT + 'RagdollPointer.js').provides('hc.RagdollPointer').requires('hc.ragdollKit');
    file(VIEW_ROOT + 'Ragdoll.js').provides('hc.Ragdoll').requires(
        'hc.WideView','hc.Grid','hc.RagdollSay','hc.RagdollList','hc.RagdollCanvas','hc.RagdollPointer'
    );
    file(VIEW_ROOT + 'MapBrief.js').provides('hc.MapBrief').requires(
        'hc.ConfirmDialog','hc.WideView'
    );
    file(VIEW_ROOT + 'SheetParts.js').provides('hc.sheetParts').requires('hc.WideView','hc.IconBtn','hc.STATS','hc.GridCell','hc.GridRowView','hc.Bar');
    file(VIEW_ROOT + 'SheetPages.js').provides('hc.QuestsPage','hc.PersonaePage').requires('hc.sheetParts','hc.Btn','hc.Grid');
    file(VIEW_ROOT + 'CharacterSheet.js').provides('hc.CharacterSheet').requires(
        'hc.ConfirmDialog','hc.WideView','hc.TabBtn','hc.STATS','hc.Grid','hc.Ragdoll','hc.sheetParts','hc.QuestsPage','hc.PersonaePage'
    );
    
    // The App's workings, split out of it (see App.js)
    file(CONTROL_ROOT + 'AutoPilot.js').provides('hc.AutoPilot').requires('hc.view');
    file(CONTROL_ROOT + 'RagdollWords.js').provides('hc.ragdollWords').requires('hc.view','hc.Slots','hc.Verbs');
    file(CONTROL_ROOT + 'RagdollSnapshot.js').provides('hc.ragdollSnapshot').requires('hc.view','hc.Slots','hc.Verbs');
    file(CONTROL_ROOT + 'RagdollPlans.js').provides('hc.ragdollPlans').requires('hc.view');
    file(CONTROL_ROOT + 'RagdollActs.js').provides('hc.ragdollActs').requires('hc.view','hc.Slots');
    file(CONTROL_ROOT + 'RagdollControl.js').provides('hc.ragdollOptions').requires(
        'hc.view','hc.Verbs','hc.ragdollWords','hc.ragdollSnapshot','hc.ragdollPlans','hc.ragdollActs'
    );
    file(CONTROL_ROOT + 'InventoryControl.js').provides('hc.InventoryControl').requires(
        'hc.view','hc.ragdollOptions','hc.ITEM_GOLD','hc.statusText','hc.logText'
    );
    
    file(CONTROL_ROOT + 'Menus.js').provides('hc.Menus').requires('hc.view','hc.PieceMenu','hc.InfoPanel','hc.ragdollOptions');
    file(CONTROL_ROOT + 'CharacterControl.js').provides('hc.CharacterControl').requires(
        'hc.view','hc.CharacterSheet','hc.describePiece','hc.statusText','hc.logText'
    );
    
    // Development only: not required by the App (see index.html's ?dev, and tools/sim.mjs).
    file(HC_ROOT + 'dev/Simulate.js').provides('hc.simulate').requires('hc.Game','hc.maps','hc.settings','hc.SpawnGenerator','hc.attrs','hc.hexDist');
    file(HC_ROOT + 'dev/GodMode.js').provides('hc.godMode').requires('hc.Game','hc.bridges','hc.hex');
    
    // Include Everything
    file(HC_ROOT + 'App.js').provides('hc.App').requires(
        'hc.GameView','hc.SettingsDialog','hc.MapsDialog','hc.HireDialog','hc.ConverseDialog','hc.KeeperDialog','hc.MapBrief','hc.InfoPanel',
        'hc.AutoPilot','hc.InventoryControl','hc.Menus','hc.CharacterControl','hc.statusText','hc.boardModes','hc.logText','hc.dialogUtil',
        'hc.Btn','hc.PersistenceManager'
    );
});
