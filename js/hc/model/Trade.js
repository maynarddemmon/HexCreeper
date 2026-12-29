/*  Trade: buying and selling at a shop (a module included in Game).
    
    A shop is a fixture (a store's counter: see FixtureKinds.js, shop), its stock what's in
    it. A piece of yours on its cell or next to it (one it can trade with: see
    shopsInReach) buys what's in it, for the takeCost rule's action points, and sells it
    what it carries that the shop buys (of a category in its buys), for the transferCost
    rule's (see playerBuy, playerSell). Nothing else gets at a shop's stock: it's a holder
    that's never open (see Reach.reachHolders).
    
    What a thing is worth (see itemValue) is its kind's value (see ItemKinds.js) times how many
    there are and its condition's value (see Durability.js), more if it's well made (see
    Quality.js), with what's in it; a liquid's
    is its fluids', by the liter. Without a value, it can't be bought or sold. Buying costs
    the buyPrice rule's coins and selling fetches the sellPrice rule's (of what it's worth,
    and the piece's Haggle value: see rules.json5), rounded, buying at least 1. The coins
    come out of what the buying piece carries (another of yours can transfer it some), and
    go to the piece selling (onto the ground under it, if it can't carry them). Gold from
    selling isn't gold found (see Items.js: goldFound).
    
    The first time a kind of thing is bought or sold at a shop, by anyone, the trade earns
    Haggle the haggleXp rule's XP (of its price): the shop keeps the kinds (haggled, item
    kind ids, saved with it). */
