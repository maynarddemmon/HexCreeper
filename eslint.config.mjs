import js from '@eslint/js';
import globals from 'globals';

// What of the game's is about cells where they are in the world (see the generators' rule,
// below)
const CELL_METHODS = '/^(gameMap|world|key|mapAt|pieceAt|isOpen|isHarm|isWall|isHole|terrainAt|wallAt|surfaceAt|mixAt|' +
    'fixtureAt|teleporterAt|makeTerrain|makeWall|makeHole|makeGround|putSurface|makeFixture|addPiece|fx|lookouts|' +
    'cellsInSight|inSight|cellDist|step|neighbors|getPlayerCore|piecesOf|mapPieces|nearPieces|allPiecesOf)$/';

export default [
    js.configs.recommended,
    {
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'script',
            globals: {
                ...globals.browser,
                ...globals.es2021,
                
                JS: 'readonly',
                myt: 'readonly',
                LOCALE_KEY: 'readonly', // Set by index.html's locale detection.
                JSON5: 'readonly',
                hc: 'readonly'
            }
        },
        rules: {
            'no-unused-vars': ['warn', {
                argsIgnorePattern: '^_',
                varsIgnorePattern: '^_'
            }],
            'no-undef': 'error',
            'no-extra-boolean-cast': 'off',
            'no-constant-condition': ['warn', {checkLoops: false}],
            'no-useless-escape': 'off',
            'no-cond-assign': 'off'
        }
    },
    {
        // A map's generators go by its own cells, from its (0, 0): for anything about a
        // cell they ask its MapCells (this.mapCells: see js/hc/model/MapCells.js), never the
        // game, whose cells are where they are in the world (see GameMap.js, World).
        files: ['js/hc/model/map/Generators.js', 'js/hc/model/map/tile/**/*.js', 'js/hc/model/map/spawn/**/*.js'],
        rules: {
            'no-restricted-syntax': ['error', {
                selector: 'MemberExpression[property.name=' + CELL_METHODS + ']' +
                    ':matches([object.name="game"], [object.property.name="game"])',
                message: 'A generator works in its map\'s own cells: use this.mapCells (see MapCells.js), not the game.'
            }]
        }
    },
    {
        // The test harness runs in Node as ES modules. Code passed to page.evaluate runs in
        // the game page, so "hc" stays available as a global there.
        files: ['tests/**/*.mjs', 'tools/**/*.mjs', 'playwright.config.mjs'],
        languageOptions: {
            sourceType: 'module',
            globals: {
                ...globals.node
            }
        }
    }
];
