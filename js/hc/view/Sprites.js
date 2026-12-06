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
    
    pkg.sprites = {
        /*  The picture at path (under SPRITE_DIR, with no SPRITE_EXT) made about px device
            pixels across (or as big as it is, if that's smaller), to draw at that size
            (a canvas, or the picture); or null while it's loading (the board's drawn again
            once it's in) or if it can't be. */
        get: (path, px) => {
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