(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}} = myt,
        {ITEM_GOLD, SKILL_HAGGLE, XP_UNIT} = pkg;
    
    pkg.Trade = new JS.Module('Trade', {
        /*  What item it is worth, in coins (see above): its kind's value times its count
            and its condition's value, with what's in it (a fluid without a value, or
            anything else, adds nothing); a liquid's, its fluids' values (a liter's) times
            their mLs. Null if it can't be bought or sold (its kind has no value). */
        itemValue: function(it) {
            if (this.isLiquid(it)) {
                return Object.entries(it.parts).reduce((v, [fluid, ml]) => v + (pkg.items.get(fluid)?.value ?? 0) * ml / 1000, 0);
            }
            const value = this.itemKind(it).value;
            if (value == null) return null;
            const share = this.isDurable(it) ? this.conditionOf(it)?.value ?? 1 : 1;
            // (And how well it's made, and what of: see Quality.js, Hides.js)
            const each = this.hideValue(it, value) + (this.qualityOf(it)?.value ?? 0);
            return (it.inventory?.items ?? []).reduce((v, i) => v + (this.itemValue(i) ?? 0), each * it.count * share);
        },
        
        /*  What piece p pays for n of item it (way 'buy'), or gets for them ('sell'), in
            coins: the buyPrice or sellPrice rule's, of what they're worth and p's Haggle
            value, rounded (buying at least 1); or null if it can't be bought or sold. */
        tradePrice: function(p, it, n, way) {
            const value = this.itemValue(it);
            if (value == null) return null;
            const price = Math.round(this.rule(way === 'buy' ? 'buyPrice' : 'sellPrice', {
                value:value * n / it.count, haggle:this.skillValue(p, SKILL_HAGGLE)
            }));
            return way === 'buy' ? Math.max(1, price) : Math.max(0, price);
        },
        
        /*  The shops piece p can trade with: those on its cell or next to it it can reach
            (not down below it), as Reach.reachHolders has them ({ref, holder, dir}). */
        shopsInReach: function(p) {
            return this.reachHolders(p).filter(top => top.shop && !top.down);
        },
        
        /*  The first shop piece p can trade with that buys item it (one of its kind's
            category, or "category.subcategory"), as shopsInReach has it, or null. */
        shopFor: function(p, it) {
            const {category, subcategory} = this.itemKind(it);
            return this.shopsInReach(p).find(top => this.fixtureType(top.holder).shop.buys.some(b => b === category || b === category + '.' + subcategory)) ?? null;
        },
        
        /*  What shop f sells piece p: its stock, but what it keeps for a few (it.special: its
            kind's shop's specials, see Fixtures.js; Maynard, 12-27, a merchant's: "show me your
            special wares"), only with a trait for it (see Traits.js, special), first. */
        stockFor: function(p, f) {
            const {items} = f.inventory, specials = items.filter(it => it.special);
            return !specials.length ? items : [...this.traitHas(p, 'special') ? specials : [], ...items.filter(it => !it.special)];
        },
        
        /** @private Item id, in the stock of a shop piece p can trade with (not in
            something there): {item, holder (the shop), top (as shopsInReach has it)}, or
            null. */
        _stockItem: function(p, id) {
            for (const top of this.shopsInReach(p)) {
                const item = this.stockFor(p, top.holder).find(it => it.id === id);
                if (item) return {item, holder:top.holder, top};
            }
            return null;
        },
        
        /*  Why piece p can't buy item id (one of it, at least) from a shop it can trade
            with: '' if it can, else 'over', 'player' (not yours), 'missing' (no shop it can
            trade with has it), 'worthless' (it has no value), 'gold' (p hasn't the coins
            for one), 'ap' (not the points), or why it doesn't fit (see addProblem; 'weight'
            too, see carrierRoom). */
        buyProblem: function(p, id) {
            const found = p?.owner === 'player' ? this._stockItem(p, id) : null;
            return this._buyBasics(p, found) || (!this.canAfford(p, this.takeCost(p)) ? 'ap' :
                this.addProblem(p, found.item, 1) || (this.carrierRoom(p, found, 'piece') < 1 ? 'weight' : ''));
        },
        
        /** @private Why piece p can't buy one of what's found in a shop (see _stockItem),
            whatever it costs and wherever it goes: 'over', 'player', 'missing',
            'worthless' or 'gold', as buyProblem's; '' if it can. */
        _buyBasics: function(p, found) {
            const price = found ? this.tradePrice(p, found.item, 1, 'buy') : null;
            return this.over ? 'over' : p?.owner !== 'player' ? 'player' : !found ? 'missing' :
                price == null ? 'worthless' : this.countOf(p, ITEM_GOLD) < price ? 'gold' : '';
        },
        
        /*  Buying and equipping at once (Maynard, 12-16: the Inventory, a shop's thing
            dropped on a box of the doll's): why piece p can't buy item id from a shop it
            can trade with and equip it into the slot at (see Equipment.equipPlan), for
            buyEquipCost, the takeCost rule's points and its equip cost: '' if it can, else
            as buyProblem's but for room to put it away (it's worn, or held, instead),
            then as Equipment.equipAtProblem's ('weight' or 'volume': the most p can
            carry). buyEquipCount says how many of a stack it could (all the slot takes
            of what it can carry and has the coins for); playerBuyEquip does it, if it
            can (no more than count of a stack), and returns whether it did. */
        buyEquipProblem: function(p, id, at) {
            const found = p?.owner === 'player' ? this._stockItem(p, id) : null;
            return this._buyBasics(p, found) || this._equipItemProblem(p, found.item, at, true, 1) ||
                (!this.canAfford(p, this.buyEquipCost(p, id)) ? 'ap' : '');
        },
        buyEquipCost: function(p, id) {
            const found = p?.owner === 'player' ? this._stockItem(p, id) : null;
            return found ? this.takeCost(p) + this.equipCostOf(p, found.item) : 0;
        },
        buyEquipCount: function(p, id) {
            const found = p?.owner === 'player' ? this._stockItem(p, id) : null;
            if (!found) return null;
            const {item} = found, limits = this.fitsByLimit(p, item), coins = this.countOf(p, ITEM_GOLD);
            let fits = Math.min(item.count, limits.weight, limits.volume);
            while (fits > 0 && this.tradePrice(p, item, fits, 'buy') > coins) fits--;
            return {count:item.count, fits};
        },
        playerBuyEquip: function(p, id, at, count = Infinity) {
            return this.doAction(p, !this.buyEquipProblem(p, id, at), () => this.buyEquipCost(p, id), () => {
                const {item, holder} = this._stockItem(p, id),
                    n = Math.max(1, Math.min(count, this.buyEquipCount(p, id).fits)),
                    price = this.tradePrice(p, item, n, 'buy'),
                    label = this.itemLabel(item, n);
                this.removeKind(p, ITEM_GOLD, price);
                // (Carried as it is for now, then equipped: as what's taken to equip, see
                // Equipment._takeToEquip)
                const bought = this.takeOut(holder, item, n);
                delete bought.special;
                (p.inventory ??= {items:[]}).items.push(bought);
                this._haggled(p, holder, item.kind, price);
                const plan = this.equipPlan(p, bought, at);
                if (typeof plan === 'object') {
                    this._equipInto(p, bought, plan);
                } else {
                    // (The coins it paid with were where it was going: put away instead)
                    p.inventory.items.splice(p.inventory.items.indexOf(bought), 1);
                    this.putItem(p, bought);
                }
                this.tidyAround(p);
                this.fx(p.x, p.y, i18n('fx-buy', label, price), '--place-ink', {});
            });
        },
        
        /*  How many of item id, in a shop piece p can trade with, it could buy: {count, how
            many there are; fits, how many of them it has the room (see fitCount,
            carrierRoom) and the coins for}; or null if no shop it can trade with has it. */
        buyCount: function(p, id) {
            const found = p?.owner === 'player' ? this._stockItem(p, id) : null;
            if (!found) return null;
            const {item} = found,
                coins = this.countOf(p, ITEM_GOLD);
            let fits = Math.min(item.count, this.fitCount(p, item), this.carrierRoom(p, found, 'piece'));
            while (fits > 0 && this.tradePrice(p, item, fits, 'buy') > coins) fits--;
            return {count:item.count, fits};
        },
        
        /*  Piece p buys item id (as many as it can, or no more than count of a stack: see
            buyCount) from a shop it can trade with, if it can (see buyProblem), paying
            what it costs (see tradePrice) from the coins it carries, for the takeCost
            rule's action points. Returns whether it did. */
        playerBuy: function(p, id, count = Infinity) {
            return this.doAction(p, !this.buyProblem(p, id), () => this.takeCost(p), () => {
                const {item, holder} = this._stockItem(p, id),
                    n = Math.max(1, Math.min(count, this.buyCount(p, id).fits)),
                    price = this.tradePrice(p, item, n, 'buy'),
                    label = this.itemLabel(item, n);
                this.removeKind(p, ITEM_GOLD, price);
                const bought = this.takeOut(holder, item, n);
                delete bought.special;
                this.putItem(p, bought); // (where it carries things: see Equipment.stow)
                this._haggled(p, holder, item.kind, price);
                this.fx(p.x, p.y, i18n('fx-buy', label, price), '--place-ink', {});
            });
        },
        
        /*  Why piece p can't sell item id (one of it, at least: all of a stack, the
            least that fetches something), something it carries (anywhere in what it
            carries), to a shop it can trade with: '' if it can, else 'over', 'player',
            'missing' (it doesn't carry it), 'worn' (it has it equipped: not held, only to
            carry it), 'shop' (no shop it
            can trade with buys it), 'holding' (it holds something, but a liquid: take it out
            first), 'worthless' (it fetches nothing), or 'ap'. */
        sellProblem: function(p, id) {
            const found = p?.owner === 'player' ? this.findItem(p, id) : null,
                it = found?.item;
            let retval;
            if (this.over) {
                retval = 'over';
            } else if (p?.owner !== 'player') {
                retval = 'player';
            } else if (!found) {
                retval = 'missing';
            } else if (it.equipped && !it.held) {
                retval = 'worn';
            } else if (!this.shopFor(p, it)) {
                retval = 'shop';
            } else if ((it.inventory?.items ?? []).some(i => !this.isLiquid(i))) {
                retval = 'holding';
            } else if (!this.tradePrice(p, it, it.count, 'sell')) {
                retval = 'worthless';
            } else if (!this.canAfford(p, this.transferCost(p))) {
                retval = 'ap';
            } else {
                retval = '';
            }
            return retval;
        },
        
        /*  Piece p sells item id (all of it, or no more than count of a stack), something
            it carries, to the first shop it can trade with that buys it, if it can (see
            sellProblem), for what it fetches (see tradePrice), for the transferCost rule's
            action points; not if so few would fetch nothing. Returns whether it did. */
        playerSell: function(p, id, count = Infinity) {
            return this.doAction(p, !this.sellProblem(p, id), () => this.transferCost(p), () => {
                const {item, holder} = this.findItem(p, id),
                    n = Math.max(1, Math.min(count, item.count)),
                    price = this.tradePrice(p, item, n, 'sell');
                if (price < 1) return false;
                const shop = this.shopFor(p, item).holder,
                    label = this.itemLabel(item, n), sold = this.takeOut(holder, item, n);
                this.unequip(sold); // (what it held, to carry it)
                this.addItem(shop, sold, true);
                this.giveItem(p, this.makeItem(ITEM_GOLD, price));
                this._haggled(p, shop, item.kind, price);
                this.fx(p.x, p.y, i18n('fx-sell', label, price), '--place-ink', {});
            });
        },
        
        /** @private Piece p traded a kind of thing (an item kind's id) at shop f, for price
            coins: the first trade of that kind there earns Haggle the haggleXp rule's XP
            (see above). */
        _haggled: function(p, f, kind, price) {
            f.haggled ??= [];
            if (!f.haggled.includes(kind)) {
                f.haggled.push(kind);
                this.earnXp(p, SKILL_HAGGLE, Math.max(0, Math.round(XP_UNIT * this.rule('haggleXp', {price}))) || 0);
            }
        }
    });
})(hc);
