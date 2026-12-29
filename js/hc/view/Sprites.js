/*  The pictures drawn on the board (see the data's "image"s: hc.imagePaths), each a
    file under SPRITE_DIR (see hc.js), of the SPRITE_EXT kind, at the largest size it's
    drawn (512 px square, say). Each is loaded once, the first time it's asked for; for
    each size it's drawn at it's made that size once and kept, halving from the
    full-size picture with the best smoothing (one big step down blurs it and loses
    detail) to the nearest half at least that size, then down to it. Sizes are kept in
    steps of SIZE_STEP px, so zooming doesn't make a new one each frame. A path can end in
    a color, "creature/ogre_0#e0401a": the picture washed with it (Maynard, 12-22: the fire
    and ice kinds' faces, their kin's; see wash). */
(pkg => {
    'use strict';
    
    const {SPRITE_DIR, SPRITE_EXT} = pkg,
        
        {ceil, max, min} = Math,
        clamp = (v, lo, hi) => min(hi, max(lo, v)),
        
        // A #rgb or #rrggbb color as [r, g, b].
        rgbOf = color => {
            const hex = color.slice(1),
                full = hex.length === 3 ? [...hex].map(d => d + d).join('') : hex;
            return [0, 2, 4].map(i => parseInt(full.slice(i, i + 2), 16));
        },
        
        SIZE_STEP = 8,
        WASH = 0.6, // how much of its own color a washed picture gives up for the wash's (see wash)
        
        loaded = new Map(), // path -> the picture (an Image), once it's loaded; null if it can't be
        halves = new Map(), // path -> [the picture, then each half of the last, down to SIZE_STEP]
        made = new Map(),   // path + ' ' + size -> a canvas, the picture at that size
        
        // A canvas w px square with picture src drawn in it, with the best smoothing.
        scaled = (src, w) => {
            const c = document.createElement('canvas');
            c.width = c.height = w;
            const ctx = c.getContext('2d');
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(src, 0, 0, w, w);
            return c;
        },
        
        // Picture src washed with color: its light and dark as they are, its colors most of
        // the way to that one; its alpha as it is. A canvas.
        wash = (src, color) => {
            const c = scaled(src, src.width), ctx = c.getContext('2d');
            ctx.globalCompositeOperation = 'color';
            ctx.globalAlpha = WASH;
            ctx.fillStyle = color;
            ctx.fillRect(0, 0, c.width, c.height);
            ctx.globalCompositeOperation = 'destination-in';
            ctx.globalAlpha = 1;
            ctx.drawImage(src, 0, 0, c.width, c.height);
            return c;
        },
        
        // Starts loading the picture at path, drawing the board again once it's in.
        load = path => {
            loaded.set(path, undefined);
            const img = new Image();
            img.onload = () => {
                loaded.set(path, img);
                loads++;
                pkg.view?.draw?.();
            };
            img.onerror = () => {
                loaded.set(path, null);
                console.error('Missing picture', SPRITE_DIR + path + SPRITE_EXT);
            };
            img.src = SPRITE_DIR + path + SPRITE_EXT;
        };
    
    let loads = 0; // (see loadedCount)
    
    const icons = new Map(),    // an icon's name and look (see icon) -> its SVG as drawn (an Image), once it's in; null if it can't be
        iconPics = new Map(), // the icon as it's drawn, and its size -> a canvas, the icon drawn so
        tinted = new Map(), // path + ' ' + size + ' ' + color -> a canvas, the picture colored
        washed = new Map(),   // path (its color with it) + ' ' + size -> a canvas, the picture washed
        bases = new Map(),    // path -> its body's grey (see tint)
        
        /*  Picture src (path's, at its size) colored color ([r, g, b]): its grey is its
            shading, its body's grey (the middle grey of its solid pixels, path's, worked
            out once) the color itself, darker greys darker toward black, lighter ones lighter
            toward white; its alpha as it is. A canvas. */
        tint = (src, path, [r, g, b]) => {
            const w = src.width,
                c = document.createElement('canvas');
            c.width = c.height = w;
            const ctx = c.getContext('2d');
            ctx.drawImage(src, 0, 0);
            const data = ctx.getImageData(0, 0, w, w),
                px = data.data;
            if (!bases.has(path)) {
                const greys = [];
                for (let i = 0; i < px.length; i += 4) if (px[i + 3] > 200) greys.push(px[i]);
                greys.sort((p, q) => p - q);
                bases.set(path, clamp(greys[greys.length >> 1] ?? 128, 1, 254));
            }
            const base = bases.get(path),
                shade = (v, l) => l <= base ? v * l / base : v + (255 - v) * (l - base) / (255 - base);
            for (let i = 0; i < px.length; i += 4) {
                const l = (px[i] + px[i + 1] + px[i + 2]) / 3;
                px[i] = shade(r, l);
                px[i + 1] = shade(g, l);
                px[i + 2] = shade(b, l);
            }
            ctx.putImageData(data, 0, 0);
            return c;
        };
    
    pkg.sprites = {
        /*  How many pictures and icons there are so far: with more, what was drawn without
            one may be drawn with it. */
        loadedCount: () => loads,
        
        /*  The picture at path (under SPRITE_DIR, with no SPRITE_EXT) made about px device
            pixels across (or as big as it is, if that's smaller), to draw at that size
            (a canvas, or the picture), colored color if given (a greyscale picture: a CSS
            color, #rgb or #rrggbb; see tint); or null while it's loading (the board's drawn
            again once it's in) or if it can't be. */
        get: (path, px, color = null) => {
            if (color) {
                const plain = pkg.sprites.get(path, px);
                if (!plain) return null;
                const key = path + ' ' + plain.width + ' ' + color;
                if (!tinted.has(key)) tinted.set(key, tint(plain, path, rgbOf(color)));
                return tinted.get(key);
            }
            const at = path.indexOf('#');
            if (at >= 0) {
                const plain = pkg.sprites.get(path.slice(0, at), px),
                    key = path + ' ' + plain?.width;
                if (plain && !washed.has(key)) washed.set(key, wash(plain, path.slice(at)));
                return plain && washed.get(key);
            }
            if (!loaded.has(path)) load(path);
            const img = loaded.get(path);
            if (!img) return null;
            const full = min(img.naturalWidth, img.naturalHeight),
                size = min(full, max(SIZE_STEP, ceil(px / SIZE_STEP) * SIZE_STEP));
            if (size === full) return img;
            const key = path + ' ' + size;
            if (!made.has(key)) {
                if (!halves.has(path)) halves.set(path, [img]);
                const steps = halves.get(path);
                // (From the smallest half at least the size, so less than twice it: made, with
                // those before it, if it isn't yet. Not the smallest made so far, which may
                // be smaller than the size, made for a smaller one, and blur scaled up.)
                let i = 0;
                while ((full >> (i + 1)) >= size) i++;
                while (steps.length <= i) steps.push(scaled(steps.at(-1), full >> steps.length));
                made.set(key, scaled(steps[i], size));
            }
            return made.get(key);
        },
        
        /*  Whether the picture at path is loaded (false while it loads, or if it can't be). */
        isLoaded: path => !!loaded.get(path.split('#')[0]),
        
        /*  Icon name's picture (an SVG in ICON_DIR: an inventory icon, see
            Items.inventoryIcon), about px device pixels square (in SIZE_STEP steps), as
            look has it: {fill (its shapes, a CSS color), stroke (its lines), width (how
            thick they are, of its 24 across)} (Maynard, 12-18: what lies on the ground, see
            RenderCells.drawHeap); drawn from the SVG at that size once and kept; or null
            while it's loading (the board's drawn again once it's in) or if it can't be. */
        icon: (name, px, {fill, stroke, width}) => {
            const which = [name, fill, stroke, width].join(' ');
            if (!icons.has(which)) {
                icons.set(which, undefined);
                // (The SVG's own fill="none", stroke="currentColor" and stroke-width swapped)
                fetch(pkg.ICON_DIR + name + '.svg').then(r => r.ok ? r.text() : Promise.reject(r.status)).then(text => {
                    const img = new Image();
                    img.onload = () => {
                        icons.set(which, img);
                        loads++;
                        pkg.view?.draw?.();
                    };
                    img.onerror = () => icons.set(which, null);
                    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(text.replaceAll('fill="none"', `fill="${fill}"`)
                        .replaceAll('currentColor', stroke).replace(/stroke-width="[\d.]+"/, `stroke-width="${width}"`));
                }).catch(() => {
                    icons.set(which, null);
                    console.error('Missing icon', pkg.ICON_DIR + name + '.svg');
                });
            }
            const img = icons.get(which);
            if (!img) return null;
            const size = max(SIZE_STEP, ceil(px / SIZE_STEP) * SIZE_STEP),
                key = which + ' ' + size;
            if (!iconPics.has(key)) {
                const c = document.createElement('canvas');
                c.width = c.height = size;
                c.getContext('2d').drawImage(img, 0, 0, size, size);
                iconPics.set(key, c);
            }
            return iconPics.get(key);
        }
    };
})(hc);
