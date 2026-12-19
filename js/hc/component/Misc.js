(pkg => {
    'use strict';
    
    const {Class:JSClass} = JS,
        
        M = myt,
        {View, Text, ResizeLayout, SizeToParent} = M,
        
        {
            clamp,
            theme:{
                spacing, padding, layoutSpacing, rowHeight,
                colorPanel, colorPanelHeader, colorText, colorTextMuted, colorBtn,
                fontSizeLarge, fontSizeVeryLarge, fontFamilyMono
            }
        } = pkg,
        
        WideView = pkg.WideView = new JSClass('WideView', View, {
            include: [SizeToParent],
            
            initNode: function(parent, attrs) {
                attrs.percentOfParentWidth ??= 100;
                this.callSuper(parent, attrs);
            }
        });
    
    /*  A bar (its track) filled from its left in color (a CSS color or variable), as far as
        a share of it (see setShare), with marks: thin lines across it at fractions of it
        (see setMarks). */
    pkg.Bar = new JSClass('Bar', View, {
        initNode: function(parent, attrs) {
            const self = this,
                {color} = attrs;
            delete attrs.color;
            attrs.bgColor ??= 'var(--grid)';
            attrs.roundedCorners ??= 2;
            
            self.callSuper(parent, attrs);
            
            self._fill = new View(self, {height:self.height, roundedCorners:2, bgColor:color, width:0});
            self._marks = [];
        },
        
        /*  Fills it as far as share (from 0 to 1) of its width. */
        setShare: function(share) {
            this._fill.setWidth(Math.round(this.width * clamp(share || 0, 0, 1)));
        },
        
        /*  Lines across it at these fractions of its width, in the page's background color. */
        setMarks: function(fractions) {
            const self = this;
            for (const m of self._marks) m.destroy();
            self._marks = fractions.map(f => new View(self, {
                x:Math.round(self.width * f) - 0.5, width:1, height:self.height, bgColor:'var(--bg)'
            }));
        }
    });
    
    pkg.Spacer = new JSClass('Spacer', View, {
        initNode: function(parent, attrs) {
            attrs.layoutHint ??= 1;
            this.callSuper(parent, attrs);
        }
    });
    
    pkg.Panel = new JSClass('Panel', View, {
        initNode: function(parent, attrs) {
            attrs.defaultPlacement = '_contentView';
            
            const headerHeight = attrs.headerHeight ?? rowHeight,
                title = attrs.title ?? '';
            delete attrs.headerHeight;
            delete attrs.title;
            
            this.callSuper(parent, attrs);
            
            const headerView = this._headerView = new WideView(this, {
                ignorePlacement:true, height:headerHeight, bgColor:colorPanelHeader
            });
            (this._titleView = new Text(headerView, {
                valign:'middle',
                text:title, tooltip:title, textColor:colorText, fontSize:fontSizeVeryLarge, layoutHint:1
            })).enableEllipsis();
            // (Its layout: what else goes in the bar goes in it too, a dialog's ✕, a
            // sheet's tabs)
            this._headerLayout = new ResizeLayout(headerView, {inset:padding, spacing:spacing, outset:padding/2});
            
            const y = headerView.y + headerView.height + layoutSpacing;
            this._contentView = new WideView(this, {
                ignorePlacement:true, overflow:'auto', y, percentOfParentHeight:100, percentOfParentHeightOffset:-y,
                bgColor:colorPanel, textColor:colorText
            });
        },
        
        setTitle: function(v, tooltip) {
            const titleView = this.getTitleView();
            titleView.setText(v);
            titleView.setTooltip(tooltip ?? pkg.stripMarkup(v));
        },
        
        getHeaderView: function() {return this._headerView;},
        getHeaderLayout: function() {return this._headerLayout;},
        getTitleView: function() {return this._titleView;},
        getContentView: function() {return this._contentView;}
    });
    
    /*  Shows "label : value", with the value in its own color and font. */
    pkg.LabeledValue = new JSClass('LabeledValue', M.PaddedText, {
        initNode: function(parent, attrs) {
            attrs.paddingLeft ??= padding;
            attrs.paddingRight ??= spacing;
            attrs.textColor ??= colorTextMuted;
            attrs.valueTextColor ??= colorBtn;
            attrs.valueFontFamily ??= fontFamilyMono;
            attrs.fontSize ??= fontSizeLarge;
            attrs.y ??= 1;
            
            this.callSuper(parent, attrs);
            this.update();
        },
        
        setLabel: function(v) {
            this.set('label', v, true);
            if (this.inited) this.updateText();
        },
        
        setValue: function(v) {
            this.set('value', v, true);
            if (this.inited) this.updateText();
        },
        
        setValueTextColor: function(v) {
            this.set('valueTextColor', v, true);
            if (this.inited) this.updateText();
        },
        
        setValueFontFamily: function(v) {
            this.set('valueFontFamily', v, true);
            if (this.inited) this.updateText();
        },
        
        /*  Shows value v ('-' if none): only if it's changed (setting the text costs a
            layout: see App.update, each frame). */
        update: function(v) {
            v ??= '-';
            if (v !== this.value) this.setValue(v);
        },
        
        updateText: function() {
            this.setText(this.label + ' : ' + pkg.wrapInStyledSpan(this.value, this.valueTextColor, this.valueFontFamily));
        }
    });
})(hc);
