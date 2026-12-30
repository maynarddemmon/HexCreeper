(pkg => {
    'use strict';
    
    const JSClass = JS.Class,
        
        M = myt,
        
        {ICON_DIR, theme:{btnHeight, colorBtn}} = pkg,
        
        Btn = pkg.Btn = new JSClass('Btn', M.PlainText, {
            include: [M.Button],
            
            
            // Life Cycle //////////////////////////////////////////////////////
            initNode: function(parent, attrs) {
                // Do disabled late since domClass will step on it.
                this.appendToLateAttrs('disabled');
                
                attrs.userUnselectable ??= true;
                attrs.tagName ??= 'button';
                attrs.focusable ??= true;
                attrs.focusIndicator ??= false;
                attrs.height ??= btnHeight;
                // Enter only: Space is the game's (End Turn), even in a dialog or menu (see
                // the character sheet's Inventory, and the piece menu).
                attrs.activationKeys ??= [M.global.keys.CODE_ENTER];
                
                const buttonType = attrs.buttonType || '';
                delete attrs.buttonType;
                
                this.callSuper(parent, attrs);
                this.addDomClass('hc-Btn', buttonType);
                
                this.sizeViewToDom();
            },
            
            
            // Accessors ///////////////////////////////////////////////////////
            setButtonType: function(v) {
                this.setDomClass('hc-Btn ' + (v || ''));
                if (this.disabled) this.addDomClass('disabled');
            },
            
            /** @overrides */
            setDisabled: function(v) {
                if (this.disabled !== v) {
                    this.callSuper(v);
                    
                    this.removeDomClass('disabled');
                    if (this.disabled) this.addDomClass('disabled');
                }
            },
            
            /** @overrides
                What it does may be the end of it (a dialog's, made again after each thing
                done): then it's not to be drawn. */
            doActivationKeyUp: function() {
                this.doActivated();
                if (!this.destroyed) this.updateUI();
            },
            
            /*  Sets the text and resizes to fit it, for buttons whose label changes. */
            setTextAndFit: function(v) {
                if (this.text !== v) {
                    this.setText(v);
                    this.sizeViewToDom();
                }
            }
        });

    pkg.UnderlineBtn = new JSClass('UnderlineBtn', Btn, {
        initNode: function(parent, attrs) {
            attrs.buttonType ??= 'underline';
            attrs.textColor ??= colorBtn;
            this.callSuper(parent, attrs);
        }
    });
    
    /*  A tab (Maynard, 12-18: as timecorps' TabBtn): one of a row in a view with
        myt.SelectionManager (maxSelected 1: its tabView, the parent by default), which
        selects it when it's activated; selected, it's "at" (see index.html: .hc-Btn.tab),
        and a mixin's setSelected shows its page. */
    pkg.TabBtn = new JSClass('TabBtn', Btn, {
        include: [M.Selectable],
        
        initNode: function(parent, attrs) {
            attrs.buttonType ??= 'tab';
            this.tabView = attrs.tabView ??= parent;
            delete attrs.tabView;
            
            this.callSuper(parent, attrs);
            
            this.getIDE().setAttribute('role', 'tab');
            this.getIDE().setAttribute('aria-selected', 'false');
        },
        
        setSelected: function(v) {
            this.callSuper(v);
            if (this.inited) {
                this[v ? 'addDomClass' : 'removeDomClass']('at');
                this.getIDE().setAttribute('aria-selected', String(!!v));
            }
        },
        
        doActivated: function() {
            if (!this.selected) this.tabView.select(this);
        }
    });
    
    pkg.SquareBtn = new JSClass('SquareBtn', Btn, {
        initNode: function(parent, attrs) {
            attrs.width ??= btnHeight;
            attrs.lineHeight ??= '0px';
            
            this.callSuper(parent, attrs);
        }
    });
    
    /*  A square button showing an icon: an SVG from img/icons/ (Lucide) by name, or
        another image by iconUrl. The icon is drawn in the button's text color, as a mask,
        so it follows hover and disabled styles like text does. label names the button for
        screen readers (and tests), since it has no text. */
    pkg.IconBtn = new JSClass('IconBtn', pkg.SquareBtn, {
        initNode: function(parent, attrs) {
            const iconUrl = attrs.iconUrl ?? ICON_DIR + attrs.icon + '.svg',
                iconSize = attrs.iconSize ?? 18,
                label = attrs.label;
            delete attrs.icon;
            delete attrs.iconUrl;
            delete attrs.iconSize;
            delete attrs.label;
            attrs.buttonType ??= 'underline';
            attrs.text = '';
            // (In from the button's border, if it has one, as the icon's placed inside it:
            // so it's in the middle of it all)
            const inset = attrs.buttonType === 'underline' ? 0 : -1;
            
            this.callSuper(parent, attrs);
            
            const iconIDS = new M.View(this, {
                width:iconSize, height:iconSize, align:'center', valign:'middle', alignOffset:inset, valignOffset:inset
            }).getIDS();
            iconIDS.pointerEvents = 'none';
            iconIDS.backgroundColor = 'currentColor';
            iconIDS.mask = iconIDS.webkitMask = 'url(' + iconUrl + ') center / contain no-repeat';
            if (label) this.getIDE().setAttribute('aria-label', label);
        }
    });
    
    /*  Shows whether a button's mode is on (its dom class "on": see index.html). */
    const setOn = function(v) {
        if (this.on !== v) {
            this.on = v;
            this[v ? 'addDomClass' : 'removeDomClass']('on');
        }
    };
    
    /*  A button that shows whether its mode is on. */
    pkg.ToggleBtn = new JSClass('ToggleBtn', Btn, {setOn});
    
    /*  A toggle button (see ToggleBtn) showing an icon (see IconBtn) for its text: boxed,
        as a button is, not underlined, and lit while its mode is on. */
    pkg.ToggleIconBtn = new JSClass('ToggleIconBtn', pkg.IconBtn, {
        initNode: function(parent, attrs) {
            attrs.buttonType ??= '';
            this.callSuper(parent, attrs);
        },
        setOn
    });
})(hc);
