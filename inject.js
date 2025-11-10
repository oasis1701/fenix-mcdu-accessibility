// This file runs in the PAGE context (not content script context)
// It intercepts canvas methods BEFORE Angular loads

(function() {
    'use strict';

    console.log('[MCDU Accessibility] Page context injection starting...');

    // Store original methods
    const OriginalHTMLCanvasElement = HTMLCanvasElement.prototype.getContext;
    const OriginalCanvasRenderingContext2D = CanvasRenderingContext2D.prototype;
    let interceptedCanvas = null;
    let contextIntercepted = false;

    // Override getContext to intercept when Angular gets the 2d context
    HTMLCanvasElement.prototype.getContext = function(contextType, ...args) {
        const context = OriginalHTMLCanvasElement.call(this, contextType, ...args);

        // Check if this is a 2D context for a canvas that looks like the MCDU
        if (contextType === '2d' && context && !this.__mcdu_intercepted && !contextIntercepted) {
            // Check canvas dimensions - MCDU is 580x547
            if (this.width === 580 && this.height === 547) {
                console.log('[MCDU Accessibility] Found MCDU canvas via getContext! Intercepting...');
                this.__mcdu_intercepted = true;
                interceptedCanvas = this;
                contextIntercepted = true;
                interceptCanvas2DContext(context, this);
            }
        }

        return context;
    };

    // Check if a canvas is the MCDU canvas
    function isMCDUCanvas(canvas) {
        return canvas && canvas.width === 580 && canvas.height === 547;
    }

    // Try to find and intercept existing MCDU canvas
    function checkExistingCanvases() {
        if (contextIntercepted) return;

        const canvases = document.querySelectorAll('canvas');
        console.log(`[MCDU Accessibility] Checking ${canvases.length} existing canvas elements...`);

        for (const canvas of canvases) {
            if (isMCDUCanvas(canvas) && !canvas.__mcdu_intercepted) {
                console.log('[MCDU Accessibility] Found existing MCDU canvas! Attempting to intercept...');

                // Try to get the existing 2D context
                const ctx = canvas.getContext('2d');
                if (ctx && !contextIntercepted) {
                    canvas.__mcdu_intercepted = true;
                    interceptedCanvas = canvas;
                    contextIntercepted = true;
                    interceptCanvas2DContext(ctx, canvas);
                    console.log('[MCDU Accessibility] Successfully intercepted existing canvas context');
                    return true;
                }
            }
        }
        return false;
    }

    // Watch for canvas elements being added to the DOM
    function setupMutationObserver() {
        const observer = new MutationObserver((mutations) => {
            if (contextIntercepted) {
                observer.disconnect();
                return;
            }

            for (const mutation of mutations) {
                for (const node of mutation.addedNodes) {
                    if (node.nodeName === 'CANVAS' && isMCDUCanvas(node)) {
                        console.log('[MCDU Accessibility] MCDU canvas added to DOM! Checking...');
                        if (checkExistingCanvases()) {
                            observer.disconnect();
                            return;
                        }
                    }
                    // Also check child nodes if a container was added
                    if (node.querySelectorAll) {
                        const canvases = node.querySelectorAll('canvas');
                        for (const canvas of canvases) {
                            if (isMCDUCanvas(canvas)) {
                                console.log('[MCDU Accessibility] MCDU canvas found in added container! Checking...');
                                if (checkExistingCanvases()) {
                                    observer.disconnect();
                                    return;
                                }
                            }
                        }
                    }
                }
            }
        });

        observer.observe(document.documentElement, {
            childList: true,
            subtree: true
        });

        console.log('[MCDU Accessibility] MutationObserver started');
    }

    function interceptCanvas2DContext(ctx, canvas) {
        const originalFillText = ctx.fillText;
        const originalStrokeText = ctx.strokeText;

        console.log('[MCDU Accessibility] Canvas context intercepted successfully');

        // Intercept fillText
        ctx.fillText = function(text, x, y, maxWidth) {
            // Send text data to content script
            window.postMessage({
                type: 'MCDU_TEXT_RENDER',
                data: {
                    text: String(text),
                    x: Math.round(x),
                    y: Math.round(y),
                    font: ctx.font,
                    fillStyle: ctx.fillStyle,
                    strokeStyle: ctx.strokeStyle,
                    textAlign: ctx.textAlign,
                    textBaseline: ctx.textBaseline,
                    type: 'fill',
                    timestamp: Date.now()
                }
            }, '*');

            // Call original
            return originalFillText.apply(this, arguments);
        };

        // Intercept strokeText
        ctx.strokeText = function(text, x, y, maxWidth) {
            window.postMessage({
                type: 'MCDU_TEXT_RENDER',
                data: {
                    text: String(text),
                    x: Math.round(x),
                    y: Math.round(y),
                    font: ctx.font,
                    fillStyle: ctx.fillStyle,
                    strokeStyle: ctx.strokeStyle,
                    textAlign: ctx.textAlign,
                    textBaseline: ctx.textBaseline,
                    type: 'stroke',
                    timestamp: Date.now()
                }
            }, '*');

            return originalStrokeText.apply(this, arguments);
        };
    }

    console.log('[MCDU Accessibility] Canvas interception ready');

    // Initialize: check for existing canvases and set up observer
    function initialize() {
        // First, try to find any existing MCDU canvas
        checkExistingCanvases();

        // Set up observer to catch canvases added later
        setupMutationObserver();

        // Also retry checking for canvas periodically (for direct navigation case)
        let retryCount = 0;
        const maxRetries = 20; // Try for up to 10 seconds (20 * 500ms)
        const retryInterval = setInterval(() => {
            retryCount++;

            if (contextIntercepted) {
                console.log('[MCDU Accessibility] Canvas intercepted, stopping retry checks');
                clearInterval(retryInterval);
                return;
            }

            if (retryCount >= maxRetries) {
                console.log('[MCDU Accessibility] Max retries reached, stopping checks');
                clearInterval(retryInterval);
                return;
            }

            console.log(`[MCDU Accessibility] Retry check ${retryCount}/${maxRetries} for MCDU canvas...`);
            checkExistingCanvases();
        }, 500);
    }

    // Start initialization when DOM is ready
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initialize);
    } else {
        initialize();
    }
})();
