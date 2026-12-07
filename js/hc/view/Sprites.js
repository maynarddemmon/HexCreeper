/*  The pictures drawn on the board (see the data's "image"s: hc.imagePaths), each a
    file under SPRITE_DIR (see hc.js), of the SPRITE_EXT kind, at the largest size it's
    drawn (512 px square, say). Each is loaded once, the first time it's asked for; for
    each size it's drawn at it's made that size once and kept, halving from the
    full-size picture with the best smoothing (one big step down blurs it and loses
    detail) to the nearest half at least that size, then down to it. Sizes are kept in
    steps of SIZE_STEP px, so zooming doesn't make a new one each frame. */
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
        
        // Starts loading the picture at path, drawing the board again once it's in.
        load = path => {
            loaded.set(path, undefined);
            const img = new Image();
            img.onload = () => {
                loaded.set(path, img);
                pkg.view?.draw?.();
            };
            img.onerror = () => {
                loaded.set(path, null);
                console.error('Missing picture', SPRITE_DIR + path + SPRITE_EXT);
            };
            img.src = SPRITE_DIR + path + SPRITE_EXT;
        };
    
    const tinted = new Map(), // path + ' ' + size + ' ' + color -> a canvas, the picture colored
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
        isLoaded: path => !!loaded.get(path)
    };
})(hc);
