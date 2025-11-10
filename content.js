// Fenix A320 MCDU Accessibility Extension - Content Script
// This script runs in the content script context and manages the accessible interface

(function() {
    'use strict';

    console.log('[MCDU Accessibility] Content script loaded');

    // Data structure to store captured text
    const mcduData = {
        textElements: [],
        lastUpdate: Date.now()
    };

    let interfaceInjected = false;
    let previousContent = ''; // Store previous content to detect changes
    let lastDOMUpdate = 0; // Track when we last updated the DOM
    let debounceTimer = null; // Timer for debouncing updates
    let hotkeysEnabled = true; // Hotkeys enabled by default
    let previousScratchpad = ''; // Track scratchpad content for announcements
    let scratchpadDebounceTimer = null; // Timer for debouncing scratchpad announcements
    let announcementTimers = new Map(); // Track pending announcement timers per element
    let isFirstScratchpadAnnouncement = true; // Track first announcement for longer initial delay

    // Check if we're on the MCDU page
    function isOnMCDUPage() {
        // Primary check: look for MCDU canvas (580x547 dimensions)
        // This works for both navigation methods (tablet and direct URL)
        const mcduCanvas = document.querySelector('canvas[width="580"][height="547"]');
        if (mcduCanvas) {
            return true;
        }

        // Fallback: check URL hash for direct navigation case
        // This handles the case where the page is loading and canvas isn't ready yet
        return window.location.hash.includes('#/mcdu');
    }

    // Button mapping: keyboard key -> MCDU button name
    const MCDU_BUTTON_MAP = {
        // Line Select Keys - Ctrl+1-6 for Left, Alt+1-6 for Right
        'Ctrl+1': 'LSK1L',
        'Ctrl+2': 'LSK2L',
        'Ctrl+3': 'LSK3L',
        'Ctrl+4': 'LSK4L',
        'Ctrl+5': 'LSK5L',
        'Ctrl+6': 'LSK6L',
        'Alt+1': 'LSK1R',
        'Alt+2': 'LSK2R',
        'Alt+3': 'LSK3R',
        'Alt+4': 'LSK4R',
        'Alt+5': 'LSK5R',
        'Alt+6': 'LSK6R',

        // Letters A-Z
        'A': 'A', 'B': 'B', 'C': 'C', 'D': 'D', 'E': 'E', 'F': 'F',
        'G': 'G', 'H': 'H', 'I': 'I', 'J': 'J', 'K': 'K', 'L': 'L',
        'M': 'M', 'N': 'N', 'O': 'O', 'P': 'P', 'Q': 'Q', 'R': 'R',
        'S': 'S', 'T': 'T', 'U': 'U', 'V': 'V', 'W': 'W', 'X': 'X',
        'Y': 'Y', 'Z': 'Z',

        // Numbers 0-9
        '0': '0', '1': '1', '2': '2', '3': '3', '4': '4',
        '5': '5', '6': '6', '7': '7', '8': '8', '9': '9',

        // Special characters
        ' ': 'SPACE',
        '/': 'SLASH',
        '.': 'DOT',
        '-': 'MINUS',
        'Backspace': 'CLR',

        // Arrow keys
        'ArrowUp': 'ARROW_UP',
        'ArrowDown': 'ARROW_DOWN',
        'ArrowLeft': 'ARROW_LEFT',
        'ArrowRight': 'ARROW_RIGHT',

        // Function buttons with Ctrl modifier
        'Ctrl+i': 'INIT',
        'Ctrl+m': 'MENU',
        'Ctrl+d': 'DIR',
        'Ctrl+p': 'PROG',
        'Ctrl+f': 'FPLN',
        'Ctrl+r': 'RAD_NAV',
        'Ctrl+e': 'PERF',
        'Ctrl+s': 'SEC_FPLN',
        'Ctrl+c': 'ATC_COM',
        'Ctrl+o': 'OVFY',
        'Ctrl+u': 'FUEL_PRED',
        'Ctrl+a': 'AIRPORT',
        'Ctrl+t': 'DATA',
        'Ctrl+ArrowUp': 'BRT',
        'Ctrl+ArrowDown': 'DIM'
    };

    // Inject the canvas interception code into the PAGE context
    function injectPageScript() {
        console.log('[MCDU Accessibility] Injecting page script...');

        const script = document.createElement('script');
        script.src = chrome.runtime.getURL('inject.js');
        script.onload = function() {
            console.log('[MCDU Accessibility] Page script injected successfully');
            this.remove();
        };

        (document.head || document.documentElement).appendChild(script);
    }

    // Listen for text rendering messages from the injected page script
    window.addEventListener('message', function(event) {
        if (event.source !== window) return;

        if (event.data.type === 'MCDU_TEXT_RENDER') {
            handleTextRender(event.data.data);
        }
    });

    // Process captured text data
    function handleTextRender(textData) {
        const now = Date.now();

        // Clear old text data every 100ms to avoid accumulation
        if (now - mcduData.lastUpdate > 100) {
            mcduData.textElements = [];
        }
        mcduData.lastUpdate = now;

        // Add new text element
        mcduData.textElements.push(textData);

        // When we receive canvas data, ensure interface is visible
        // This handles the case where canvas appears after page load
        updateInterfaceVisibility();

        // Debounce: Wait 100ms after LAST text before updating
        // This allows canvas to finish drawing all text before we update the interface
        if (debounceTimer) {
            clearTimeout(debounceTimer);
        }
        debounceTimer = setTimeout(debouncedUpdate, 100);
    }

    // Debounced update function - called after canvas finishes drawing
    function debouncedUpdate() {
        debounceTimer = null;

        // Throttle: Don't update more than once every 300ms to prevent spam
        const now = Date.now();
        if (now - lastDOMUpdate < 300) {
            // Schedule another update for later if content is changing rapidly
            debounceTimer = setTimeout(debouncedUpdate, 300 - (now - lastDOMUpdate));
            return;
        }

        updateAccessibleInterface();
    }

    // Show or hide the interface based on current page
    function updateInterfaceVisibility() {
        const container = document.getElementById('mcdu-accessible-container');
        if (!container) return;

        if (isOnMCDUPage()) {
            container.style.display = '';
            console.log('[MCDU Accessibility] Interface shown - on MCDU page');
        } else {
            container.style.display = 'none';
            console.log('[MCDU Accessibility] Interface hidden - not on MCDU page');
        }
    }

    // Create the accessible HTML interface
    function createAccessibleInterface() {
        if (interfaceInjected) return;

        console.log('[MCDU Accessibility] Creating accessible interface...');

        const container = document.createElement('div');
        container.id = 'mcdu-accessible-container';
        container.setAttribute('role', 'region');
        container.setAttribute('aria-label', 'Fenix A320 MCDU Accessible Interface');

        container.innerHTML = `
            <div id="mcdu-accessible-header">
                <h1>MCDU Screen Reader View</h1>
                <div id="mcdu-status" role="status" aria-live="off"></div>
            </div>
            <div id="mcdu-accessible-content" role="region" aria-label="MCDU Display">
                <div id="mcdu-grid" aria-live="off" aria-atomic="false"></div>
            </div>
        `;

        document.body.appendChild(container);

        // Create scratchpad announcement region (separate from visible container)
        const scratchpadAnnounce = document.createElement('div');
        scratchpadAnnounce.id = 'mcdu-scratchpad-announce';
        scratchpadAnnounce.className = 'sr-only';
        scratchpadAnnounce.setAttribute('role', 'status');
        scratchpadAnnounce.setAttribute('aria-live', 'polite');
        scratchpadAnnounce.setAttribute('aria-atomic', 'true');
        scratchpadAnnounce.style.cssText = 'position: absolute !important; left: -10000px !important; width: 1px !important; height: 1px !important; overflow: hidden !important; clip: rect(0,0,0,0) !important; white-space: nowrap !important; border: 0 !important; margin: -1px !important; padding: 0 !important;';
        document.body.appendChild(scratchpadAnnounce);

        // Create key feedback announcement region
        // Created during initialization so it exists before first key press
        const keyFeedback = document.createElement('div');
        keyFeedback.id = 'mcdu-key-feedback';
        keyFeedback.className = 'sr-only';
        keyFeedback.setAttribute('role', 'status');
        keyFeedback.setAttribute('aria-live', 'polite');
        keyFeedback.style.cssText = 'position: absolute !important; left: -10000px !important; width: 1px !important; height: 1px !important; overflow: hidden !important; clip: rect(0,0,0,0) !important; white-space: nowrap !important; border: 0 !important; margin: -1px !important; padding: 0 !important;';
        document.body.appendChild(keyFeedback);

        // Add keyboard shortcut (Alt+M) to toggle interface
        document.addEventListener('keydown', function(e) {
            if (e.altKey && e.key === 'm') {
                e.preventDefault();
                toggleInterface();
            }
        });

        interfaceInjected = true;

        // Set initial visibility based on current page
        updateInterfaceVisibility();

        console.log('[MCDU Accessibility] Interface created');
    }

    // Toggle interface visibility
    function toggleInterface() {
        const container = document.getElementById('mcdu-accessible-container');
        if (container) {
            container.classList.toggle('mcdu-minimized');
            const isMinimized = container.classList.contains('mcdu-minimized');
            announce(isMinimized ? 'Interface minimized' : 'Interface visible');
        }
    }

    // Update the accessible interface with captured text
    function updateAccessibleInterface() {
        if (!interfaceInjected) {
            createAccessibleInterface();
        }

        const grid = document.getElementById('mcdu-grid');
        if (!grid) return;

        // Group text by vertical position (rows)
        const rows = groupTextIntoRows(mcduData.textElements);

        if (rows.length === 0) {
            const noDataHTML = '<div class="mcdu-no-data">Waiting for MCDU data...</div>';
            if (grid.innerHTML !== noDataHTML) {
                grid.innerHTML = noDataHTML;
            }
            return;
        }

        // Generate HTML for the grid
        let html = '<div class="mcdu-display">';

        rows.forEach((row, rowIndex) => {
            const rowY = row.y;
            const positions = splitRowByPosition(row.elements, rowIndex);
            const color = getColorDescription(row.elements[0]?.fillStyle || row.elements[0]?.strokeStyle);

            // Build content based on position
            let content = '';
            if (positions.center) {
                content = positions.center;
            } else if (positions.left && positions.right) {
                content = `${positions.left}${positions.right}`;
            } else if (positions.left) {
                content = positions.left;
            } else if (positions.right) {
                content = positions.right;
            }

            // Determine the structure based on row index
            let displayText = '';
            let ariaLabel = '';
            let rowClass = 'mcdu-row';

            if (rowIndex === 0) {
                // Line 1: Title
                displayText = `Title: ${content}`;
                ariaLabel = `Title: ${content}`;
                rowClass += ' mcdu-title';
            } else if (rowIndex >= 1 && rowIndex <= 12) {
                // Lines 2-13: LSK pairs (6 pairs, 2 lines each)
                const lskNumber = Math.ceil(rowIndex / 2);
                const isLabel = (rowIndex % 2 === 1); // Odd rowIndex = Labels, Even = Values

                if (isLabel) {
                    displayText = `${lskNumber}. ${content}`;
                    ariaLabel = `Line Select Key ${lskNumber}, Label: ${content}`;
                    rowClass += ' mcdu-lsk-label';
                } else {
                    displayText = `${lskNumber}. ${content}`;
                    ariaLabel = `Line Select Key ${lskNumber}, Value: ${content}`;
                    rowClass += ' mcdu-lsk-value';
                }
            } else if (rowIndex === 13) {
                // Line 14: Scratchpad
                displayText = `Scratchpad: ${content}`;
                ariaLabel = `Scratchpad: ${content}`;
                rowClass += ' mcdu-scratchpad';

                // Announce scratchpad changes to screen reader with debouncing
                // This prevents garbled announcements when text updates rapidly
                if (content !== previousScratchpad) {
                    previousScratchpad = content;

                    // Clear any pending announcement
                    if (scratchpadDebounceTimer) {
                        clearTimeout(scratchpadDebounceTimer);
                    }

                    // Use longer delay for first announcement to let canvas fully render
                    // Subsequent announcements use shorter delay for responsiveness
                    const debounceDelay = isFirstScratchpadAnnouncement ? 1000 : 300;

                    scratchpadDebounceTimer = setTimeout(() => {
                        const scratchpadAnnounce = document.getElementById('mcdu-scratchpad-announce');
                        if (scratchpadAnnounce) {
                            announceToScreenReader(scratchpadAnnounce, `ScratchPad: ${content || 'empty'}`);
                        }
                        isFirstScratchpadAnnouncement = false; // Mark first announcement as done
                        scratchpadDebounceTimer = null;
                    }, debounceDelay);
                }
            }

            // Skip empty lines
            if (!content || content.trim() === '') {
                return;
            }

            ariaLabel += `, ${color}`;

            // Build HTML with individual colors preserved
            // Extract prefix (like "1. " or "Title: ") from displayText
            const prefixMatch = displayText.match(/^(Title: |\d+\. |Scratchpad: )/);
            const prefix = prefixMatch ? prefixMatch[0] : '';

            // Render each text element with its own color
            let coloredContent = '';
            const sortedElements = [...row.elements].sort((a, b) => a.x - b.x);
            sortedElements.forEach((el, idx) => {
                const elColor = el.fillStyle || el.strokeStyle || '#fff';

                // Add spacing between elements if there's a significant gap
                if (idx > 0) {
                    const distance = el.x - sortedElements[idx - 1].x;
                    if (distance > 50) {
                        coloredContent += ' ';
                    }
                }

                coloredContent += `<span style="color: ${elColor}">${escapeHtml(el.text)}</span>`;
            });

            html += `<div class="${rowClass}" data-row="${rowIndex}" data-y="${rowY}" tabindex="0" aria-label="${ariaLabel}"><span class="mcdu-row-content">${escapeHtml(prefix)}${coloredContent}</span></div>`;
        });

        html += '</div>';

        // Only update DOM if content has actually changed
        if (html !== previousContent) {
            grid.innerHTML = html;
            previousContent = html;
            lastDOMUpdate = Date.now();
        }
    }

    // Intelligently join text elements, adding spaces only when there's a significant X gap
    function smartJoinText(elements) {
        if (elements.length === 0) return '';
        if (elements.length === 1) return elements[0].text;

        let result = elements[0].text;

        for (let i = 1; i < elements.length; i++) {
            // Calculate actual distance between character start positions
            const distance = elements[i].x - elements[i-1].x;

            // Debug logging to understand actual spacing
            console.log(`[smartJoinText] "${elements[i-1].text}" -> "${elements[i].text}": distance=${distance}px (x: ${elements[i-1].x} -> ${elements[i].x})`);

            // Normal character spacing in MCDU font is ~20-30px
            // Word gaps are typically 50px or more
            // Only add space if distance indicates a real gap between words
            if (distance > 50) {
                console.log(`[smartJoinText] Adding space (distance ${distance}px > 50px threshold)`);
                result += ' ';
            }
            result += elements[i].text;
        }

        return result;
    }

    // Split row elements into left/center/right based on X position
    function splitRowByPosition(elements, rowIndex) {
        if (elements.length === 0) {
            return { left: '', center: '', right: '' };
        }

        // Row 0 is always the title - treat as centered
        if (rowIndex === 0) {
            return {
                left: '',
                center: smartJoinText(elements),
                right: ''
            };
        }

        const CANVAS_WIDTH = 580;
        const MIDPOINT = CANVAS_WIDTH / 2; // 290px

        // Split by midpoint: left vs right
        const zones = {
            left: [],
            right: []
        };

        elements.forEach(el => {
            if (el.x < MIDPOINT) {
                zones.left.push(el);
            } else {
                zones.right.push(el);
            }
        });

        return {
            left: smartJoinText(zones.left),
            center: '',
            right: smartJoinText(zones.right)
        };
    }

    // Group text elements into rows based on Y position
    function groupTextIntoRows(elements) {
        if (elements.length === 0) return [];

        // Sort by Y position
        const sorted = [...elements].sort((a, b) => a.y - b.y);

        const rows = [];
        let currentRow = {
            y: sorted[0].y,
            elements: [sorted[0]]
        };

        const ROW_TOLERANCE = 15; // pixels

        for (let i = 1; i < sorted.length; i++) {
            const element = sorted[i];
            // If Y position is within tolerance, consider it the same row
            if (Math.abs(element.y - currentRow.y) < ROW_TOLERANCE) {
                currentRow.elements.push(element);
            } else {
                // Sort elements in row by X position
                currentRow.elements.sort((a, b) => a.x - b.x);
                rows.push(currentRow);
                currentRow = {
                    y: element.y,
                    elements: [element]
                };
            }
        }

        // Add last row
        currentRow.elements.sort((a, b) => a.x - b.x);
        rows.push(currentRow);

        return rows;
    }

    // Get color description for accessibility
    function getColorDescription(colorValue) {
        if (!colorValue) return 'white';

        const lowerColor = colorValue.toLowerCase();

        // Common MCDU colors
        if (lowerColor.includes('0, 255, 0') || lowerColor === '#00ff00' || lowerColor === '#00ff00ff') {
            return 'green';
        }
        if (lowerColor.includes('255, 255, 255') || lowerColor === '#ffffff' || lowerColor === '#ffffffff') {
            return 'white';
        }
        if (lowerColor.includes('255, 255, 0') || lowerColor === '#ffff00' || lowerColor === '#ffff00ff') {
            return 'yellow';
        }
        if (lowerColor.includes('255, 0, 255') || lowerColor === '#ff00ff' || lowerColor === '#ff00ffff') {
            return 'magenta';
        }
        if (lowerColor.includes('0, 255, 255') || lowerColor === '#00ffff' || lowerColor === '#00ffffff') {
            return 'cyan';
        }

        return colorValue;
    }

    // Escape HTML for safe display
    function escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    // Announce changes to screen reader
    function announce(message) {
        const status = document.getElementById('mcdu-status');
        if (status) {
            status.textContent = message;
        }
    }

    // Helper function to announce to screen reader without making element navigable
    function announceToScreenReader(element, message) {
        if (!element) return;

        // Cancel any pending announcement AND cleanup timers for this element
        // This is critical - we must cancel the announcement timer to prevent multiple announcements
        const elementId = element.id;
        if (announcementTimers.has(elementId)) {
            const timers = announcementTimers.get(elementId);
            if (timers.announcement) {
                clearTimeout(timers.announcement);
            }
            if (timers.cleanup) {
                clearTimeout(timers.cleanup);
            }
        }

        // Clear any existing content
        element.textContent = '';

        // Wait 200ms before setting new content
        // This creates a cancellable window - if another update comes during this time,
        // we cancel this timer and only the latest update announces
        const announcementTimer = setTimeout(() => {
            element.textContent = message;

            // After 2 seconds, clear the content so there's nothing to navigate to
            // Empty live regions don't appear as navigable elements in browse mode
            const cleanupTimer = setTimeout(() => {
                element.textContent = '';
                announcementTimers.delete(elementId);
            }, 2000);

            // Update stored timers to only track cleanup (announcement is done)
            announcementTimers.set(elementId, { cleanup: cleanupTimer });
        }, 200);

        // Store the announcement timer so it can be cancelled if another update comes
        announcementTimers.set(elementId, { announcement: announcementTimer });
    }

    // Send MCDU button press via GraphQL mutation
    async function sendMCDUButtonPress(buttonName) {
        console.log(`[MCDU Hotkeys] Sending button press: ${buttonName}`);

        const keyName = `system.switches.S_CDU1_KEY_${buttonName}`;

        const mutation = {
            query: `mutation ($keyName: String!) {
                dataRef {
                    writeInt(name: $keyName, value: 1)
                    __typename
                }
            }`,
            variables: {
                keyName: keyName
            }
        };

        try {
            const response = await fetch('http://localhost:8083/graphql', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(mutation)
            });

            if (!response.ok) {
                throw new Error(`HTTP error! status: ${response.status}`);
            }

            const result = await response.json();
            console.log(`[MCDU Hotkeys] Button press successful:`, result);
            showKeyFeedback(buttonName);
            return true;
        } catch (error) {
            console.error(`[MCDU Hotkeys] Error sending button press:`, error);
            showKeyFeedback(buttonName, true);
            return false;
        }
    }

    // Show visual feedback when a key is pressed
    function showKeyFeedback(buttonName, isError = false) {
        // Get the feedback element (created during initialization)
        const feedback = document.getElementById('mcdu-key-feedback');
        if (!feedback) return; // Should always exist, but safety check

        feedback.className = isError ? 'sr-only mcdu-key-error' : 'sr-only mcdu-key-success';

        // Use the helper function to announce without making navigable
        announceToScreenReader(feedback, isError ? `Error: ${buttonName}` : buttonName);

        // Remove any existing timeout
        if (feedback.timeout) {
            clearTimeout(feedback.timeout);
        }

        // Auto-hide after 1 second
        feedback.timeout = setTimeout(() => {
            feedback.className = 'sr-only mcdu-key-hidden';
        }, 1000);
    }

    // Handle keyboard events for MCDU hotkeys
    function handleMCDUKeypress(event) {
        // Don't intercept if hotkeys are disabled
        if (!hotkeysEnabled) return;

        // Don't intercept if we're not on the MCDU page
        if (!isOnMCDUPage()) return;

        // Don't intercept if user is typing in an input field (except our MCDU interface)
        const target = event.target;
        if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') {
            const mcduContainer = document.getElementById('mcdu-accessible-container');
            if (!mcduContainer || !mcduContainer.contains(target)) {
                return;
            }
        }

        // Build key combination string
        let key = event.key;
        let keyCombo = '';

        // Special handling for arrows
        if (key.startsWith('Arrow')) {
            if (event.ctrlKey) {
                keyCombo = 'Ctrl+' + key;
            } else {
                keyCombo = key;
            }
        } else if (event.ctrlKey && !event.altKey) {
            // Ctrl+key combinations
            keyCombo = 'Ctrl+' + key.toLowerCase();
        } else if (event.altKey && !event.ctrlKey && key !== 'm') {
            // Alt+key combinations (but not Alt+M which is for toggling interface)
            keyCombo = 'Alt+' + key.toLowerCase();
        } else if (!event.ctrlKey && !event.altKey && !event.metaKey) {
            // Simple key press (letter, number, special char)
            keyCombo = key.toUpperCase();

            // Handle space specially
            if (key === ' ') {
                keyCombo = ' ';
            }
        } else {
            // Let other combinations pass through (like Alt+M for toggle)
            return;
        }

        // Check if this key is mapped to an MCDU button
        const mcduButton = MCDU_BUTTON_MAP[keyCombo];

        if (mcduButton) {
            event.preventDefault();
            event.stopPropagation();

            console.log(`[MCDU Hotkeys] Key pressed: ${keyCombo} -> Button: ${mcduButton}`);
            sendMCDUButtonPress(mcduButton);
        }
    }

    // Toggle hotkeys on/off
    function toggleHotkeys(enabled) {
        hotkeysEnabled = enabled;
        console.log(`[MCDU Hotkeys] Hotkeys ${enabled ? 'enabled' : 'disabled'}`);
        announce(`MCDU hotkeys ${enabled ? 'enabled' : 'disabled'}`);
    }

    // Listen for messages from popup to toggle hotkeys
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
        if (message.type === 'TOGGLE_HOTKEYS') {
            toggleHotkeys(message.enabled);
            sendResponse({ success: true });
        } else if (message.type === 'GET_HOTKEYS_STATE') {
            sendResponse({ enabled: hotkeysEnabled });
        }
    });

    // Initialize when DOM is ready
    function initialize() {
        console.log('[MCDU Accessibility] Initializing...');

        // Inject the page script FIRST, before anything else
        injectPageScript();

        // Add keyboard event listener for MCDU hotkeys
        document.addEventListener('keydown', handleMCDUKeypress, true);
        console.log('[MCDU Hotkeys] Keyboard event listener attached');

        // Listen for hash changes to show/hide interface when navigating
        window.addEventListener('hashchange', () => {
            console.log('[MCDU Accessibility] Hash changed:', window.location.hash);
            updateInterfaceVisibility();
        });

        // Create interface after a delay
        setTimeout(() => {
            createAccessibleInterface();
            console.log('[MCDU Accessibility] Initialization complete');
        }, 1000);
    }

    // Run initialization immediately
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initialize);
    } else {
        initialize();
    }
})();
